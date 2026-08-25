const Bom = require('../models/Bom');
const Material = require('../models/Material');
const ProductionOrder = require('../models/ProductionOrder');

function buildMaterialRequirements(bomItems, quantity) {
  const materialRequirements = [];

  for (const item of bomItems) {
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

  return materialRequirements;
}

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

      if (['completed', 'cancelled'].includes(productionOrder.status)) {
        return reply.status(400).send({
          success: false,
          message: '已完成或已取消的工单不能重新计算MRP'
        });
      }

      const bom = await Bom.findOne({
        productCode: productionOrder.productCode,
        status: 'active'
      }).populate('items.materialId', 'materialCode materialName currentStock unit safetyStock supplier status');

      if (!bom) {
        return reply.status(404).send({
          success: false,
          message: '未找到该产品的BOM配置'
        });
      }

      const quantity = productionOrder.quantity;
      const materialRequirements = buildMaterialRequirements(bom.items, quantity);

      const existingAllocations = new Map();
      if (productionOrder.materialRequirements) {
        for (const mr of productionOrder.materialRequirements) {
          existingAllocations.set(mr.materialId.toString(), mr.allocatedQuantity || 0);
        }
      }

      const savedRequirements = materialRequirements.map(m => {
        const prevAllocated = existingAllocations.get(m.materialId.toString()) || 0;
        return {
          materialId: m.materialId,
          materialCode: m.materialCode,
          materialName: m.materialName,
          requiredQuantity: m.requiredQuantity,
          allocatedQuantity: Math.min(prevAllocated, m.requiredQuantity),
          unit: m.unit
        };
      });

      productionOrder.materialRequirements = savedRequirements;
      if (productionOrder.status === 'pending') {
        productionOrder.status = 'ready';
      }
      await productionOrder.save();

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
      const updatedOrders = [];

      for (const order of productionOrders) {
        const bom = await Bom.findOne({
          productCode: order.productCode,
          status: 'active'
        }).populate('items.materialId', 'materialCode materialName currentStock unit safetyStock supplier status');

        if (!bom) continue;

        const quantity = order.quantity;
        const orderRequirements = [];

        const existingAllocMap = new Map();
        if (order.materialRequirements) {
          for (const mr of order.materialRequirements) {
            existingAllocMap.set(mr.materialId.toString(), mr.allocatedQuantity || 0);
          }
        }

        for (const item of bom.items) {
          const material = item.materialId;
          if (!material) continue;

          const itemRequired = item.quantity * quantity;
          const prevAllocated = existingAllocMap.get(material._id.toString()) || 0;

          orderRequirements.push({
            materialId: material._id,
            materialCode: material.materialCode,
            materialName: material.materialName,
            requiredQuantity: itemRequired,
            allocatedQuantity: Math.min(prevAllocated, itemRequired),
            unit: material.unit
          });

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
          req.totalRequired += itemRequired;
          req.productionOrders.push({
            orderNo: order.orderNo,
            productName: order.productName,
            quantity: order.quantity,
            requiredForThisOrder: itemRequired
          });
        }

        order.materialRequirements = orderRequirements;
        if (order.status === 'pending') {
          order.status = 'ready';
        }
        await order.save();
        updatedOrders.push(order.orderNo);
      }

      const allMaterialRequirements = Array.from(materialRequirementsMap.values()).map(req => ({
        ...req,
        shortage: Math.max(0, req.totalRequired - req.currentStock),
        status: req.totalRequired <= req.currentStock ? 'sufficient' : 'insufficient'
      }));

      return {
        success: true,
        data: {
          productionOrders: updatedOrders,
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
