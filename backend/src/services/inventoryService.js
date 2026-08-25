const dayjs = require('dayjs');
const Material = require('../models/Material');
const InventoryTransaction = require('../models/InventoryTransaction');

class InventoryError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'InventoryError';
    this.code = code || 'INVENTORY_ERROR';
  }
}

function generateTransactionNo() {
  return `IT${dayjs().format('YYYYMMDDHHmmssSSS')}${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
}

async function deductStock({ materialId, quantity, reason, productionOrderId, productionOrderNo, salesOrderId, salesOrderNo, remarks, userId }) {
  if (!quantity || quantity <= 0) {
    throw new InventoryError('扣减数量必须大于0', 'INVALID_QUANTITY');
  }

  const material = await Material.findOneAndUpdate(
    { _id: materialId, currentStock: { $gte: quantity }, status: 'active' },
    { $inc: { currentStock: -quantity } },
    { new: true }
  );

  if (!material) {
    const existing = await Material.findById(materialId);
    if (!existing) {
      throw new InventoryError('物料不存在', 'MATERIAL_NOT_FOUND');
    }
    if (existing.status !== 'active') {
      throw new InventoryError(`物料 ${existing.materialCode} 已停用，无法领料`, 'MATERIAL_INACTIVE');
    }
    throw new InventoryError(
      `物料 ${existing.materialCode} ${existing.materialName} 库存不足，当前库存 ${existing.currentStock}${existing.unit || ''}，需要 ${quantity}${existing.unit || ''}`,
      'INSUFFICIENT_STOCK'
    );
  }

  const transaction = new InventoryTransaction({
    transactionNo: generateTransactionNo(),
    materialId: material._id,
    materialCode: material.materialCode,
    materialName: material.materialName,
    type: 'outbound',
    quantity,
    unit: material.unit,
    balanceAfter: material.currentStock,
    reason,
    productionOrderId,
    productionOrderNo,
    salesOrderId,
    salesOrderNo,
    remarks,
    createdBy: userId
  });
  await transaction.save();

  return { material, transaction };
}

async function addStock({ materialId, quantity, reason, productionOrderId, productionOrderNo, salesOrderId, salesOrderNo, remarks, userId }) {
  if (!quantity || quantity <= 0) {
    throw new InventoryError('入库数量必须大于0', 'INVALID_QUANTITY');
  }

  const material = await Material.findOneAndUpdate(
    { _id: materialId, status: 'active' },
    { $inc: { currentStock: quantity } },
    { new: true }
  );

  if (!material) {
    const existing = await Material.findById(materialId);
    if (!existing) {
      throw new InventoryError('物料不存在', 'MATERIAL_NOT_FOUND');
    }
    throw new InventoryError(`物料 ${existing.materialCode} 已停用`, 'MATERIAL_INACTIVE');
  }

  const transaction = new InventoryTransaction({
    transactionNo: generateTransactionNo(),
    materialId: material._id,
    materialCode: material.materialCode,
    materialName: material.materialName,
    type: 'inbound',
    quantity,
    unit: material.unit,
    balanceAfter: material.currentStock,
    reason,
    productionOrderId,
    productionOrderNo,
    salesOrderId,
    salesOrderNo,
    remarks,
    createdBy: userId
  });
  await transaction.save();

  return { material, transaction };
}

module.exports = {
  InventoryError,
  deductStock,
  addStock
};
