const Bom = require('../models/Bom');
const Material = require('../models/Material');
const ProductionOrder = require('../models/ProductionOrder');

async function mrpRoutes(fastify, options) {
  fastify.post('/api/mrp/calculate', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { productionOrderId } = request.body;
      
      const productionOrder = await ProductionOrder.findById(productionOrderId);
      if (!productionOrder) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      const bom = await Bom.findOne({ 
        productCode: productionOrder.productCode,
        status: 'active'
      }).populate('items.materialId', 'materialCode materialName currentStock unit safetyStock supplier');

      if (!bom) {
        return reply.status(404).send({
          success: false,
          message: '未找到该产品的BOM配置'
        });
      }

      const materialRequirements = [];
      const quantity = productionOrder.quantity;

      for (const item of bom.items) {
        const material = item.materialId;
        if (!material) continue;

        const requiredQuantity = item.quantity * quantity;
        const currentStock = material.currentStock || 0;
        const shortage = Math.max(0, requiredQuantity - currentStock);

        materialRequirements.push({
          materialId: material._id,
          materialCode: material.materialCode,
          materialName: material.materialName,
          unit: material.unit,
          bomQuantity: item.quantity,
          requiredQuantity,
          currentStock,
          safetyStock: material.safetyStock,
          shortage,
          supplier: material.supplier,
          status: shortage > 0 ? 'insufficient' : 'sufficient'
        });
      }

      return {
        success: true,
        data: {
          productionOrder: {
            id: productionOrder._id,
            orderNo: productionOrder.orderNo,
            productCode: productionOrder.productCode,
            productName: productionOrder.productName,
            quantity: productionOrder.quantity
          },
          bom: {
            id: bom._id,
            productCode: bom.productCode,
            productName: bom.productName,
            version: bom.version
          },
          materialRequirements,
          summary: {
            totalItems: materialRequirements.length,
            sufficientItems: materialRequirements.filter(m => m.status === 'sufficient').length,
            insufficientItems: materialRequirements.filter(m => m.status === 'insufficient').length,
            totalShortageValue: materialRequirements.reduce((sum, m) => sum + m.shortage, 0)
          }
        }
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.post('/api/mrp/apply', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { productionOrderId } = request.body;

      const productionOrder = await ProductionOrder.findById(productionOrderId);
      if (!productionOrder) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (!['pending', 'ready'].includes(productionOrder.status)) {
        return reply.status(400).send({
          success: false,
          message: `工单当前状态为 ${productionOrder.status}，只有待处理/就绪状态的工单可以写入MRP结果`
        });
      }

      const allocatedTotal = (productionOrder.materialRequirements || [])
        .reduce((sum, m) => sum + (m.allocatedQuantity || 0), 0);
      if (allocatedTotal > 0) {
        return reply.status(400).send({
          success: false,
          message: '该工单已有领料记录，不能重新写入MRP结果'
        });
      }

      const bom = await Bom.findOne({
        productCode: productionOrder.productCode,
        status: 'active'
      });

      if (!bom) {
        return reply.status(404).send({
          success: false,
          message: '未找到该产品的BOM配置'
        });
      }

      const materialRequirements = [];
      for (const item of bom.items) {
        const material = await Material.findById(item.materialId);
        if (!material) continue;

        materialRequirements.push({
          materialId: material._id,
          materialCode: material.materialCode,
          materialName: material.materialName,
          requiredQuantity: item.quantity * productionOrder.quantity,
          allocatedQuantity: 0,
          unit: material.unit
        });
      }

      productionOrder.materialRequirements = materialRequirements;
      productionOrder.status = 'ready';
      await productionOrder.save();

      return {
        success: true,
        data: productionOrder,
        message: 'MRP结果已写回工单，工单已置为可投产状态'
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.post('/api/mrp/calculate-batch', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { status = 'pending' } = request.body;
      
      const productionOrders = await ProductionOrder.find({ status });
      
      if (productionOrders.length === 0) {
        return {
          success: true,
          data: {
            productionOrders: [],
            allMaterialRequirements: [],
            summary: {
              totalOrders: 0,
              totalMaterials: 0,
              insufficientMaterials: 0
            }
          }
        };
      }

      const materialRequirementsMap = new Map();

      for (const order of productionOrders) {
        const bom = await Bom.findOne({ 
          productCode: order.productCode,
          status: 'active'
        });

        if (!bom) continue;

        const quantity = order.quantity;

        for (const item of bom.items) {
          const material = await Material.findById(item.materialId);
          if (!material) continue;

          const key = material.materialCode;
          if (!materialRequirementsMap.has(key)) {
            materialRequirementsMap.set(key, {
              materialId: material._id,
              materialCode: material.materialCode,
              materialName: material.materialName,
              unit: material.unit,
              currentStock: material.currentStock || 0,
              safetyStock: material.safetyStock,
              supplier: material.supplier,
              totalRequired: 0,
              productionOrders: []
            });
          }

          const req = materialRequirementsMap.get(key);
          const itemRequired = item.quantity * quantity;
          req.totalRequired += itemRequired;
          req.productionOrders.push({
            orderNo: order.orderNo,
            productName: order.productName,
            quantity: order.quantity,
            requiredForThisOrder: itemRequired
          });
        }
      }

      const allMaterialRequirements = Array.from(materialRequirementsMap.values()).map(req => ({
        ...req,
        shortage: Math.max(0, req.totalRequired - req.currentStock),
        status: req.totalRequired <= req.currentStock ? 'sufficient' : 'insufficient'
      }));

      return {
        success: true,
        data: {
          allMaterialRequirements,
          summary: {
            totalOrders: productionOrders.length,
            totalMaterials: allMaterialRequirements.length,
            sufficientMaterials: allMaterialRequirements.filter(m => m.status === 'sufficient').length,
            insufficientMaterials: allMaterialRequirements.filter(m => m.status === 'insufficient').length
          }
        }
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });
}

module.exports = mrpRoutes;
