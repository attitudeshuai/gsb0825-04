const mongoose = require('mongoose');

const stockTransactionSchema = new mongoose.Schema({
  transactionNo: {
    type: String,
    required: true,
    unique: true
  },
  type: {
    type: String,
    enum: ['inbound', 'outbound'],
    required: true
  },
  bizType: {
    type: String,
    required: true
  },
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Material',
    required: true
  },
  materialCode: String,
  materialName: String,
  unit: String,
  quantity: {
    type: Number,
    required: true,
    min: 0
  },
  balanceAfter: {
    type: Number,
    default: 0
  },
  refType: String,
  refId: {
    type: mongoose.Schema.Types.ObjectId
  },
  refNo: String,
  batchNo: String,
  operator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  remarks: String
}, {
  timestamps: true
});

stockTransactionSchema.index({ materialCode: 1 });
stockTransactionSchema.index({ type: 1, createdAt: -1 });
stockTransactionSchema.index({ refNo: 1 });
stockTransactionSchema.index({ batchNo: 1 });

module.exports = mongoose.model('StockTransaction', stockTransactionSchema);
