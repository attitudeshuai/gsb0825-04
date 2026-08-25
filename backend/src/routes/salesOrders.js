const SalesOrder = require('../models/SalesOrder');
const dayjs = require('dayjs');

async function salesOrderRoutes(fastify, options) {
  fastify.get('/api/sales-orders', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, keyword = '', status = '' } = request.query;
    
    const query = {};
    if (keyword) {
      query.$or = [
        { orderNo: { $regex: keyword, $options: 'i' } },
        { customerName: { $regex: keyword, $options: 'i' } }
      ];
    }
    if (status) {
      query.status = status;
    }

    const orders = await SalesOrder.find(query)
      .populate('createdBy', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await SalesOrder.countDocuments(query);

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

  fastify.post('/api/sales-orders', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const orderNo = `SO${dayjs().format('YYYYMMDDHHmmss')}`;
      const order = new SalesOrder({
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

  fastify.get('/api/sales-orders/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const order = await SalesOrder.findById(request.params.id)
      .populate('createdBy', 'name');
    
    if (!order) {
      return reply.status(404).send({
        success: false,
        message: '销售订单不存在'
      });
    }

    return {
      success: true,
      data: order
    };
  });

  fastify.put('/api/sales-orders/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const order = await SalesOrder.findByIdAndUpdate(
        request.params.id,
        request.body,
        { new: true, runValidators: true }
      );

      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '销售订单不存在'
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

  fastify.delete('/api/sales-orders/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    const order = await SalesOrder.findByIdAndDelete(request.params.id);
    if (!order) {
      return reply.status(404).send({
        success: false,
        message: '销售订单不存在'
      });
    }

    return {
      success: true,
      message: '删除成功'
    };
  });

  fastify.patch('/api/sales-orders/:id/status', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { status } = request.body;
      const order = await SalesOrder.findByIdAndUpdate(
        request.params.id,
        { status },
        { new: true }
      );

      if (!order) {
        return reply.status(404).send({
          success: false,
          message: '销售订单不存在'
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
}

module.exports = salesOrderRoutes;
