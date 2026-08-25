const ProductionOrder = require('../models/ProductionOrder');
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
      const updateData = { status };
      
      if (status === 'in_production') {
        updateData.actualStartDate = new Date();
      } else if (status === 'completed') {
        updateData.actualEndDate = new Date();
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
