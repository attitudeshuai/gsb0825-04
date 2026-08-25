const Bom = require('../models/Bom');
const Material = require('../models/Material');
const ProductionOrder = require('../models/ProductionOrder');

/**
 * 计算单个工单的物料需求明细（不落库，供预览与写回复用）。
 * 返回 { productionOrder, bom, materialRequirements, summary } 或 { error }。
 */
async function computeRequirements(productionOrder) {
  const bom = await Bom.findOne({
    productCode: productionOrder.productCode,
    status: 'active'
  }).populate('items.materialId', 'materialCode materialName currentStock unit safetyStock supplier');

  if (!bom) {
    return { error: '未找到该产品的BOM配置' };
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
    bom,
    materialRequirements,
    summary: {
      totalItems: materialRequirements.length,
      sufficientItems: materialRequirements.filter(m => m.status === 'sufficient').length,
      insufficientItems: materialRequirements.filter(m => m.status === 'insufficient').length,
      totalShortageValue: materialRequirements.reduce((sum, m) => sum + m.shortage, 0)
    }
  };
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

      const computed = await computeRequirements(productionOrder);
      if (computed.error) {
        return reply.status(404).send({
          success: false,
          message: computed.error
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
            id: computed.bom._id,
            productCode: computed.bom.productCode,
            productName: computed.bom.productName,
            version: computed.bom.version
          },
          materialRequirements: computed.materialRequirements,
          summary: computed.summary
        }
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // MRP 结果写回工单：把物料需求落到 materialRequirements，并将工单置为可投产(ready)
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

      // 仅允许对未投产的工单写回，避免覆盖已在执行/已完工工单的领用数据
      if (!['pending', 'ready'].includes(productionOrder.status)) {
        return reply.status(400).send({
          success: false,
          message: '仅待处理或就绪状态的工单可写回物料需求'
        });
      }

      // 已有领用分配量的工单禁止重写：重写会把 allocatedQuantity 清零，
      // 但已领出的库存不会退回，导致二次扣减/库存与账面不一致。
      const alreadyAllocated = (productionOrder.materialRequirements || [])
        .some(req => (req.allocatedQuantity || 0) > 0);
      if (alreadyAllocated) {
        return reply.status(400).send({
          success: false,
          message: '该工单已存在领用分配量，禁止重写物料需求（如需重算请先处理已领物料）'
        });
      }

      const computed = await computeRequirements(productionOrder);
      if (computed.error) {
        return reply.status(404).send({
          success: false,
          message: computed.error
        });
      }

      // 复用现有模型字段：requiredQuantity 落库、allocatedQuantity 初始为 0（尚未领料）
      productionOrder.materialRequirements = computed.materialRequirements.map(m => ({
        materialId: m.materialId,
        materialCode: m.materialCode,
        materialName: m.materialName,
        requiredQuantity: m.requiredQuantity,
        allocatedQuantity: 0,
        unit: m.unit
      }));
      productionOrder.status = 'ready';
      await productionOrder.save();

      return {
        success: true,
        data: productionOrder,
        message: '物料需求已写回工单，工单已置为可投产'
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
