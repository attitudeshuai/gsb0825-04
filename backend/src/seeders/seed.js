const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Material = require('../models/Material');
const Bom = require('../models/Bom');
const SalesOrder = require('../models/SalesOrder');
const ProductionOrder = require('../models/ProductionOrder');

require('dotenv').config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://admin:admin123@localhost:27017/production_scheduling?authSource=admin';

async function seed() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB');

    await User.deleteMany({});
    await Material.deleteMany({});
    await Bom.deleteMany({});
    await SalesOrder.deleteMany({});
    await ProductionOrder.deleteMany({});

    const hashedPassword = await bcrypt.hash('123456', 10);
    
    const adminUser = await User.create({
      username: 'admin',
      password: '123456',
      name: '系统管理员',
      email: 'admin@example.com',
      role: 'admin',
      department: '信息部',
      status: 'active'
    });

    await User.create([
      {
        username: 'manager',
        password: '123456',
        name: '生产经理',
        email: 'manager@example.com',
        role: 'manager',
        department: '生产部',
        status: 'active'
      },
      {
        username: 'operator',
        password: '123456',
        name: '操作员',
        email: 'operator@example.com',
        role: 'operator',
        department: '生产部',
        status: 'active'
      }
    ]);

    console.log('Users created');

    const materials = await Material.create([
      { materialCode: 'RM001', materialName: '钢材A3', category: 'raw_material', unit: 'kg', currentStock: 5000, safetyStock: 1000, unitPrice: 5.5, supplier: '钢铁供应商A' },
      { materialCode: 'RM002', materialName: '不锈钢板', category: 'raw_material', unit: 'kg', currentStock: 3000, safetyStock: 500, unitPrice: 28, supplier: '钢铁供应商B' },
      { materialCode: 'RM003', materialName: '铝合金型材', category: 'raw_material', unit: 'kg', currentStock: 2000, safetyStock: 800, unitPrice: 22, supplier: '铝业公司' },
      { materialCode: 'RM004', materialName: '塑料颗粒PP', category: 'raw_material', unit: 'kg', currentStock: 8000, safetyStock: 2000, unitPrice: 8.5, supplier: '化工原料公司' },
      { materialCode: 'SF001', materialName: '外壳组件', category: 'semi_finished', unit: '件', currentStock: 200, safetyStock: 50, unitPrice: 45 },
      { materialCode: 'SF002', materialName: '电路板组件', category: 'semi_finished', unit: '件', currentStock: 150, safetyStock: 30, unitPrice: 85 },
      { materialCode: 'FG001', materialName: '智能控制器A型', category: 'finished', unit: '台', currentStock: 100, safetyStock: 20, unitPrice: 580 },
      { materialCode: 'FG002', materialName: '智能控制器B型', category: 'finished', unit: '台', currentStock: 80, safetyStock: 15, unitPrice: 680 },
      { materialCode: 'PK001', materialName: '产品包装盒', category: 'packaging', unit: '个', currentStock: 500, safetyStock: 100, unitPrice: 3.5, supplier: '包装印刷厂' },
      { materialCode: 'AX001', materialName: '螺丝M4', category: 'auxiliary', unit: '千个', currentStock: 100, safetyStock: 20, unitPrice: 15, supplier: '五金店' }
    ]);

    console.log('Materials created');

    await Bom.create([
      {
        productCode: 'FG001',
        productName: '智能控制器A型',
        version: '1.0',
        status: 'active',
        createdBy: adminUser._id,
        items: [
          { materialId: materials[0]._id, materialCode: 'RM001', materialName: '钢材A3', quantity: 2.5, unit: 'kg' },
          { materialId: materials[4]._id, materialCode: 'SF001', materialName: '外壳组件', quantity: 1, unit: '件' },
          { materialId: materials[5]._id, materialCode: 'SF002', materialName: '电路板组件', quantity: 1, unit: '件' },
          { materialId: materials[8]._id, materialCode: 'PK001', materialName: '产品包装盒', quantity: 1, unit: '个' },
          { materialId: materials[9]._id, materialCode: 'AX001', materialName: '螺丝M4', quantity: 0.02, unit: '千个' }
        ]
      },
      {
        productCode: 'FG002',
        productName: '智能控制器B型',
        version: '1.0',
        status: 'active',
        createdBy: adminUser._id,
        items: [
          { materialId: materials[1]._id, materialCode: 'RM002', materialName: '不锈钢板', quantity: 1.8, unit: 'kg' },
          { materialId: materials[2]._id, materialCode: 'RM003', materialName: '铝合金型材', quantity: 0.5, unit: 'kg' },
          { materialId: materials[4]._id, materialCode: 'SF001', materialName: '外壳组件', quantity: 1, unit: '件' },
          { materialId: materials[5]._id, materialCode: 'SF002', materialName: '电路板组件', quantity: 2, unit: '件' },
          { materialId: materials[8]._id, materialCode: 'PK001', materialName: '产品包装盒', quantity: 1, unit: '个' },
          { materialId: materials[9]._id, materialCode: 'AX001', materialName: '螺丝M4', quantity: 0.03, unit: '千个' }
        ]
      }
    ]);

    console.log('BOMs created');

    const today = new Date();
    const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    const nextMonth = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

    await SalesOrder.create([
      {
        orderNo: 'SO202401001',
        customerName: '北京科技有限公司',
        customerContact: '张经理',
        customerPhone: '13800138001',
        items: [
          { productCode: 'FG001', productName: '智能控制器A型', quantity: 100, unitPrice: 580, deliveryDate: nextWeek },
          { productCode: 'FG002', productName: '智能控制器B型', quantity: 50, unitPrice: 680, deliveryDate: nextWeek }
        ],
        status: 'confirmed',
        orderDate: today,
        expectedDeliveryDate: nextWeek,
        createdBy: adminUser._id
      },
      {
        orderNo: 'SO202401002',
        customerName: '上海电子集团',
        customerContact: '李总',
        customerPhone: '13900139002',
        items: [
          { productCode: 'FG001', productName: '智能控制器A型', quantity: 200, unitPrice: 570, deliveryDate: nextMonth }
        ],
        status: 'in_production',
        orderDate: today,
        expectedDeliveryDate: nextMonth,
        createdBy: adminUser._id
      },
      {
        orderNo: 'SO202401003',
        customerName: '广州自动化设备厂',
        customerContact: '王工',
        customerPhone: '13700137003',
        items: [
          { productCode: 'FG002', productName: '智能控制器B型', quantity: 80, unitPrice: 670, deliveryDate: nextWeek }
        ],
        status: 'draft',
        orderDate: today,
        expectedDeliveryDate: nextWeek,
        createdBy: adminUser._id
      }
    ]);

    console.log('Sales Orders created');

    await ProductionOrder.create([
      {
        orderNo: 'PO202401001',
        salesOrderNo: 'SO202401002',
        productCode: 'FG001',
        productName: '智能控制器A型',
        quantity: 200,
        unit: '台',
        status: 'in_production',
        priority: 'high',
        plannedStartDate: today,
        plannedEndDate: nextWeek,
        actualStartDate: today,
        workshop: '一车间',
        productionLine: 'A线',
        completedQuantity: 80,
        createdBy: adminUser._id,
        materialRequirements: [
          { materialId: materials[0]._id, materialCode: 'RM001', materialName: '钢材A3', requiredQuantity: 500, allocatedQuantity: 500, unit: 'kg' }
        ]
      },
      {
        orderNo: 'PO202401002',
        salesOrderNo: 'SO202401001',
        productCode: 'FG001',
        productName: '智能控制器A型',
        quantity: 100,
        unit: '台',
        status: 'pending',
        priority: 'medium',
        plannedStartDate: nextWeek,
        plannedEndDate: nextMonth,
        workshop: '一车间',
        productionLine: 'A线',
        completedQuantity: 0,
        createdBy: adminUser._id
      },
      {
        orderNo: 'PO202401003',
        salesOrderNo: 'SO202401001',
        productCode: 'FG002',
        productName: '智能控制器B型',
        quantity: 50,
        unit: '台',
        status: 'ready',
        priority: 'medium',
        plannedStartDate: today,
        plannedEndDate: nextWeek,
        workshop: '二车间',
        productionLine: 'B线',
        completedQuantity: 0,
        createdBy: adminUser._id
      }
    ]);

    console.log('Production Orders created');
    console.log('Seed data completed successfully!');
    
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
}

seed();
