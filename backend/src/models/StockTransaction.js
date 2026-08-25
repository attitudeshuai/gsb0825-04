const mongoose = require('mongoose');

const stockTransactionSchema = new mongoose.Schema({
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Material',
    required: true
  },
  materialCode: String,
  materialName: String,
  // in: 入库(成品入库/退料/盘盈)  out: 出库(领料/倒冲/盘亏)
  type: {
    type: String,
    enum: ['in', 'out'],
    required: true
  },
  // 业务来源：picking 领料 / backflush 完工倒冲 / production_in 成品入库 / adjustment 手动调整
  source: {
    type: String,
    enum: ['picking', 'backflush', 'production_in', 'adjustment'],
    required: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 0
  },
  // 变动前后库存快照，便于审计与对账
  stockBefore: {
    type: Number,
    required: true
  },
  stockAfter: {
    type: Number,
    required: true
  },
  unit: String,
  // 关联单据（如工单）
  refType: {
    type: String,
    enum: ['production_order', 'manual'],
    default: 'manual'
  },
  refId: {
    type: mongoose.Schema.Types.ObjectId
  },
  refNo: String,
  operator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  remarks: String
}, {
  timestamps: true
});

stockTransactionSchema.index({ materialId: 1, createdAt: -1 });
stockTransactionSchema.index({ refType: 1, refId: 1 });

module.exports = mongoose.model('StockTransaction', stockTransactionSchema);
