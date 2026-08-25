const Bom = require('../models/Bom');
const Material = require('../models/Material');

async function bomRoutes(fastify, options) {
  fastify.get('/api/boms', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, keyword = '', status = '' } = request.query;
    
    const query = {};
    if (keyword) {
      query.$or = [
        { productCode: { $regex: keyword, $options: 'i' } },
        { productName: { $regex: keyword, $options: 'i' } }
      ];
    }
    if (status) {
      query.status = status;
    }

    const boms = await Bom.find(query)
      .populate('createdBy', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await Bom.countDocuments(query);

    return {
      success: true,
      data: {
        list: boms,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.get('/api/boms/all', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const boms = await Bom.find({ status: 'active' })
      .select('productCode productName version')
      .sort({ productCode: 1 });

    return {
      success: true,
      data: boms
    };
  });

  fastify.post('/api/boms', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const bom = new Bom({
        ...request.body,
        createdBy: request.user.userId
      });
      await bom.save();

      return reply.status(201).send({
        success: true,
        data: bom
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.get('/api/boms/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const bom = await Bom.findById(request.params.id)
      .populate('createdBy', 'name')
      .populate('items.materialId', 'materialCode materialName currentStock unit');
    
    if (!bom) {
      return reply.status(404).send({
        success: false,
        message: 'BOM不存在'
      });
    }

    return {
      success: true,
      data: bom
    };
  });

  fastify.get('/api/boms/product/:productCode', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const bom = await Bom.findOne({ 
      productCode: request.params.productCode,
      status: 'active'
    }).populate('items.materialId', 'materialCode materialName currentStock unit');
    
    if (!bom) {
      return reply.status(404).send({
        success: false,
        message: '该产品的BOM不存在'
      });
    }

    return {
      success: true,
      data: bom
    };
  });

  fastify.put('/api/boms/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const bom = await Bom.findByIdAndUpdate(
        request.params.id,
        request.body,
        { new: true, runValidators: true }
      );

      if (!bom) {
        return reply.status(404).send({
          success: false,
          message: 'BOM不存在'
        });
      }

      return {
        success: true,
        data: bom
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.delete('/api/boms/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    const bom = await Bom.findByIdAndDelete(request.params.id);
    if (!bom) {
      return reply.status(404).send({
        success: false,
        message: 'BOM不存在'
      });
    }

    return {
      success: true,
      message: '删除成功'
    };
  });
}

module.exports = bomRoutes;
