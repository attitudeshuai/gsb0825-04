const Bom = require('../models/Bom');
const Material = require('../models/Material');
const ProductionOrder = require('../models/ProductionOrder');

const MRP_CALCULABLE_STATUSES = ['pending', 'ready'];

/**
 * 将 MRP 计算结果落库到工单：
 * - 写回 materialRequirements（复用工单现有字段，保留已分配量，不回退已领数量）
 * - 物料全部充足时工单置为 ready（可投产）；存在缺料时保持待处理
 * 返回 { orderStatus, ready, shortageItems }
 */
async function persistMrpResult(productionOrder, materialRequirements) {
  const existingAlloc = new Map();
  for (const req of productionOrder.materialRequirements || []) {
    existingAlloc.set(String(req.materialId), req.allocatedQuantity || 0);
  }

  productionOrder.materialRequirements = materialRequirements.map(m => ({
    materialId: m.materialId,
    materialCode: m.materialCode,
    materialName: m.materialName,
    requiredQuantity: m.requiredQuantity,
    allocatedQuantity: existingAlloc.get(String(m.materialId)) || 0,
    unit: m.unit
  }));

  const shortageItems = materialRequirements.filter(m => m.shortage > 0);
  const allSufficient = shortageItems.length === 0;

  if (allSufficient && productionOrder.status === 'pending') {
    productionOrder.status = 'ready';
  }

  await productionOrder.save();

  return {
    orderStatus: productionOrder.status,
    ready: allSufficient,
    shortageItems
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

      if (!MRP_CALCULABLE_STATUSES.includes(productionOrder.status)) {
        return reply.status(400).send({
          success: false,
          message: '工单已进入生产环节，不能重新计算MRP'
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

      const persistResult = await persistMrpResult(productionOrder, materialRequirements);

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
          persisted: true,
          orderStatus: persistResult.orderStatus,
          ready: persistResult.ready,
          summary: {
            totalItems: materialRequirements.length,
            sufficientItems: materialRequirements.filter(m => m.status === 'sufficient').length,
            insufficientItems: materialRequirements.filter(m => m.status === 'insufficient').length,
            totalShortageValue: materialRequirements.reduce((sum, m) => sum + m.shortage, 0)
          }
        },
        message: persistResult.ready
          ? 'MRP计算完成，物料需求已写回工单，工单已置为可投产（就绪）'
          : 'MRP计算完成，物料需求已写回工单；存在缺料，工单暂不能投产，请先补足库存'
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
              insufficientMaterials: 0,
              readyOrders: 0,
              shortageOrders: 0
            }
          }
        };
      }

      const materialRequirementsMap = new Map();
      const orderResults = [];

      for (const order of productionOrders) {
        const bom = await Bom.findOne({
          productCode: order.productCode,
          status: 'active'
        }).populate('items.materialId', 'materialCode materialName currentStock unit safetyStock supplier');

        if (!bom) {
          orderResults.push({
            orderNo: order.orderNo,
            productName: order.productName,
            status: 'no_bom',
            message: '未配置BOM'
          });
          continue;
        }

        const quantity = order.quantity;
        const orderRequirements = [];

        for (const item of bom.items) {
          const material = item.materialId;
          if (!material) continue;

          const itemRequired = item.quantity * quantity;
          const currentStock = material.currentStock || 0;
          const shortage = Math.max(0, itemRequired - currentStock);

          orderRequirements.push({
            materialId: material._id,
            materialCode: material.materialCode,
            materialName: material.materialName,
            unit: material.unit,
            bomQuantity: item.quantity,
            requiredQuantity: itemRequired,
            currentStock,
            safetyStock: material.safetyStock,
            shortage,
            supplier: material.supplier,
            status: shortage > 0 ? 'insufficient' : 'sufficient'
          });

          const key = material.materialCode;
          if (!materialRequirementsMap.has(key)) {
            materialRequirementsMap.set(key, {
              materialId: material._id,
              materialCode: material.materialCode,
              materialName: material.materialName,
              unit: material.unit,
              currentStock,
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

        const persistResult = await persistMrpResult(order, orderRequirements);
        orderResults.push({
          orderId: order._id,
          orderNo: order.orderNo,
          productName: order.productName,
          status: persistResult.ready ? 'ready' : 'shortage',
          orderStatus: persistResult.orderStatus,
          shortageItems: persistResult.shortageItems.map(m => ({
            materialCode: m.materialCode,
            materialName: m.materialName,
            shortage: m.shortage,
            unit: m.unit
          }))
        });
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
          orderResults,
          summary: {
            totalOrders: productionOrders.length,
            totalMaterials: allMaterialRequirements.length,
            sufficientMaterials: allMaterialRequirements.filter(m => m.status === 'sufficient').length,
            insufficientMaterials: allMaterialRequirements.filter(m => m.status === 'insufficient').length,
            readyOrders: orderResults.filter(o => o.status === 'ready').length,
            shortageOrders: orderResults.filter(o => o.status === 'shortage').length,
            noBomOrders: orderResults.filter(o => o.status === 'no_bom').length
          }
        },
        message: `批量计算完成：${orderResults.filter(o => o.status === 'ready').length} 张工单已置为可投产，${orderResults.filter(o => o.status === 'shortage').length} 张工单存在缺料`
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
