const dayjs = require('dayjs');
const Material = require('../models/Material');
const StockTransaction = require('../models/StockTransaction');

const BIZ_TYPES = {
  INITIAL: '期初库存',
  PURCHASE_IN: '采购入库',
  PRODUCTION_PICK: '生产领料',
  PICK_RETURN: '领料退库',
  FINISH_IN: '完工入库',
  BACKFLUSH: '完工倒冲',
  ADJUST: '库存调整',
  OTHER_IN: '其他入库',
  OTHER_OUT: '其他出库'
};

function round4(num) {
  return Math.round((Number(num) + Number.EPSILON) * 10000) / 10000;
}

function genNo(prefix) {
  return `${prefix}${dayjs().format('YYYYMMDDHHmmss')}${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`;
}

class InventoryError extends Error {
  constructor(message, shortages) {
    super(message);
    this.name = 'InventoryError';
    this.statusCode = 400;
    this.shortages = shortages || [];
  }
}

/**
 * 批量应用库存变动并写入出入库流水。
 * movements: [{ materialId, quantity(带符号: 正入负出), bizType, refType, refId, refNo, remarks }]
 * 无多文档事务环境下：先预检 -> 原子条件扣减(库存不足则条件不命中) -> 写流水 -> 任一步失败全部补偿。
 */
async function applyStockMovements(movements, operatorId) {
  const batchNo = genNo('B');
  const appliedMutations = [];
  const txnDocs = [];

  try {
    if (!Array.isArray(movements) || movements.length === 0) {
      return [];
    }

    const netDeltaMap = new Map();
    const materialCache = new Map();

    for (const mv of movements) {
      const delta = round4(mv.quantity);
      if (!Number.isFinite(delta) || delta === 0) {
        throw new InventoryError('出入库数量必须为非零数值');
      }
      const material = await Material.findById(mv.materialId);
      if (!material) {
        throw new InventoryError(`物料不存在: ${mv.materialCode || mv.materialId}`);
      }
      materialCache.set(String(material._id), material);
      netDeltaMap.set(String(material._id), round4((netDeltaMap.get(String(material._id)) || 0) + delta));
    }

    const shortages = [];
    for (const [materialId, netDelta] of netDeltaMap) {
      if (netDelta < 0) {
        const material = materialCache.get(materialId);
        const projected = round4(material.currentStock + netDelta);
        if (projected < 0) {
          shortages.push({
            materialId: material._id,
            materialCode: material.materialCode,
            materialName: material.materialName,
            unit: material.unit,
            currentStock: round4(material.currentStock),
            shortageQty: round4(-projected)
          });
        }
      }
    }
    if (shortages.length > 0) {
      throw new InventoryError('库存不足，无法完成出库操作', shortages);
    }

    for (const mv of movements) {
      const delta = round4(mv.quantity);
      const material = materialCache.get(String(mv.materialId));

      let updated;
      if (delta > 0) {
        updated = await Material.findByIdAndUpdate(
          material._id,
          { $inc: { currentStock: delta } },
          { new: true }
        );
      } else {
        updated = await Material.findOneAndUpdate(
          { _id: material._id, currentStock: { $gte: round4(-delta) } },
          { $inc: { currentStock: delta } },
          { new: true }
        );
      }

      if (!updated) {
        throw new InventoryError(`物料 ${material.materialName} 库存不足，操作失败`, [{
          materialId: material._id,
          materialCode: material.materialCode,
          materialName: material.materialName,
          unit: material.unit,
          currentStock: round4(material.currentStock),
          shortageQty: round4(-delta)
        }]);
      }

      appliedMutations.push({ materialId: material._id, delta });

      txnDocs.push({
        transactionNo: genNo('ST'),
        type: delta > 0 ? 'inbound' : 'outbound',
        bizType: mv.bizType || (delta > 0 ? BIZ_TYPES.OTHER_IN : BIZ_TYPES.OTHER_OUT),
        materialId: material._id,
        materialCode: material.materialCode,
        materialName: material.materialName,
        unit: material.unit,
        quantity: round4(Math.abs(delta)),
        balanceAfter: round4(updated.currentStock),
        refType: mv.refType,
        refId: mv.refId,
        refNo: mv.refNo,
        batchNo,
        operator: operatorId,
        remarks: mv.remarks
      });
    }

    await StockTransaction.insertMany(txnDocs);
    return txnDocs;
  } catch (error) {
    for (const mutation of appliedMutations) {
      try {
        await Material.findByIdAndUpdate(
          mutation.materialId,
          { $inc: { currentStock: round4(-mutation.delta) } }
        );
      } catch (compensateErr) {
        // 补偿失败仅记录，避免覆盖原始错误
        console.error('库存补偿失败:', compensateErr.message);
      }
    }
    try {
      await StockTransaction.deleteMany({ batchNo });
    } catch (cleanupErr) {
      console.error('流水清理失败:', cleanupErr.message);
    }
    throw error;
  }
}

/**
 * 直接登记一条流水（库存已由其他逻辑设定时使用，如期初库存）。
 */
async function recordTransaction(data) {
  return StockTransaction.create({
    transactionNo: genNo('ST'),
    ...data
  });
}

module.exports = {
  BIZ_TYPES,
  InventoryError,
  round4,
  applyStockMovements,
  recordTransaction
};
