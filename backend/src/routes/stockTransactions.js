const StockTransaction = require('../models/StockTransaction');

async function stockTransactionRoutes(fastify, options) {
  fastify.get('/api/stock-transactions', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const {
      page = 1,
      pageSize = 10,
      keyword = '',
      type = '',
      bizType = '',
      refNo = ''
    } = request.query;

    const query = {};
    if (type) {
      query.type = type;
    }
    if (bizType) {
      query.bizType = bizType;
    }
    if (refNo) {
      query.refNo = { $regex: refNo, $options: 'i' };
    }
    if (keyword) {
      query.$or = [
        { materialCode: { $regex: keyword, $options: 'i' } },
        { materialName: { $regex: keyword, $options: 'i' } },
        { transactionNo: { $regex: keyword, $options: 'i' } },
        { refNo: { $regex: keyword, $options: 'i' } }
      ];
    }

    const list = await StockTransaction.find(query)
      .populate('operator', 'name')
      .populate('materialId', 'currentStock')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await StockTransaction.countDocuments(query);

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
}

module.exports = stockTransactionRoutes;
