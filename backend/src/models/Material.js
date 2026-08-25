const mongoose = require('mongoose');

const materialSchema = new mongoose.Schema({
  materialCode: {
    type: String,
    required: true,
    unique: true
  },
  materialName: {
    type: String,
    required: true
  },
  category: {
    type: String,
    enum: ['raw_material', 'semi_finished', 'finished', 'packaging', 'auxiliary'],
    required: true
  },
  unit: {
    type: String,
    required: true
  },
  spec: String,
  currentStock: {
    type: Number,
    default: 0,
    min: 0
  },
  safetyStock: {
    type: Number,
    default: 0,
    min: 0
  },
  unitPrice: {
    type: Number,
    default: 0,
    min: 0
  },
  supplier: String,
  status: {
    type: String,
    enum: ['active', 'inactive'],
    default: 'active'
  },
  remarks: String
}, {
  timestamps: true
});

module.exports = mongoose.model('Material', materialSchema);
