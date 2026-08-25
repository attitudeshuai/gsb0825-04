const ProductionOrder = require('../models/ProductionOrder');
const SalesOrder = require('../models/SalesOrder');
const Material = require('../models/Material');
const dayjs = require('dayjs');
const { deductStock, addStock, InventoryError } = require('../services/inventoryService');

const WRITABLE_FIELDS = [
  'salesOrderId', 'salesOrderNo', 'productCode', 'productName',
  'quantity', 'unit', 'priority', 'plannedStartDate', 'plannedEndDate',
  'workshop', 'productionLine', 'remarks'
];

function pickWritableFields(body) {
  const picked = {};
  for (const field of WRITABLE_FIELDS) {
    if (body[field] !== undefined) {
      picked[field] = body[field];
    }
  }
  return picked;
}

async function advanceSalesOrderStatus(productionOrder) {
  let salesOrder = null;

  if (productionOrder.salesOrderId) {
    salesOrder = await SalesOrder.findById(productionOrder.salesOrderId);
  } else if (productionOrder.salesOrderNo) {
    salesOrder = await SalesOrder.findOne({ orderNo: productionOrder.salesOrderNo });
  }

  if (!salesOrder) return null;

  const relatedOrders = await ProductionOrder.find({
    $or: [
      { salesOrderId: salesOrder._id },
      { salesOrderNo: salesOrder.orderNo }
    ]
  });

  const allCompleted = relatedOrders.length > 0 &&
    relatedOrders.every(o => o.status === 'completed' || o.status === 'cancelled') &&
    relatedOrders.some(o => o.status === 'completed');

  let statusChanged = false;

  if (allCompleted) {
    if (salesOrder.status !== 'completed' && salesOrder.status !== 'cancelled') {
      salesOrder.status = 'completed';
      salesOrder.actualDeliveryDate = new Date();
      statusChanged = true;
    }
  } else {
    if (salesOrder.status === 'confirmed' || salesOrder.status === 'draft') {
      salesOrder.status = 'in_production';
      statusChanged = true;
    }
  }

  if (statusChanged) {
    await salesOrder.save();
  }

  return salesOrder;
}

async function productionOrderRoutes(fastify, options) {
  fastify.get('/api/production-orders', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, keyword = '', status = '', priority = '' } = request.query;

    const query = {};
    if (keyword) {
      query.$or = [
        { orderNo: { $regex: keyword, $options: 'i' } },
        { productName: { $regex: keyword, $options: 'i' } },
        { salesOrderNo: { $regex: keyword, $options: 'i' } }
      ];
    }
    if (status) {
      query.status = status;
    }
    if (priority) {
      query.priority = priority;
    }

    const orders = await ProductionOrder.find(query)
      .populate('createdBy', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await ProductionOrder.countDocuments(query);

    return {
      success: true,
      data: {
        list: orders,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.post('/api/production-orders', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const orderNo = `PO${dayjs().format('YYYYMMDDHHmmss')}`;
      const data = pickWritableFields(request.body);
      const order = new ProductionOrder({
        ...data,
        orderNo,
        status: 'pending',
        completedQuantity: 0,
        materialRequirements: [],
        createdBy: request.user.userId
      });
      await order.save();

      return reply.status(201).send({
        success: true,
        data: order
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.get('/api/production-orders/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const order = await ProductionOrder.findById(request.params.id)
      .populate('createdBy', 'name')
      .populate('materialRequirements.materialId', 'materialCode materialName currentStock unit safetyStock');

    if (!order) {
      return reply.status(404).send({
        success: false,
        message: '生产工单不存在'
      });
    }

    return {
      success: true,
      data: order
    };
  });

  fastify.put('/api/production-orders/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const existing = await ProductionOrder.findById(request.params.id);
      if (!existing) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (['completed', 'cancelled'].includes(existing.status)) {
        return reply.status(400).send({
          success: false,
          message: `已${existing.status === 'completed' ? '完成' : '取消'}的工单不能编辑`
        });
      }

      const data = pickWritableFields(request.body);
      const order = await ProductionOrder.findByIdAndUpdate(
        request.params.id,
        data,
        { new: true, runValidators: true }
      );

      return {
        success: true,
        data: order
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.delete('/api/production-orders/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    const order = await ProductionOrder.findByIdAndDelete(request.params.id);
    if (!order) {
      return reply.status(404).send({
        success: false,
        message: '生产工单不存在'
      });
    }

    return {
      success: true,
      message: '删除成功'
    };
  });

  fastify.patch('/api/production-orders/:id/status', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { status } = request.body;

      if (status === 'completed') {
        return reply.status(400).send({
          success: false,
          message: '不能直接将工单置为已完成，请使用完工上报接口（POST /api/production-orders/:id/complete）以确保库存倒扣、完成数量更新及销售订单联动'
        });
      }

      if (status === 'ready') {
        return reply.status(400).send({
          success: false,
          message: '不能直接将工单置为就绪，请通过 MRP 计算生成物料需求后自动置为就绪'
        });
      }

      const order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      const allowedTransitions = {
        pending: ['cancelled'],
        ready: ['in_production', 'paused', 'cancelled'],
        in_production: ['paused', 'cancelled'],
        paused: ['in_production', 'cancelled'],
        completed: [],
        cancelled: []
      };

      const allowed = allowedTransitions[order.status] || [];
      if (!allowed.includes(status)) {
        return reply.status(400).send({
          success: false,
          message: `不允许将工单从「${order.status}」变更为「${status}」`
        });
      }

      const updateData = { status };
      if (status === 'in_production') {
        updateData.actualStartDate = order.actualStartDate || new Date();
      }

      const updated = await ProductionOrder.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true }
      );

      return {
        success: true,
        data: updated
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.post('/api/production-orders/:id/pick', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const pickResults = [];
    let order = null;

    try {
      const { items } = request.body;
      order = await ProductionOrder.findById(request.params.id);

      if (!order) {
        return reply.status(404).send({ success: false, message: '生产工单不存在' });
      }

      if (!['ready', 'in_production', 'paused'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: `当前工单状态为「${order.status}」，无法领料。只有就绪/生产中/暂停状态的工单可以领料`
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单尚未计算物料需求，请先执行MRP计算'
        });
      }

      const rawPickItems = items && items.length > 0
        ? items
        : order.materialRequirements.map(mr => ({
            materialId: mr.materialId.toString(),
            quantity: mr.requiredQuantity - (mr.allocatedQuantity || 0)
          })).filter(i => i.quantity > 0);

      if (rawPickItems.length === 0) {
        return reply.status(400).send({ success: false, message: '没有可领用的物料' });
      }

      const pickItemMap = new Map();
      for (const item of rawPickItems) {
        const key = item.materialId.toString();
        const qty = Number(item.quantity) || 0;
        pickItemMap.set(key, (pickItemMap.get(key) || 0) + qty);
      }
      const pickItems = Array.from(pickItemMap.entries()).map(([materialId, quantity]) => ({
        materialId,
        quantity: Math.round(quantity * 1000000) / 1000000
      }));

      const preChecks = [];
      for (const pickItem of pickItems) {
        const mr = order.materialRequirements.find(
          m => m.materialId.toString() === pickItem.materialId.toString()
        );
        if (!mr) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${pickItem.materialId} 不在工单物料需求中`
          });
        }

        const remaining = mr.requiredQuantity - (mr.allocatedQuantity || 0);
        if (pickItem.quantity <= 0) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${mr.materialCode} 领用数量必须大于0`
          });
        }
        if (pickItem.quantity > remaining + 0.0001) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${mr.materialCode} 领用数量 ${pickItem.quantity} 超过待领数量 ${remaining}`
          });
        }

        const material = await Material.findById(pickItem.materialId);
        if (!material) {
          return reply.status(404).send({
            success: false,
            message: `物料 ${pickItem.materialId} 不存在`
          });
        }
        if (material.currentStock < pickItem.quantity) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${material.materialCode} ${material.materialName} 库存不足，当前库存 ${material.currentStock}${material.unit || ''}，需要领用 ${pickItem.quantity}${material.unit || ''}，缺料 ${(pickItem.quantity - material.currentStock).toFixed(2)}${material.unit || ''}`,
            code: 'INSUFFICIENT_STOCK',
            shortageMaterial: {
              materialId: material._id,
              materialCode: material.materialCode,
              materialName: material.materialName,
              currentStock: material.currentStock,
              requiredQuantity: pickItem.quantity,
              shortage: pickItem.quantity - material.currentStock
            }
          });
        }

        preChecks.push({ mr, material, pickItem });
      }

      for (const { mr, pickItem } of preChecks) {
        const result = await deductStock({
          materialId: pickItem.materialId,
          quantity: pickItem.quantity,
          reason: 'picking',
          productionOrderId: order._id,
          productionOrderNo: order.orderNo,
          salesOrderId: order.salesOrderId,
          salesOrderNo: order.salesOrderNo,
          remarks: `工单领料 - ${order.orderNo}`,
          userId: request.user.userId
        });

        mr.allocatedQuantity = (mr.allocatedQuantity || 0) + pickItem.quantity;
        pickResults.push({
          materialId: pickItem.materialId,
          materialCode: result.material.materialCode,
          materialName: result.material.materialName,
          quantity: pickItem.quantity,
          unit: result.material.unit,
          balanceAfter: result.material.currentStock,
          transactionNo: result.transaction.transactionNo
        });
      }

      if (order.status === 'ready') {
        order.status = 'in_production';
        order.actualStartDate = new Date();
      }

      await order.save();

      await advanceSalesOrderStatus(order);

      const updatedOrder = await ProductionOrder.findById(order._id)
        .populate('materialRequirements.materialId', 'materialCode materialName currentStock unit safetyStock');

      return {
        success: true,
        message: '领料成功',
        data: {
          order: updatedOrder,
          pickResults
        }
      };
    } catch (error) {
      if (error instanceof InventoryError) {
        for (const compensated of pickResults) {
          try {
            await addStock({
              materialId: compensated.materialId,
              quantity: compensated.quantity,
              reason: 'other',
              productionOrderId: order?._id,
              productionOrderNo: order?.orderNo,
              remarks: `领料失败回滚 - ${order?.orderNo || ''}`,
              userId: request.user.userId
            });
          } catch (compErr) {
            fastify.log.error(`回滚库存失败: ${compErr.message}`);
          }
        }

        return reply.status(400).send({
          success: false,
          message: error.message,
          code: error.code
        });
      }

      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.post('/api/production-orders/:id/complete', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const deductedMaterials = [];
    let order = null;

    try {
      const { completedQuantity: inputQty } = request.body;
      order = await ProductionOrder.findById(request.params.id);

      if (!order) {
        return reply.status(404).send({ success: false, message: '生产工单不存在' });
      }

      if (!['ready', 'in_production', 'paused'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: `当前工单状态为「${order.status}」，无法完工`
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单尚未计算物料需求，无法完工。请先执行 MRP 计算生成物料需求'
        });
      }

      const remaining = order.quantity - (order.completedQuantity || 0);
      const completeQty = inputQty != null ? inputQty : remaining;

      if (completeQty <= 0) {
        return reply.status(400).send({ success: false, message: '完工数量必须大于0' });
      }
      if (completeQty > remaining + 0.0001) {
        return reply.status(400).send({
          success: false,
          message: `完工数量 ${completeQty} 超过剩余可完工数量 ${remaining}`
        });
      }

      const previousCompleted = order.completedQuantity || 0;
      const cumulativeCompleted = previousCompleted + completeQty;
      const isFullyCompleted = cumulativeCompleted >= order.quantity - 0.0001;
      const completionRatio = cumulativeCompleted / order.quantity;
      const backflushItems = [];

      for (const mr of order.materialRequirements) {
        let targetAllocated;
        if (isFullyCompleted) {
          targetAllocated = mr.requiredQuantity;
        } else {
          targetAllocated = Math.round(mr.requiredQuantity * completionRatio * 1000000) / 1000000;
        }
        const shouldDeduct = targetAllocated - (mr.allocatedQuantity || 0);
        if (shouldDeduct > 0.0001) {
          backflushItems.push({ mr, quantity: Math.round(shouldDeduct * 1000000) / 1000000 });
        }
      }

      for (const { mr, quantity } of backflushItems) {
        const material = await Material.findById(mr.materialId);
        if (!material) {
          return reply.status(404).send({
            success: false,
            message: `物料 ${mr.materialCode} 不存在，无法倒扣库存`
          });
        }
        if (material.currentStock < quantity) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${material.materialCode} ${material.materialName} 库存不足无法完工倒扣，当前库存 ${material.currentStock}${material.unit || ''}，需扣减 ${quantity}${material.unit || ''}。请先完成领料或补充库存。`,
            code: 'INSUFFICIENT_STOCK'
          });
        }
      }

      for (const { mr, quantity } of backflushItems) {
        const result = await deductStock({
          materialId: mr.materialId,
          quantity,
          reason: 'production_out',
          productionOrderId: order._id,
          productionOrderNo: order.orderNo,
          salesOrderId: order.salesOrderId,
          salesOrderNo: order.salesOrderNo,
          remarks: `工单完工倒扣 - ${order.orderNo}（累计完工 ${Math.round(cumulativeCompleted / order.quantity * 10000) / 100}%）`,
          userId: request.user.userId
        });

        mr.allocatedQuantity = (mr.allocatedQuantity || 0) + quantity;
        deductedMaterials.push({
          materialId: mr.materialId,
          materialCode: result.material.materialCode,
          quantity
        });
      }

      order.completedQuantity = (order.completedQuantity || 0) + completeQty;

      if (order.completedQuantity >= order.quantity - 0.0001) {
        order.completedQuantity = order.quantity;
        order.status = 'completed';
        order.actualEndDate = new Date();
      } else if (order.status === 'ready') {
        order.status = 'in_production';
        order.actualStartDate = order.actualStartDate || new Date();
      }

      await order.save();

      const salesOrder = await advanceSalesOrderStatus(order);

      const updatedOrder = await ProductionOrder.findById(order._id)
        .populate('createdBy', 'name')
        .populate('materialRequirements.materialId', 'materialCode materialName currentStock unit safetyStock');

      return {
        success: true,
        message: order.status === 'completed' ? '工单已完工结案' : '完工数量已更新',
        data: {
          order: updatedOrder,
          backflushedMaterials: deductedMaterials,
          salesOrder: salesOrder ? {
            id: salesOrder._id,
            orderNo: salesOrder.orderNo,
            status: salesOrder.status
          } : null
        }
      };
    } catch (error) {
      if (error instanceof InventoryError) {
        for (const item of deductedMaterials) {
          try {
            await addStock({
              materialId: item.materialId,
              quantity: item.quantity,
              reason: 'other',
              productionOrderId: order?._id,
              productionOrderNo: order?.orderNo,
              remarks: `完工失败回滚 - ${order?.orderNo || ''}`,
              userId: request.user.userId
            });
          } catch (compErr) {
            fastify.log.error(`完工回滚库存失败: ${compErr.message}`);
          }
        }

        return reply.status(400).send({
          success: false,
          message: error.message,
          code: error.code
        });
      }

      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.get('/api/production-orders/stats/summary', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const stats = await ProductionOrder.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' }
        }
      }
    ]);

    return {
      success: true,
      data: stats
    };
  });
}

module.exports = productionOrderRoutes;
