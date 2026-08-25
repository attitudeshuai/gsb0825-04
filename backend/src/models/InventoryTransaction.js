const mongoose = require('mongoose');

const inventoryTransactionSchema = new mongoose.Schema({
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Material',
    required: true
  },
  materialCode: String,
  materialName: String,
  type: {
    type: String,
    enum: ['in', 'out'],
    required: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 0
  },
  balanceAfter: {
    type: Number,
    required: true
  },
  sourceType: {
    type: String,
    enum: ['manual', 'issue', 'backflush'],
    default: 'manual'
  },
  productionOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProductionOrder'
  },
  productionOrderNo: String,
  operator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  remarks: String
}, {
  timestamps: true
});

inventoryTransactionSchema.index({ materialId: 1, createdAt: -1 });
inventoryTransactionSchema.index({ productionOrderId: 1 });

module.exports = mongoose.model('InventoryTransaction', inventoryTransactionSchema);
