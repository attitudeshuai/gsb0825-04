const InventoryTransaction = require('../models/InventoryTransaction');

async function inventoryTransactionRoutes(fastify, options) {
  fastify.get('/api/inventory-transactions', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const {
      page = 1,
      pageSize = 20,
      materialCode = '',
      type = '',
      reason = '',
      productionOrderNo = '',
      startDate = '',
      endDate = ''
    } = request.query;

    const query = {};

    if (materialCode) {
      query.materialCode = { $regex: materialCode, $options: 'i' };
    }
    if (type) {
      query.type = type;
    }
    if (reason) {
      query.reason = reason;
    }
    if (productionOrderNo) {
      query.productionOrderNo = { $regex: productionOrderNo, $options: 'i' };
    }
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        query.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    const list = await InventoryTransaction.find(query)
      .populate('createdBy', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await InventoryTransaction.countDocuments(query);

    return {
      success: true,
      data: {
        list,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.get('/api/inventory-transactions/material/:materialId', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { materialId } = request.params;
    const { page = 1, pageSize = 20 } = request.query;

    const list = await InventoryTransaction.find({ materialId })
      .populate('createdBy', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await InventoryTransaction.countDocuments({ materialId });

    return {
      success: true,
      data: {
        list,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.get('/api/inventory-transactions/stats/summary', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const stats = await InventoryTransaction.aggregate([
      {
        $group: {
          _id: { type: '$type', reason: '$reason' },
          count: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' }
        }
      },
      { $sort: { '_id.type': 1, '_id.reason': 1 } }
    ]);

    return {
      success: true,
      data: stats
    };
  });
}

module.exports = inventoryTransactionRoutes;
