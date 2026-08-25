const Material = require('../models/Material');
const InventoryTransaction = require('../models/InventoryTransaction');
const dayjs = require('dayjs');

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
      const body = request.body;
      if (body.currentStock != null && body.currentStock < 0) {
        return reply.status(400).send({ success: false, message: '库存数量不能为负数' });
      }
      if (body.safetyStock != null && body.safetyStock < 0) {
        return reply.status(400).send({ success: false, message: '安全库存不能为负数' });
      }
      if (body.unitPrice != null && body.unitPrice < 0) {
        return reply.status(400).send({ success: false, message: '单价不能为负数' });
      }
      const material = new Material(body);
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
      const existing = await Material.findById(request.params.id);
      if (!existing) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      const oldStock = existing.currentStock || 0;
      const newStock = request.body.currentStock;

      if (newStock != null && newStock < 0) {
        return reply.status(400).send({
          success: false,
          message: '库存数量不能为负数'
        });
      }
      if (request.body.safetyStock != null && request.body.safetyStock < 0) {
        return reply.status(400).send({
          success: false,
          message: '安全库存不能为负数'
        });
      }
      if (request.body.unitPrice != null && request.body.unitPrice < 0) {
        return reply.status(400).send({
          success: false,
          message: '单价不能为负数'
        });
      }

      const updateData = { ...request.body };
      delete updateData.adjustRemark;

      const material = await Material.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true, runValidators: true }
      );

      if (newStock != null && newStock !== oldStock) {
        const diff = newStock - oldStock;
        const transactionNo = `IT${dayjs().format('YYYYMMDDHHmmssSSS')}${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
        const transaction = new InventoryTransaction({
          transactionNo,
          materialId: material._id,
          materialCode: material.materialCode,
          materialName: material.materialName,
          type: diff > 0 ? 'inbound' : 'outbound',
          quantity: Math.abs(diff),
          unit: material.unit,
          balanceAfter: material.currentStock,
          reason: 'manual_adjust',
          remarks: request.body.adjustRemark || `手动调整库存：${oldStock} → ${newStock}`,
          createdBy: request.user.userId
        });
        await transaction.save();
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
