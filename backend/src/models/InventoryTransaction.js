const mongoose = require('mongoose');

const inventoryTransactionSchema = new mongoose.Schema({
  transactionNo: {
    type: String,
    required: true,
    unique: true
  },
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Material',
    required: true
  },
  materialCode: String,
  materialName: String,
  type: {
    type: String,
    enum: ['inbound', 'outbound'],
    required: true
  },
  quantity: {
    type: Number,
    required: true
  },
  unit: String,
  balanceAfter: {
    type: Number,
    required: true
  },
  reason: {
    type: String,
    enum: ['purchase_in', 'production_out', 'production_in', 'manual_adjust', 'picking', 'sales_out', 'other'],
    required: true
  },
  productionOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProductionOrder'
  },
  productionOrderNo: String,
  salesOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SalesOrder'
  },
  salesOrderNo: String,
  remarks: String,
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('InventoryTransaction', inventoryTransactionSchema);
