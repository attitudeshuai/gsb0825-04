const ProductionOrder = require('../models/ProductionOrder');
const Material = require('../models/Material');
const SalesOrder = require('../models/SalesOrder');
const InventoryTransaction = require('../models/InventoryTransaction');
const dayjs = require('dayjs');

// 原子扣减库存：条件更新保证不会扣成负数，库存不足返回 null
async function deductStock(materialId, quantity) {
  return Material.findOneAndUpdate(
    { _id: materialId, currentStock: { $gte: quantity } },
    { $inc: { currentStock: -quantity } },
    { new: true }
  );
}

async function restoreStock(materialId, quantity) {
  return Material.findByIdAndUpdate(materialId, { $inc: { currentStock: quantity } });
}

// 批量扣减，任一失败则回滚已扣部分，保证数据一致
async function applyDeductions(deductions) {
  const done = [];
  for (const d of deductions) {
    const updated = await deductStock(d.materialId, d.quantity);
    if (!updated) {
      for (const prev of done) {
        await restoreStock(prev.materialId, prev.quantity);
      }
      return { ok: false, failed: d };
    }
    done.push({ ...d, balanceAfter: updated.currentStock });
  }
  return { ok: true, done };
}

async function recordTransactions(order, deductions, sourceType, userId) {
  const docs = deductions.map(d => ({
    materialId: d.materialId,
    materialCode: d.materialCode,
    materialName: d.materialName,
    type: 'out',
    quantity: d.quantity,
    balanceAfter: d.balanceAfter,
    sourceType,
    productionOrderId: order._id,
    productionOrderNo: order.orderNo,
    operator: userId
  }));
  if (docs.length > 0) {
    await InventoryTransaction.insertMany(docs);
  }
}

// 工单完工后联动销售订单状态：所有关联工单完工则销售订单完工，否则推进为生产中
async function syncSalesOrderStatus(order) {
  let salesOrder = null;
  if (order.salesOrderId) {
    salesOrder = await SalesOrder.findById(order.salesOrderId);
  }
  if (!salesOrder && order.salesOrderNo) {
    salesOrder = await SalesOrder.findOne({ orderNo: order.salesOrderNo });
  }
  if (!salesOrder || ['cancelled', 'draft'].includes(salesOrder.status)) return;

  const remaining = await ProductionOrder.countDocuments({
    _id: { $ne: order._id },
    $or: [
      { salesOrderId: salesOrder._id },
      { salesOrderNo: salesOrder.orderNo }
    ],
    status: { $nin: ['completed', 'cancelled'] }
  });

  const target = remaining === 0 ? 'completed' : 'in_production';
  if (salesOrder.status !== target) {
    salesOrder.status = target;
    await salesOrder.save();
  }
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
      // 字段白名单：状态/物料需求/分配量/完成数量只能由业务流程接口写入
      const allowedFields = [
        'salesOrderId', 'salesOrderNo', 'productCode', 'productName', 'quantity', 'unit',
        'priority', 'plannedStartDate', 'plannedEndDate', 'workshop', 'productionLine', 'remarks'
      ];
      const createData = {};
      for (const field of allowedFields) {
        if (request.body[field] !== undefined) {
          createData[field] = request.body[field];
        }
      }

      const orderNo = `PO${dayjs().format('YYYYMMDDHHmmss')}`;
      const order = new ProductionOrder({
        ...createData,
        orderNo,
        status: 'pending',
        materialRequirements: [],
        completedQuantity: 0,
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
      // 字段白名单：status、物料需求、完成数量等只能由业务流程接口修改
      const allowedFields = [
        'salesOrderNo', 'productCode', 'productName', 'quantity', 'unit',
        'priority', 'plannedStartDate', 'plannedEndDate',
        'workshop', 'productionLine', 'remarks'
      ];
      const updateData = {};
      for (const field of allowedFields) {
        if (request.body[field] !== undefined) {
          updateData[field] = request.body[field];
        }
      }

      const order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      // 已写入MRP结果的工单不允许再改产品/数量，避免物料需求与工单不一致
      const hasRequirements = order.materialRequirements && order.materialRequirements.length > 0;
      const productChanged = updateData.productCode !== undefined && updateData.productCode !== order.productCode;
      const quantityChanged = updateData.quantity !== undefined && updateData.quantity !== order.quantity;
      if (hasRequirements && (productChanged || quantityChanged)) {
        return reply.status(400).send({
          success: false,
          message: '该工单已写入物料需求，不允许修改产品或生产数量'
        });
      }

      Object.assign(order, updateData);
      await order.save();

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

      // 合法状态迁移：ready 只能由MRP写回产生，completed 只能由完工接口产生
      const ALLOWED_TRANSITIONS = {
        pending: ['cancelled'],
        ready: ['in_production', 'paused', 'cancelled'],
        in_production: ['paused', 'cancelled'],
        paused: ['in_production', 'cancelled'],
        completed: [],
        cancelled: []
      };

      if (!Object.prototype.hasOwnProperty.call(ALLOWED_TRANSITIONS, status)) {
        return reply.status(400).send({
          success: false,
          message: `非法状态：${status}`
        });
      }

      const current = await ProductionOrder.findById(request.params.id).select('status');
      if (!current) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (!ALLOWED_TRANSITIONS[current.status].includes(status)) {
        const hints = {
          'pending-ready': '请先执行MRP计算并写回工单',
          'pending-in_production': '工单需先经MRP写回置为可投产状态',
          completed: '完工请使用完工接口（POST /:id/complete），以同步完成数量、库存与销售订单'
        };
        const hint = hints[`${current.status}-${status}`] || (status === 'completed' ? hints.completed : '');
        return reply.status(400).send({
          success: false,
          message: `不允许从 ${current.status} 变更为 ${status}${hint ? '：' + hint : ''}`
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

  fastify.post('/api/production-orders/:id/issue', {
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

      if (!['ready', 'in_production', 'paused'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: `工单当前状态为 ${order.status}，不能领料`
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单没有物料需求，请先执行MRP计算并写回工单'
        });
      }

      // 未指定领料明细时，默认按剩余需求量全部领用
      let items = request.body.items;
      if (!items || items.length === 0) {
        items = order.materialRequirements
          .map(req => ({
            materialId: String(req.materialId),
            quantity: req.requiredQuantity - (req.allocatedQuantity || 0)
          }))
          .filter(i => i.quantity > 0);
      }

      if (items.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '所有物料需求已领用完，没有可领料的数量'
        });
      }

      // 逐条校验物料合法性与数量为正，并按物料聚合数量
      const quantityMap = new Map();
      for (const item of items) {
        // 兼容 materialId 以对象形式（populate结果）传入的情况
        const itemMaterialId = String(item.materialId && item.materialId._id ? item.materialId._id : item.materialId);
        const req = order.materialRequirements.find(r => String(r.materialId) === itemMaterialId);
        if (!req) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${item.materialId} 不在工单物料需求中`
          });
        }
        if (!item.quantity || item.quantity <= 0) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${req.materialName} 领料数量必须大于0`
          });
        }
        const key = itemMaterialId;
        quantityMap.set(key, (quantityMap.get(key) || 0) + item.quantity);
      }

      // 聚合后再校验每个物料的合计领用量不超过剩余需求，防止同物料多条超领
      for (const [materialId, quantity] of quantityMap) {
        const req = order.materialRequirements.find(r => String(r.materialId) === materialId);
        const remaining = req.requiredQuantity - (req.allocatedQuantity || 0);
        if (quantity > remaining) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${req.materialName} 合计领料数量 ${quantity} 超过剩余需求 ${remaining}`
          });
        }
      }

      // 预校验库存，缺料一次性提示
      const shortages = [];
      const deductions = [];
      for (const [materialId, quantity] of quantityMap) {
        const req = order.materialRequirements.find(r => String(r.materialId) === materialId);
        const material = await Material.findById(materialId);
        const currentStock = material ? material.currentStock : 0;
        if (!material || currentStock < quantity) {
          shortages.push({
            materialId,
            materialCode: req.materialCode,
            materialName: req.materialName,
            requiredQuantity: quantity,
            currentStock,
            shortage: quantity - currentStock,
            unit: req.unit
          });
        } else {
          deductions.push({
            materialId,
            materialCode: material.materialCode,
            materialName: material.materialName,
            quantity
          });
        }
      }

      if (shortages.length > 0) {
        return reply.status(400).send({
          success: false,
          message: `库存不足，无法领料：${shortages.map(s => `${s.materialName}(缺${s.shortage}${s.unit || ''})`).join('、')}`,
          data: { shortages }
        });
      }

      // 原子扣减，失败回滚
      const result = await applyDeductions(deductions);
      if (!result.ok) {
        const material = await Material.findById(result.failed.materialId);
        return reply.status(400).send({
          success: false,
          message: `库存不足，无法领料：${result.failed.materialName} 当前库存 ${material ? material.currentStock : 0}`
        });
      }

      // 更新分配量并记录出库流水；save 或流水写入失败时反向恢复库存与工单，保证数据一致
      const originalAllocated = order.materialRequirements.map(r => r.allocatedQuantity || 0);
      for (const d of result.done) {
        const req = order.materialRequirements.find(r => String(r.materialId) === String(d.materialId));
        req.allocatedQuantity = (req.allocatedQuantity || 0) + d.quantity;
      }
      try {
        await order.save();
        await recordTransactions(order, result.done, 'issue', request.user.userId);
      } catch (err) {
        for (const d of result.done) {
          await restoreStock(d.materialId, d.quantity).catch(() => {});
        }
        order.materialRequirements.forEach((r, i) => { r.allocatedQuantity = originalAllocated[i]; });
        await order.save().catch(() => {});
        return reply.status(500).send({
          success: false,
          message: `领料失败，已回滚库存与工单：${err.message}`
        });
      }

      return {
        success: true,
        data: order,
        message: '领料成功'
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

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

      if (!['ready', 'in_production', 'paused'].includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: `工单当前状态为 ${order.status}，不能完工`
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单没有物料需求，请先执行MRP计算并写回工单，不能完工结案'
        });
      }

      const remainingToComplete = order.quantity - (order.completedQuantity || 0);
      const completeQty = request.body.quantity !== undefined ? Number(request.body.quantity) : remainingToComplete;
      if (!completeQty || completeQty <= 0 || completeQty > remainingToComplete) {
        return reply.status(400).send({
          success: false,
          message: `完工数量必须在 1 ~ ${remainingToComplete} 之间`
        });
      }

      const newCompleted = (order.completedQuantity || 0) + completeQty;

      // 按完成比例倒冲扣减未领用的物料（已领部分不重复扣）
      const shortages = [];
      const deductions = [];
      const targets = new Map();
      for (const req of order.materialRequirements || []) {
        const target = Math.round(req.requiredQuantity * newCompleted / order.quantity * 10000) / 10000;
        targets.set(String(req.materialId), target);
        const additional = target - (req.allocatedQuantity || 0);
        if (additional <= 0) continue;

        const material = await Material.findById(req.materialId);
        const currentStock = material ? material.currentStock : 0;
        if (!material || currentStock < additional) {
          shortages.push({
            materialId: req.materialId,
            materialCode: req.materialCode,
            materialName: req.materialName,
            requiredQuantity: additional,
            currentStock,
            shortage: additional - currentStock,
            unit: req.unit
          });
        } else {
          deductions.push({
            materialId: req.materialId,
            materialCode: material.materialCode,
            materialName: material.materialName,
            quantity: additional
          });
        }
      }

      if (shortages.length > 0) {
        return reply.status(400).send({
          success: false,
          message: `库存不足，无法完工结案：${shortages.map(s => `${s.materialName}(缺${s.shortage}${s.unit || ''})`).join('、')}，请先领料或补足库存`,
          data: { shortages }
        });
      }

      const result = await applyDeductions(deductions);
      if (!result.ok) {
        const material = await Material.findById(result.failed.materialId);
        return reply.status(400).send({
          success: false,
          message: `库存不足，无法完工结案：${result.failed.materialName} 当前库存 ${material ? material.currentStock : 0}`
        });
      }

      // 更新分配量、完成数量与工单状态；任何一步失败都反向恢复库存与工单，保证数据一致
      const snapshot = {
        allocated: order.materialRequirements.map(r => r.allocatedQuantity || 0),
        completedQuantity: order.completedQuantity || 0,
        status: order.status,
        actualEndDate: order.actualEndDate
      };
      for (const req of order.materialRequirements || []) {
        const target = targets.get(String(req.materialId));
        if (target > (req.allocatedQuantity || 0)) {
          req.allocatedQuantity = target;
        }
      }
      order.completedQuantity = newCompleted;
      if (newCompleted >= order.quantity) {
        order.status = 'completed';
        order.actualEndDate = new Date();
      }
      try {
        await order.save();
        await recordTransactions(order, result.done, 'backflush', request.user.userId);

        // 联动销售订单状态
        if (order.status === 'completed') {
          await syncSalesOrderStatus(order);
        }
      } catch (err) {
        for (const d of result.done) {
          await restoreStock(d.materialId, d.quantity).catch(() => {});
        }
        order.materialRequirements.forEach((r, i) => { r.allocatedQuantity = snapshot.allocated[i]; });
        order.completedQuantity = snapshot.completedQuantity;
        order.status = snapshot.status;
        order.actualEndDate = snapshot.actualEndDate;
        await order.save().catch(() => {});
        return reply.status(500).send({
          success: false,
          message: `完工失败，已回滚库存与工单：${err.message}`
        });
      }

      return {
        success: true,
        data: order,
        message: order.status === 'completed' ? '工单已完工结案' : `已完工 ${completeQty}，累计完成 ${newCompleted}`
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

module.exports = productionOrderRoutes;
