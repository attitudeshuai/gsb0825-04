const ProductionOrder = require('../models/ProductionOrder');
const SalesOrder = require('../models/SalesOrder');
const Material = require('../models/Material');
const inventoryService = require('../services/inventoryService');
const dayjs = require('dayjs');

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
      const order = new ProductionOrder({
        ...request.body,
        orderNo,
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
      .populate('materialRequirements.materialId', 'materialCode materialName currentStock unit');
    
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
      const order = await ProductionOrder.findByIdAndUpdate(
        request.params.id,
        request.body,
        { new: true, runValidators: true }
      );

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

      // 完工涉及库存扣减/入库与销售订单联动，必须走 /complete 结案接口，禁止在此直接改为 completed
      if (status === 'completed') {
        return reply.status(400).send({
          success: false,
          message: '工单完工请调用完工结案接口，以确保库存扣减与流水一致'
        });
      }

      const updateData = { status };
      if (status === 'in_production') {
        updateData.actualStartDate = new Date();
      }

      const order = await ProductionOrder.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true }
      );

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
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 工单领料：按未领量(requiredQuantity - allocatedQuantity)出库，可分次领料。
  // body 可选 items:[{ materialId, quantity }] 指定本次领用量；不传则领用全部剩余需求。
  fastify.post('/api/production-orders/:id/pick', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (!['ready', 'in_production'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: '仅可投产(就绪)或生产中的工单可以领料'
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单无物料需求，请先通过MRP写回物料需求'
        });
      }

      // 计算本次实际领用量：默认领满剩余需求；若指定 items 则按指定量且不超过剩余需求
      const requestedMap = new Map();
      if (Array.isArray(request.body?.items)) {
        for (const it of request.body.items) {
          requestedMap.set(String(it.materialId), Number(it.quantity) || 0);
        }
      }

      const pickLines = [];
      for (const req of order.materialRequirements) {
        const remaining = req.requiredQuantity - (req.allocatedQuantity || 0);
        if (remaining <= 0) continue;

        let qty = remaining;
        if (requestedMap.size > 0) {
          const asked = requestedMap.get(String(req.materialId)) || 0;
          qty = Math.min(asked, remaining);
        }
        if (qty <= 0) continue;

        pickLines.push({
          materialId: req.materialId,
          materialCode: req.materialCode,
          materialName: req.materialName,
          unit: req.unit,
          quantity: qty
        });
      }

      if (pickLines.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '没有可领用的物料（需求已全部领满或本次领用量为0）'
        });
      }

      // 原子批量出库：任一物料库存不足则整单拒绝并返回缺料清单
      const result = await inventoryService.batchStockOut({
        lines: pickLines,
        source: 'picking',
        ref: { type: 'production_order', id: order._id, no: order.orderNo },
        operator: request.user.userId,
        remarks: `工单${order.orderNo}领料`
      });

      if (!result.ok) {
        return reply.status(400).send({
          success: false,
          message: '库存不足，无法领料',
          data: { shortages: result.shortages }
        });
      }

      // 出库成功后，以原子条件更新累加领用分配量：
      // 条件要求工单仍处于可领料状态，并按物料逐条 $inc allocatedQuantity。
      // 若条件不满足（状态被并发改动/工单消失）或写库异常，则补偿回滚已出库的库存。
      try {
        const { updateOps, arrayFilters } = buildAllocationInc(pickLines);
        const upd = await ProductionOrder.updateOne(
          { _id: order._id, status: { $in: ['ready', 'in_production'] } },
          updateOps,
          arrayFilters.length ? { arrayFilters } : {}
        );

        if (upd.matchedCount === 0) {
          await inventoryService.compensateStockOut(result.done);
          return reply.status(409).send({
            success: false,
            message: '工单状态已变更，领料未生效，库存已回滚'
          });
        }
      } catch (persistErr) {
        await inventoryService.compensateStockOut(result.done);
        return reply.status(400).send({
          success: false,
          message: '领料写入失败，库存已回滚：' + persistErr.message
        });
      }

      const updatedOrder = await ProductionOrder.findById(order._id);
      return {
        success: true,
        data: updatedOrder,
        message: '领料成功，库存已扣减'
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 工单完工结案：倒冲未领用余料出库 + 成品入库 + 更新完成数量 + 联动销售订单
  fastify.post('/api/production-orders/:id/complete', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (order.status === 'completed') {
        return reply.status(400).send({
          success: false,
          message: '工单已完工，请勿重复结案'
        });
      }

      if (!['ready', 'in_production'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: '仅可投产(就绪)或生产中的工单可以完工结案'
        });
      }

      // 只允许一次性满额结案，禁止部分完工：
      // 模型仅有单一 completedQuantity 与二元 completed 状态，按比例倒冲会导致
      // 工单被标记完成却残留未生产数量、且 allocated==required 不变量被破坏。
      const requested = request.body?.completedQuantity;
      if (requested != null && Number(requested) !== order.quantity) {
        return reply.status(400).send({
          success: false,
          message: `仅支持一次性满额结案，完成数量必须等于工单数量 ${order.quantity}`
        });
      }
      const targetCompleted = order.quantity;

      // 1) 倒冲：把尚未领用的余料一次性出库（requiredQuantity - allocatedQuantity）
      const backflushLines = [];
      (order.materialRequirements || []).forEach(req => {
        const remaining = req.requiredQuantity - (req.allocatedQuantity || 0);
        if (remaining > 0) {
          backflushLines.push({
            materialId: req.materialId,
            materialCode: req.materialCode,
            materialName: req.materialName,
            unit: req.unit,
            quantity: remaining
          });
        }
      });

      let backflushDone = [];
      if (backflushLines.length > 0) {
        const bfResult = await inventoryService.batchStockOut({
          lines: backflushLines,
          source: 'backflush',
          ref: { type: 'production_order', id: order._id, no: order.orderNo },
          operator: request.user.userId,
          remarks: `工单${order.orderNo}完工倒冲余料`
        });

        if (!bfResult.ok) {
          // 缺料不能完工，且未产生任何库存副作用（batchStockOut 已回滚）
          return reply.status(400).send({
            success: false,
            message: '余料库存不足，无法完工结案',
            data: { shortages: bfResult.shortages }
          });
        }
        backflushDone = bfResult.done;
      }

      // 2) 成品入库：产成品本身也是一条 Material（按 productCode 定位）
      let finishedInResult = null;
      const finishedMaterial = await Material.findOne({ materialCode: order.productCode });
      if (!finishedMaterial) {
        // 找不到对应成品物料则不静默结案：回滚已倒冲的余料并提示先建成品物料
        await inventoryService.compensateStockOut(backflushDone);
        return reply.status(400).send({
          success: false,
          message: `未找到编码为 ${order.productCode} 的成品物料，无法完工入库，请先创建对应成品物料`
        });
      }
      finishedInResult = await inventoryService.stockIn({
        materialId: finishedMaterial._id,
        quantity: targetCompleted,
        source: 'production_in',
        ref: { type: 'production_order', id: order._id, no: order.orderNo },
        operator: request.user.userId,
        remarks: `工单${order.orderNo}完工入库`
      });
      if (!finishedInResult.ok) {
        // 入库失败则回滚已倒冲的余料，保证一致性
        await inventoryService.compensateStockOut(backflushDone);
        return reply.status(400).send({
          success: false,
          message: '成品入库失败：' + finishedInResult.reason
        });
      }

      // 补偿闭包：撤销本次完工产生的全部库存副作用（倒冲出库 + 成品入库）
      const rollbackInventory = async () => {
        await inventoryService.compensateStockOut(backflushDone);
        await inventoryService.compensateStockIn(finishedInResult);
      };

      // 记录结案前的领用分配量快照，供后续回滚时精确还原（避免工单显示已领满而库存已退回）
      const originalAllocated = (order.materialRequirements || []).map(req => ({
        allocatedQuantity: req.allocatedQuantity || 0
      }));

      // 3) 原子条件更新工单：完工 + 满额领用分配 + 完成数量。
      // 条件要求工单仍处于可完工状态，避免并发重复结案；失败则回滚库存。
      let updatedOrder;
      try {
        const setAllocated = {};
        (order.materialRequirements || []).forEach((req, idx) => {
          setAllocated[`materialRequirements.${idx}.allocatedQuantity`] = req.requiredQuantity;
        });

        const upd = await ProductionOrder.updateOne(
          { _id: order._id, status: { $in: ['ready', 'in_production'] } },
          {
            $set: {
              status: 'completed',
              completedQuantity: targetCompleted,
              actualEndDate: new Date(),
              ...setAllocated
            }
          }
        );

        if (upd.matchedCount === 0) {
          await rollbackInventory();
          return reply.status(409).send({
            success: false,
            message: '工单状态已变更，完工未生效，库存已回滚'
          });
        }
        updatedOrder = await ProductionOrder.findById(order._id);
      } catch (persistErr) {
        await rollbackInventory();
        return reply.status(400).send({
          success: false,
          message: '完工写入失败，库存已回滚：' + persistErr.message
        });
      }

      // 4) 联动关联销售订单状态推进；失败则把工单状态、完成数量与领用分配量一并还原到结案前，再回滚库存
      let salesOrderUpdate = null;
      try {
        salesOrderUpdate = await advanceLinkedSalesOrder(updatedOrder);
      } catch (linkErr) {
        const restoreAllocated = {};
        originalAllocated.forEach((snap, idx) => {
          restoreAllocated[`materialRequirements.${idx}.allocatedQuantity`] = snap.allocatedQuantity;
        });
        await ProductionOrder.updateOne(
          { _id: order._id },
          {
            $set: {
              status: order.status,
              completedQuantity: order.completedQuantity,
              actualEndDate: order.actualEndDate || null,
              ...restoreAllocated
            }
          }
        );
        await rollbackInventory();
        return reply.status(400).send({
          success: false,
          message: '销售订单联动失败，工单与库存已回滚：' + linkErr.message
        });
      }

      return {
        success: true,
        data: updatedOrder,
        message: '工单已完工结案，库存已更新',
        salesOrder: salesOrderUpdate
      };
    } catch (error) {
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

/**
 * 构造领料分配量的原子累加更新：对每个被领用的物料，用 arrayFilters 定位到
 * materialRequirements 中对应元素并 $inc allocatedQuantity，从而在数据库侧原子完成，
 * 避免读改写竞态。
 */
function buildAllocationInc(pickLines) {
  const inc = {};
  const arrayFilters = [];
  pickLines.forEach((line, idx) => {
    const key = `elem${idx}`;
    inc[`materialRequirements.$[${key}].allocatedQuantity`] = line.quantity;
    arrayFilters.push({ [`${key}.materialId`]: line.materialId });
  });
  return { updateOps: { $inc: inc }, arrayFilters };
}

/**
 * 完工后联动关联销售订单状态推进。
 * 通过 salesOrderId 或 salesOrderNo 定位销售订单；
 * - 该销售订单关联的全部生产工单都已完工 -> 销售订单置为 completed；
 * - 否则（尚有未完工工单）-> 置为 in_production。
 * 已取消/草稿等无需推进的情况保持不变。
 */
async function advanceLinkedSalesOrder(productionOrder) {
  const link = productionOrder.salesOrderId
    ? { _id: productionOrder.salesOrderId }
    : (productionOrder.salesOrderNo ? { orderNo: productionOrder.salesOrderNo } : null);

  if (!link) return null;

  const salesOrder = await SalesOrder.findOne(link);
  if (!salesOrder || salesOrder.status === 'cancelled') return null;

  // 找到关联同一销售订单的所有生产工单
  const relatedQuery = {
    $or: [
      { salesOrderId: salesOrder._id },
      { salesOrderNo: salesOrder.orderNo }
    ]
  };
  const relatedOrders = await ProductionOrder.find(relatedQuery).select('status');

  const activeOrders = relatedOrders.filter(o => o.status !== 'cancelled');
  const allCompleted = activeOrders.length > 0 && activeOrders.every(o => o.status === 'completed');

  const nextStatus = allCompleted ? 'completed' : 'in_production';
  if (salesOrder.status !== nextStatus) {
    salesOrder.status = nextStatus;
    if (nextStatus === 'completed') {
      salesOrder.actualDeliveryDate = new Date();
    }
    await salesOrder.save();
  }

  return { id: salesOrder._id, orderNo: salesOrder.orderNo, status: salesOrder.status };
}

module.exports = productionOrderRoutes;