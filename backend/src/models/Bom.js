const mongoose = require('mongoose');

const bomItemSchema = new mongoose.Schema({
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Material',
    required: true
  },
  materialCode: String,
  materialName: String,
  quantity: {
    type: Number,
    required: true
  },
  unit: String,
  remarks: String
});

const bomSchema = new mongoose.Schema({
  productCode: {
    type: String,
    required: true,
    unique: true
  },
  productName: {
    type: String,
    required: true
  },
  version: {
    type: String,
    default: '1.0'
  },
  items: [bomItemSchema],
  status: {
    type: String,
    enum: ['draft', 'active', 'obsolete'],
    default: 'active'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  remarks: String
}, {
  timestamps: true
});

module.exports = mongoose.model('Bom', bomSchema);
