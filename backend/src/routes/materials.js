const Material = require('../models/Material');

async function materialRoutes(fastify, options) {
  fastify.get('/api/materials', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, keyword = '', category = '', status = '' } = request.query;
    
    const query = {};
    if (keyword) {
      query.$or = [
        { materialCode: { $regex: keyword, $options: 'i' } },
        { materialName: { $regex: keyword, $options: 'i' } }
      ];
    }
    if (category) {
      query.category = category;
    }
    if (status) {
      query.status = status;
    }

    const materials = await Material.find(query)
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await Material.countDocuments(query);

    return {
      success: true,
      data: {
        list: materials,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.get('/api/materials/all', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const materials = await Material.find({ status: 'active' })
      .select('materialCode materialName category unit currentStock')
      .sort({ materialCode: 1 });

    return {
      success: true,
      data: materials
    };
  });

  fastify.post('/api/materials', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const material = new Material(request.body);
      await material.save();

      return reply.status(201).send({
        success: true,
        data: material
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.get('/api/materials/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const material = await Material.findById(request.params.id);
    if (!material) {
      return reply.status(404).send({
        success: false,
        message: '物料不存在'
      });
    }

    return {
      success: true,
      data: material
    };
  });

  fastify.put('/api/materials/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      // 字段白名单：currentStock 只能通过 /api/inventory/adjust 调整并留流水
      const allowedFields = [
        'materialCode', 'materialName', 'category', 'unit', 'spec',
        'safetyStock', 'unitPrice', 'supplier', 'status', 'remarks'
      ];
      const updateData = {};
      for (const field of allowedFields) {
        if (request.body[field] !== undefined) {
          updateData[field] = request.body[field];
        }
      }

      const material = await Material.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true, runValidators: true }
      );

      if (!material) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      return {
        success: true,
        data: material
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.delete('/api/materials/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    const material = await Material.findByIdAndDelete(request.params.id);
    if (!material) {
      return reply.status(404).send({
        success: false,
        message: '物料不存在'
      });
    }

    return {
      success: true,
      message: '删除成功'
    };
  });

  fastify.get('/api/materials/stats/low-stock', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const lowStockMaterials = await Material.find({
      $expr: { $lte: ['$currentStock', '$safetyStock'] },
      status: 'active'
    }).sort({ currentStock: 1 });

    return {
      success: true,
      data: lowStockMaterials
    };
  });
}

module.exports = materialRoutes;
