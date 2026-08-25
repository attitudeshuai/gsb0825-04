const Material = require('../models/Material');
const StockTransaction = require('../models/StockTransaction');

/**
 * 库存服务：所有库存变动的唯一入口。
 *
 * 说明：当前部署的 MongoDB 为单机模式（docker-compose 中 mongo:5.0 无副本集），
 * 无法使用多文档事务。因此这里通过「带条件的原子更新」保证并发安全与库存不为负：
 *   - 出库：findOneAndUpdate({ _id, currentStock >= qty }, { $inc: -qty })，
 *     匹配不到即代表库存不足，天然杜绝扣成负数与并发超扣。
 *   - 多行出库（领料/倒冲）失败时，对已成功的行做补偿回滚，保证整单原子性。
 */

/**
 * 单物料出库（原子）。库存不足返回 { ok:false }，不产生任何副作用。
 * 成功则扣减库存并写出库流水。
 */
async function stockOut({ materialId, quantity, source, ref, operator, remarks }) {
  if (!(quantity > 0)) {
    return { ok: false, reason: 'invalid_quantity' };
  }

  const updated = await Material.findOneAndUpdate(
    { _id: materialId, currentStock: { $gte: quantity } },
    { $inc: { currentStock: -quantity } },
    { new: true }
  );

  if (!updated) {
    return { ok: false, reason: 'insufficient_stock' };
  }

  const stockBefore = updated.currentStock + quantity;
  const txn = await StockTransaction.create({
    materialId: updated._id,
    materialCode: updated.materialCode,
    materialName: updated.materialName,
    type: 'out',
    source,
    quantity,
    stockBefore,
    stockAfter: updated.currentStock,
    unit: updated.unit,
    refType: ref?.type || 'manual',
    refId: ref?.id,
    refNo: ref?.no,
    operator,
    remarks
  });

  return { ok: true, material: updated, transaction: txn };
}

/**
 * 单物料入库（原子）。成功则增加库存并写入库流水。
 */
async function stockIn({ materialId, quantity, source, ref, operator, remarks }) {
  if (!(quantity > 0)) {
    return { ok: false, reason: 'invalid_quantity' };
  }

  const updated = await Material.findOneAndUpdate(
    { _id: materialId },
    { $inc: { currentStock: quantity } },
    { new: true }
  );

  if (!updated) {
    return { ok: false, reason: 'material_not_found' };
  }

  const stockBefore = updated.currentStock - quantity;
  const txn = await StockTransaction.create({
    materialId: updated._id,
    materialCode: updated.materialCode,
    materialName: updated.materialName,
    type: 'in',
    source,
    quantity,
    stockBefore,
    stockAfter: updated.currentStock,
    unit: updated.unit,
    refType: ref?.type || 'manual',
    refId: ref?.id,
    refNo: ref?.no,
    operator,
    remarks
  });

  return { ok: true, material: updated, transaction: txn };
}

/**
 * 补偿：把一批已成功的出库行加回库存，用于整单回滚。
 * 同时删除对应的出库流水，避免留下无效记录。
 */
async function compensateStockOut(doneLines) {
  for (const line of doneLines) {
    await Material.updateOne(
      { _id: line.materialId },
      { $inc: { currentStock: line.quantity } }
    );
    if (line.transactionId) {
      await StockTransaction.deleteOne({ _id: line.transactionId });
    }
  }
}

/**
 * 补偿：撤销一笔入库（把加进去的库存扣回并删除入库流水），用于完工链路后续步骤失败时回滚。
 */
async function compensateStockIn(result) {
  if (!result || !result.ok) return;
  await Material.updateOne(
    { _id: result.material._id },
    { $inc: { currentStock: -result.transaction.quantity } }
  );
  await StockTransaction.deleteOne({ _id: result.transaction._id });
}

/**
 * 预检：一次性读取所有待出库物料的当前库存，返回完整缺料清单（含所有不足项）。
 * 用于领料/完工前给出友好提示；真正的防超扣仍由 stockOut 的原子条件保证。
 */
async function checkShortage(lines) {
  const ids = lines.map(l => l.materialId);
  const materials = await Material.find({ _id: { $in: ids } });
  const stockMap = new Map(materials.map(m => [String(m._id), m]));

  const shortages = [];
  for (const line of lines) {
    const material = stockMap.get(String(line.materialId));
    const currentStock = material ? material.currentStock : 0;
    if (!material || currentStock < line.quantity) {
      shortages.push({
        materialId: line.materialId,
        materialCode: line.materialCode || material?.materialCode,
        materialName: line.materialName || material?.materialName,
        unit: line.unit || material?.unit,
        requiredQuantity: line.quantity,
        currentStock,
        shortage: Math.max(0, line.quantity - currentStock)
      });
    }
  }
  return shortages;
}

/**
 * 批量出库并保证整单原子性。
 * lines: [{ materialId, materialCode, materialName, quantity, unit }]
 * 先做整单缺料预检，任一物料库存不足则整单拒绝并返回完整缺料清单；
 * 执行过程中若仍有行失败（并发导致），回滚已完成行。
 */
async function batchStockOut({ lines, source, ref, operator, remarks }) {
  const shortages = await checkShortage(lines);
  if (shortages.length > 0) {
    return { ok: false, reason: 'insufficient_stock', shortages };
  }

  const done = [];

  for (const line of lines) {
    const result = await stockOut({
      materialId: line.materialId,
      quantity: line.quantity,
      source,
      ref,
      operator,
      remarks
    });

    if (!result.ok) {
      await compensateStockOut(done);
      return {
        ok: false,
        reason: result.reason,
        shortages: [{
          materialId: line.materialId,
          materialCode: line.materialCode,
          materialName: line.materialName,
          unit: line.unit,
          requiredQuantity: line.quantity
        }]
      };
    }

    done.push({
      materialId: line.materialId,
      quantity: line.quantity,
      transactionId: result.transaction._id,
      material: result.material
    });
  }

  return { ok: true, done };
}

module.exports = {
  stockOut,
  stockIn,
  batchStockOut,
  checkShortage,
  compensateStockOut,
  compensateStockIn
};
