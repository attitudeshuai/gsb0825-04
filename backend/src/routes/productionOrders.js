const ProductionOrder = require('../models/ProductionOrder');
const Material = require('../models/Material');
const SalesOrder = require('../models/SalesOrder');
const StockTransaction = require('../models/StockTransaction');
const dayjs = require('dayjs');
const { applyStockMovements, InventoryError, BIZ_TYPES, round4 } = require('../services/inventoryService');

const PICKABLE_STATUSES = ['ready', 'in_production', 'paused'];
const COMPLETABLE_STATUSES = ['in_production', 'paused'];
const CANCELLABLE_STATUSES = ['pending', 'ready', 'in_production', 'paused'];

const ALLOWED_STATUS_TRANSITIONS = {
  pending: [],
  ready: ['in_production', 'paused'],
  in_production: ['paused'],
  paused: ['in_production'],
  completed: [],
  cancelled: []
};

function buildShortageMessage(shortages) {
  const detail = shortages
    .map(s => `${s.materialName || s.materialCode} 缺 ${s.shortageQty}${s.unit || ''}`)
    .join('；');
  return `缺料，无法领料：${detail}`;
}

/**
 * 原子预占工单物料分配量：
 * arrayFilters 中对数组元素写字面量阈值守卫「已分配 <= 需求量 - 本次量」，
 * $inc 在单文档原子更新内重新评估条件；并发超领时数组元素不命中，
 * modifiedCount=0。注意必须用 modifiedCount 判定（文档存在但无元素命中时
 * matchedCount 仍为 1）。
 */
async function reserveAllocation(orderId, materialId, qty, maxAllocated, statusFilter) {
  const filter = { _id: orderId };
  if (statusFilter) {
    Object.assign(filter, statusFilter);
  }
  const res = await ProductionOrder.updateOne(
    filter,
    { $inc: { 'materialRequirements.$[elem].allocatedQuantity': round4(qty) } },
    {
      arrayFilters: [
        { 'elem.materialId': materialId },
        { 'elem.allocatedQuantity': { $lte: round4(maxAllocated) } }
      ]
    }
  );
  return res.modifiedCount === 1;
}

/** 回滚已预占的分配量（预占成功后库存扣减失败时使用）；字面量守卫不回退成负数 */
async function releaseAllocation(orderId, materialId, qty) {
  await ProductionOrder.updateOne(
    { _id: orderId },
    { $inc: { 'materialRequirements.$[elem].allocatedQuantity': round4(-qty) } },
    {
      arrayFilters: [
        { 'elem.materialId': materialId },
        { 'elem.allocatedQuantity': { $gte: round4(qty) } }
      ]
    }
  );
}

/** 原子预占完工数量：字面量阈值守卫「已完工 <= 计划量 - 本次量」且工单处于可完工状态 */
async function reserveCompletion(orderId, qty, maxCompleted) {
  const res = await ProductionOrder.updateOne(
    {
      _id: orderId,
      status: { $in: COMPLETABLE_STATUSES },
      completedQuantity: { $lte: round4(maxCompleted) }
    },
    { $inc: { completedQuantity: round4(qty) } }
  );
  return res.modifiedCount === 1;
}

/** 回滚已预占的完工数量；守卫不回退成负数 */
async function releaseCompletion(orderId, qty) {
  await ProductionOrder.updateOne(
    { _id: orderId, completedQuantity: { $gte: round4(qty) } },
    { $inc: { completedQuantity: round4(-qty) } }
  );
}

/**
 * 取消工单：原子认领取消状态 -> 以出入库流水台账为事实依据，
 * 退回净出库但未被已完工数量耗用的物料（生成反向入库流水）->
 * 分配量对齐实际耗用量，保证工单已领记录与库存流水对得上账。
 * 该函数幂等且可重入：与领料/完工并发交错时重复调用，多次对账后库存收敛到一致。
 */
async function cancelProductionOrder(orderId, userId) {
  const claimed = await ProductionOrder.findOneAndUpdate(
    { _id: orderId, status: { $in: CANCELLABLE_STATUSES } },
    { $set: { status: 'cancelled' } },
    { new: true }
  );

  if (!claimed) {
    const error = new Error('工单当前状态不允许取消（仅待处理/就绪/生产中/暂停的工单可取消）');
    error.statusCode = 400;
    throw error;
  }

  const result = await reconcileCancelledOrder(orderId, userId);
  const order = await ProductionOrder.findById(orderId);
  return { order, returnedCount: result.returnedCount };
}

/**
 * 取消对账：以出入库流水台账为事实依据，退回「已出库但未被已完工数量耗用」的物料。
 * 并发安全：每个物料的退库差额用 returnedQuantity 做乐观锁原子认领
 * （arrayFilters 要求退库认领量等于读取快照，$inc 认领差额；modifiedCount=1 才算认领成功），
 * 与取消流程/领料完工收敛对账并发时，同一差额只有一个请求能认领成功，只退一次；
 * 认领冲突则重读流水重算差额后重试，最终把应退部分全部退清。
 */
async function reconcileCancelledOrder(orderId, userId, maxAttempts = 3) {
  let totalReturned = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const order = await ProductionOrder.findById(orderId);
    if (!order || order.status !== 'cancelled') {
      return { returnedCount: totalReturned };
    }

    const ratio = order.completedQuantity > 0 ? order.completedQuantity / order.quantity : 0;

    const txns = await StockTransaction.find({
      refType: 'ProductionOrder',
      refId: order._id,
      bizType: { $in: [BIZ_TYPES.PRODUCTION_PICK, BIZ_TYPES.BACKFLUSH, BIZ_TYPES.PICK_RETURN] }
    });

    const issuedMap = new Map();
    const returnedMap = new Map();
    for (const t of txns) {
      const key = String(t.materialId);
      if (t.type === 'outbound') {
        issuedMap.set(key, round4((issuedMap.get(key) || 0) + t.quantity));
      } else {
        returnedMap.set(key, round4((returnedMap.get(key) || 0) + t.quantity));
      }
    }

    const claims = [];
    const aligns = [];

    for (const req of order.materialRequirements || []) {
      const key = String(req.materialId);
      const consumed = ratio > 0 ? round4(req.requiredQuantity * ratio) : 0;
      const issued = round4(issuedMap.get(key) || 0);
      const returnedInTxn = round4(returnedMap.get(key) || 0);
      // 退库流水应达到的累计量 = 已出库 - 已耗用；与已退流水之差即本次还需认领的差额
      const targetReturned = round4(Math.max(0, issued - consumed));
      const need = round4(targetReturned - returnedInTxn);
      const claimedSnapshot = round4(req.returnedQuantity || 0);

      if (need > 0) {
        claims.push({
          materialId: req.materialId,
          need,
          claimedSnapshot,
          orderNo: order.orderNo
        });
      }

      // 分配量对齐「实际耗用」（不超过净出库、不为负），$set 幂等
      const aligned = round4(Math.max(0, Math.min(consumed, issued)));
      aligns.push({ materialId: req.materialId, aligned });
    }

    for (const align of aligns) {
      await ProductionOrder.updateOne(
        { _id: orderId },
        { $set: { 'materialRequirements.$[elem].allocatedQuantity': align.aligned } },
        { arrayFilters: [{ 'elem.materialId': align.materialId }] }
      );
    }

    if (claims.length === 0) {
      return { returnedCount: totalReturned };
    }

    // 乐观锁原子认领：只有认领量快照未变的更新能命中，并发对账互不重复
    const claimedOk = [];
    let conflict = false;

    for (const claim of claims) {
      const res = await ProductionOrder.updateOne(
        { _id: orderId, status: 'cancelled' },
        { $inc: { 'materialRequirements.$[elem].returnedQuantity': claim.need } },
        {
          arrayFilters: [
            { 'elem.materialId': claim.materialId },
            { 'elem.returnedQuantity': claim.claimedSnapshot }
          ]
        }
      );
      if (res.modifiedCount === 1) {
        claimedOk.push(claim);
      } else {
        conflict = true;
      }
    }

    if (claimedOk.length > 0) {
      try {
        const created = await applyStockMovements(
          claimedOk.map(claim => ({
            materialId: claim.materialId,
            quantity: claim.need,
            bizType: BIZ_TYPES.PICK_RETURN,
            refType: 'ProductionOrder',
            refId: orderId,
            refNo: claim.orderNo,
            remarks: `工单 ${claim.orderNo} 取消，退回已领未耗物料`
          })),
          userId
        );
        totalReturned += created.length;
      } catch (moveError) {
        // 退库流水写入失败：回滚认领量，交上层重试
        for (const claim of claimedOk) {
          await ProductionOrder.updateOne(
            { _id: orderId },
            { $inc: { 'materialRequirements.$[elem].returnedQuantity': round4(-claim.need) } },
            { arrayFilters: [{ 'elem.materialId': claim.materialId }] }
          );
        }
        throw moveError;
      }
    }

    if (!conflict) {
      return { returnedCount: totalReturned };
    }
    // 有物料被并发对账抢先认领：重读流水（对方退库流水已可见）后重算重试
  }

  return { returnedCount: totalReturned };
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
      const order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      const hasAllocation = (order.materialRequirements || []).some(r => (r.allocatedQuantity || 0) > 0);
      if (hasAllocation) {
        if (request.body.quantity !== undefined && Number(request.body.quantity) !== Number(order.quantity)) {
          return reply.status(400).send({
            success: false,
            message: '工单已有领料记录，不能修改生产数量'
          });
        }
        if (request.body.productCode !== undefined && request.body.productCode !== order.productCode) {
          return reply.status(400).send({
            success: false,
            message: '工单已有领料记录，不能修改产品'
          });
        }
      }

      const updateData = { ...request.body };
      delete updateData.status;
      delete updateData.completedQuantity;
      delete updateData.materialRequirements;

      const updated = await ProductionOrder.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true, runValidators: true }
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

  fastify.delete('/api/production-orders/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    const order = await ProductionOrder.findById(request.params.id);
    if (!order) {
      return reply.status(404).send({
        success: false,
        message: '生产工单不存在'
      });
    }

    const hasAllocation = (order.materialRequirements || []).some(r => (r.allocatedQuantity || 0) > 0);
    if (hasAllocation || ['in_production', 'completed'].includes(order.status)) {
      return reply.status(400).send({
        success: false,
        message: '工单已有领料或完工记录，不能删除'
      });
    }

    await ProductionOrder.findByIdAndDelete(request.params.id);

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
      const order = await ProductionOrder.findById(request.params.id);

      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (status === 'completed') {
        return reply.status(400).send({
          success: false,
          message: '完工请使用"完工上报"操作，系统将自动更新完成数量与库存'
        });
      }

      if (status === 'ready') {
        return reply.status(400).send({
          success: false,
          message: '就绪状态由MRP计算自动设置，不能手动修改'
        });
      }

      // 取消走专用业务逻辑：原子认领 + 退回已领物料 + 反向流水
      if (status === 'cancelled') {
        try {
          const result = await cancelProductionOrder(request.params.id, request.user.userId);
          return {
            success: true,
            data: result.order,
            message: result.returnedCount > 0
              ? `工单已取消，${result.returnedCount} 项已领未耗物料已退回库存并生成退库流水`
              : '工单已取消'
          };
        } catch (cancelError) {
          return reply.status(cancelError.statusCode || 400).send({
            success: false,
            message: cancelError.message
          });
        }
      }

      const allowed = ALLOWED_STATUS_TRANSITIONS[order.status] || [];
      if (!allowed.includes(status)) {
        return reply.status(400).send({
          success: false,
          message: `工单当前状态为「${order.status}」，不能变更为「${status}」`
        });
      }

      // 条件更新：以当前状态为守卫，并发下只有一个状态切换能命中，避免丢更新
      const setData = { status };
      if (status === 'in_production' && !order.actualStartDate) {
        setData.actualStartDate = new Date();
      }

      const updated = await ProductionOrder.findOneAndUpdate(
        { _id: request.params.id, status: order.status },
        { $set: setData },
        { new: true }
      );

      if (!updated) {
        return reply.status(400).send({
          success: false,
          message: '工单状态已被其他操作变更，请刷新后重试'
        });
      }

      return {
        success: true,
        data: updated,
        message: '状态更新成功'
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 生产领料：原子预占分配量 -> 校验库存并原子扣减 -> 失败回滚预占；缺料整单拒绝
  fastify.post('/api/production-orders/:id/pick', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const reserved = [];
    let stockSettled = false;
    let order = null;
    try {
      order = await ProductionOrder.findById(request.params.id);
      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '生产工单不存在'
        });
      }

      if (!PICKABLE_STATUSES.includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: '当前工单状态不允许领料（需先通过MRP计算进入就绪状态）'
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单尚无物料需求，请先进行MRP计算'
        });
      }

      const pickItems = Array.isArray(request.body?.items) ? request.body.items : [];
      const pickMap = new Map();
      const defaultPick = pickItems.length === 0;

      if (!defaultPick) {
        for (const item of pickItems) {
          const qty = round4(item.quantity);
          if (!Number.isFinite(qty) || qty <= 0) {
            return reply.status(400).send({
              success: false,
              message: '领料数量必须大于0'
            });
          }
          pickMap.set(String(item.materialId), round4((pickMap.get(String(item.materialId)) || 0) + qty));
        }
      } else {
        for (const req of order.materialRequirements) {
          const remaining = round4(req.requiredQuantity - (req.allocatedQuantity || 0));
          if (remaining > 0) {
            pickMap.set(String(req.materialId), remaining);
          }
        }
      }

      if (pickMap.size === 0) {
        return reply.status(400).send({
          success: false,
          message: '物料已全部领用，无可领数量'
        });
      }

      // 第一步：原子预占工单分配量（带需求数量守卫），先占工单再动库存
      for (const [materialKey, qty] of pickMap) {
        const req = order.materialRequirements.find(r => String(r.materialId) === materialKey);
        if (!req) {
          return reply.status(400).send({
            success: false,
            message: `物料 ${materialKey} 不在工单物料需求中`
          });
        }

        const ok = await reserveAllocation(
          order._id,
          req.materialId,
          qty,
          round4(req.requiredQuantity - qty),
          { status: { $in: PICKABLE_STATUSES } }
        );

        if (!ok) {
          // 默认领料（领剩余量）并发下可能已被其他领料领完：查最新值，确认已领齐则跳过
          if (defaultPick) {
            const fresh = await ProductionOrder.findById(order._id)
              .select('status materialRequirements');
            if (!fresh || !PICKABLE_STATUSES.includes(fresh.status)) {
              for (const r of reserved) {
                await releaseAllocation(order._id, r.materialId, r.qty);
              }
              return reply.status(400).send({
                success: false,
                message: '工单状态已变更，不能领料'
              });
            }
            const freshReq = fresh.materialRequirements.find(r => String(r.materialId) === materialKey);
            if (freshReq && round4(freshReq.allocatedQuantity || 0) >= round4(freshReq.requiredQuantity)) {
              continue;
            }
          }

          for (const r of reserved) {
            await releaseAllocation(order._id, r.materialId, r.qty);
          }
          return reply.status(400).send({
            success: false,
            message: `物料「${req.materialName}」领用数量超过需求数量，或工单状态已变更，请刷新后重试（需求 ${req.requiredQuantity}${req.unit || ''}，已领 ${req.allocatedQuantity || 0}${req.unit || ''}）`
          });
        }

        reserved.push({ materialId: req.materialId, qty, req });
      }

      if (reserved.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '物料已全部领用，无可领数量'
        });
      }

      // 第二步：原子扣减库存（库存服务内部防负数、失败补偿）
      const movements = reserved.map(r => ({
        materialId: r.materialId,
        quantity: -r.qty,
        bizType: BIZ_TYPES.PRODUCTION_PICK,
        refType: 'ProductionOrder',
        refId: order._id,
        refNo: order.orderNo,
        remarks: `工单 ${order.orderNo} 生产领料`
      }));

      let transactions;
      try {
        transactions = await applyStockMovements(movements, request.user.userId);
        stockSettled = true;
      } catch (error) {
        // 库存扣减失败（缺料等）：回滚已预占的分配量，库存由库存服务自行补偿
        for (const r of reserved) {
          await releaseAllocation(order._id, r.materialId, r.qty);
        }
        if (error instanceof InventoryError) {
          return reply.status(400).send({
            success: false,
            message: buildShortageMessage(error.shortages),
            shortages: error.shortages
          });
        }
        throw error;
      }

      // 第三步：状态推进（条件更新，仅 ready -> in_production 能命中，天然幂等）
      const startRes = await ProductionOrder.updateOne(
        { _id: order._id, status: 'ready' },
        { $set: { status: 'in_production', actualStartDate: order.actualStartDate || new Date() } }
      );
      const started = startRes.matchedCount === 1;

      let updated = await ProductionOrder.findById(order._id);

      // 并发收敛：若扣料后发现工单已被取消，按流水台账对账退回多扣物料
      let cancelledReturned = 0;
      if (updated.status === 'cancelled') {
        const rec = await reconcileCancelledOrder(order._id, request.user.userId);
        cancelledReturned = rec.returnedCount;
        updated = await ProductionOrder.findById(order._id);
      }

      let salesOrderResult = null;
      if (started && updated.status !== 'cancelled') {
        try {
          salesOrderResult = await syncSalesOrderStatus(updated);
        } catch (syncError) {
          request.log?.error?.(`销售订单联动失败: ${syncError.message}`);
        }
      }

      return {
        success: true,
        data: {
          order: updated,
          started,
          pickedCount: transactions.length,
          cancelledReturned,
          salesOrder: salesOrderResult
        },
        message: updated.status === 'cancelled'
          ? `领料已出库，但工单已被取消：未耗用物料已退回库存（${cancelledReturned} 项退库流水）`
          : `领料成功，${transactions.length} 项物料已出库${started ? '，工单已投产' : ''}${salesOrderResult?.advanced ? `，关联销售订单已推进至「${salesOrderResult.statusLabel}」` : ''}`
      };
    } catch (error) {
      for (const r of reserved) {
        await releaseAllocation(request.params.id, r.materialId, r.qty);
      }
      // 库存已扣但后续处理异常：工单被取消则按台账对账退料，否则生成反向流水恢复库存
      if (stockSettled) {
        try {
          const cur = await ProductionOrder.findById(request.params.id).select('status');
          if (cur && cur.status === 'cancelled') {
            await reconcileCancelledOrder(request.params.id, request.user.userId);
          } else {
            await applyStockMovements(reserved.map(r => ({
              materialId: r.materialId,
              quantity: r.qty,
              bizType: BIZ_TYPES.PICK_RETURN,
              refType: 'ProductionOrder',
              refId: request.params.id,
              refNo: order?.orderNo,
              remarks: `工单 ${order?.orderNo || request.params.id} 领料处理失败，退回已扣物料`
            })), request.user.userId);
          }
        } catch (compensateError) {
          request.log?.error?.(`领料失败补偿异常: ${compensateError.message}`);
        }
      }
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 完工上报：原子预占完成数量 -> 重读计算倒冲 -> 预占分配量 -> 扣库存/成品入库 -> 结案；任一步失败全部回滚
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

      if (!COMPLETABLE_STATUSES.includes(order.status)) {
        return reply.status(400).send({
          success: false,
          message: '工单未在生产中，不能完工上报（请先领料投产）'
        });
      }

      const completeQty = round4(request.body?.quantity);
      if (!Number.isFinite(completeQty) || completeQty <= 0) {
        return reply.status(400).send({
          success: false,
          message: '完工数量必须大于0'
        });
      }

      if (round4((order.completedQuantity || 0) + completeQty) > round4(order.quantity)) {
        return reply.status(400).send({
          success: false,
          message: `完工数量超过计划数量（计划 ${order.quantity}${order.unit || ''}，已完工 ${order.completedQuantity || 0}${order.unit || ''}）`
        });
      }

      if (!order.materialRequirements || order.materialRequirements.length === 0) {
        return reply.status(400).send({
          success: false,
          message: '工单无物料需求记录，不能完工'
        });
      }

      const fgMaterial = await Material.findOne({
        materialCode: order.productCode,
        status: 'active'
      });

      // 第一步：原子预占完工数量（守卫不超计划 + 状态可完工）
      const reservedCompletion = await reserveCompletion(
        order._id,
        completeQty,
        round4(order.quantity - completeQty)
      );
      if (!reservedCompletion) {
        return reply.status(400).send({
          success: false,
          message: '完工数量超过计划数量，或工单状态已变更，请刷新后重试'
        });
      }

      const reservedAllocs = [];
      const rollbackOrderSide = async () => {
        for (const a of reservedAllocs) {
          await releaseAllocation(order._id, a.materialId, a.qty);
        }
        await releaseCompletion(order._id, completeQty);
      };

      try {
        // 第二步：重读最新工单（拿并发后的真实分配量），按完工进度计算倒冲
        const fresh = await ProductionOrder.findById(order._id);
        const newCompleted = fresh.completedQuantity;
        const ratio = newCompleted / fresh.quantity;

        const backflushItems = [];
        for (const req of fresh.materialRequirements) {
          const targetConsumed = round4(req.requiredQuantity * ratio);
          const backflushQty = round4(targetConsumed - (req.allocatedQuantity || 0));
          if (backflushQty > 0) {
            backflushItems.push({
              materialId: req.materialId,
              qty: backflushQty,
              requiredQuantity: req.requiredQuantity
            });
          }
        }

        // 第三步：原子预占倒冲分配量（守卫不超需求量 + 状态可完工）
        for (const item of backflushItems) {
          const ok = await reserveAllocation(
            fresh._id,
            item.materialId,
            item.qty,
            round4(item.requiredQuantity - item.qty),
            { status: { $in: COMPLETABLE_STATUSES } }
          );
          if (!ok) {
            await rollbackOrderSide();
            return reply.status(400).send({
              success: false,
              message: '工单状态已变更或存在并发完工冲突，请刷新后重试'
            });
          }
          reservedAllocs.push(item);
        }

        // 第四步：库存变动（倒冲出库 + 成品入库），原子防负、失败补偿
        const movements = backflushItems.map(item => ({
          materialId: item.materialId,
          quantity: -item.qty,
          bizType: BIZ_TYPES.BACKFLUSH,
          refType: 'ProductionOrder',
          refId: order._id,
          refNo: order.orderNo,
          remarks: `工单 ${order.orderNo} 完工倒冲扣料`
        }));

        if (fgMaterial) {
          movements.push({
            materialId: fgMaterial._id,
            quantity: completeQty,
            bizType: BIZ_TYPES.FINISH_IN,
            refType: 'ProductionOrder',
            refId: order._id,
            refNo: order.orderNo,
            remarks: `工单 ${order.orderNo} 完工入库 ${order.productName}`
          });
        }

        let transactions;
        try {
          transactions = await applyStockMovements(movements, request.user.userId);
        } catch (error) {
          if (error instanceof InventoryError) {
            await rollbackOrderSide();
            return reply.status(400).send({
              success: false,
              message: `完工扣料失败，存在缺料，请先领料：${error.shortages.map(s => `${s.materialName || s.materialCode} 缺 ${s.shortageQty}${s.unit || ''}`).join('；')}`,
              shortages: error.shortages
            });
          }
          // 非缺料异常：交给 inner catch 统一回滚
          throw error;
        }

        // 第五步：结案（条件更新：仍处于可完工状态且完成量达标才置 completed，已取消/已结案不会命中）
        const finishRes = await ProductionOrder.updateOne(
          {
            _id: fresh._id,
            status: { $in: COMPLETABLE_STATUSES },
            $expr: { $gte: ['$completedQuantity', '$quantity'] }
          },
          [{
            $set: {
              status: { $literal: 'completed' },
              actualEndDate: new Date(),
              updatedAt: new Date(),
              completedQuantity: '$quantity'
            }
          }]
        );
        const isFinished = finishRes.matchedCount === 1;

        if (!isFinished) {
          // 部分完工：暂停中的工单恢复为生产中（条件更新，幂等；已取消不会命中）
          await ProductionOrder.updateOne(
            { _id: fresh._id, status: 'paused' },
            { $set: { status: 'in_production' } }
          );
        }

        let updated = await ProductionOrder.findById(fresh._id);

        // 并发收敛：扣料/入库后发现工单被取消，按流水台账对账退回多领料（成品入库保留）
        let cancelledReturned = 0;
        if (updated.status === 'cancelled') {
          const rec = await reconcileCancelledOrder(fresh._id, request.user.userId);
          cancelledReturned = rec.returnedCount;
          updated = await ProductionOrder.findById(fresh._id);
        }

        let salesOrderResult = null;
        if (updated.status !== 'cancelled') {
          try {
            salesOrderResult = await syncSalesOrderStatus(updated);
          } catch (syncError) {
            request.log?.error?.(`销售订单联动失败: ${syncError.message}`);
          }
        }

        return {
          success: true,
          data: {
            order: updated,
            finished: isFinished && updated.status === 'completed',
            cancelledReturned,
            finishedGoodsInbound: !!fgMaterial,
            transactionCount: transactions.length,
            salesOrder: salesOrderResult
          },
          message: updated.status === 'cancelled'
            ? `完工库存已处理，但工单已被取消：未耗用物料已退回库存（${cancelledReturned} 项退库流水）`
            : isFinished
              ? `工单已完工结案${salesOrderResult?.advanced ? `，关联销售订单已推进至「${salesOrderResult.statusLabel}」` : ''}`
              : `完工上报成功，累计完成 ${updated.completedQuantity}${order.unit || ''}`
        };
      } catch (innerError) {
        await rollbackOrderSide();
        // 若此时工单已被并发取消，按流水台账再对账一次，保证库存与分配量收敛
        try {
          const after = await ProductionOrder.findById(order._id).select('status');
          if (after && after.status === 'cancelled') {
            await reconcileCancelledOrder(order._id, request.user.userId);
          }
        } catch (reconcileError) {
          request.log?.error?.(`取消对账失败: ${reconcileError.message}`);
        }
        throw innerError;
      }
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });
}

async function syncSalesOrderStatus(productionOrder) {
  let salesOrder = null;
  if (productionOrder.salesOrderId) {
    salesOrder = await SalesOrder.findById(productionOrder.salesOrderId);
  }
  if (!salesOrder && productionOrder.salesOrderNo) {
    salesOrder = await SalesOrder.findOne({ orderNo: productionOrder.salesOrderNo });
  }

  if (!salesOrder || salesOrder.status === 'cancelled') {
    return null;
  }

  const linkedOrders = await ProductionOrder.find({
    $or: [
      { salesOrderId: salesOrder._id },
      { salesOrderNo: salesOrder.orderNo }
    ],
    status: { $ne: 'cancelled' }
  });

  const completedByProduct = new Map();
  let hasProductionActivity = false;
  for (const po of linkedOrders) {
    completedByProduct.set(
      po.productCode,
      round4((completedByProduct.get(po.productCode) || 0) + (po.completedQuantity || 0))
    );
    if (['in_production', 'completed'].includes(po.status)) {
      hasProductionActivity = true;
    }
  }

  const allCovered = salesOrder.items.every(
    item => round4(completedByProduct.get(item.productCode) || 0) >= round4(item.quantity)
  );

  const statusLabels = {
    draft: '草稿',
    confirmed: '已确认',
    in_production: '生产中',
    completed: '已完成',
    cancelled: '已取消'
  };

  let newStatus = salesOrder.status;
  if (allCovered) {
    newStatus = 'completed';
    if (salesOrder.status !== 'completed') {
      salesOrder.actualDeliveryDate = new Date();
    }
  } else if (hasProductionActivity && ['draft', 'confirmed'].includes(salesOrder.status)) {
    newStatus = 'in_production';
  }

  const advanced = newStatus !== salesOrder.status;
  if (advanced) {
    salesOrder.status = newStatus;
    await salesOrder.save();
  }

  return {
    salesOrderId: salesOrder._id,
    orderNo: salesOrder.orderNo,
    status: newStatus,
    statusLabel: statusLabels[newStatus],
    advanced
  };
}

module.exports = productionOrderRoutes;
