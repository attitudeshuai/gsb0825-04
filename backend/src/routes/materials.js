const Material = require('../models/Material');
const StockTransaction = require('../models/StockTransaction');
const inventoryService = require('../services/inventoryService');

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
      // 库存变动必须通过 /adjust 走出入库流水，禁止在此直接改写 currentStock
      const { currentStock, ...updatable } = request.body;

      const material = await Material.findByIdAndUpdate(
        request.params.id,
        updatable,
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

  // 库存手动调整：替代直接改数字，走出入库流水。
  // body: { type: 'in'|'out', quantity, remarks }
  fastify.post('/api/materials/:id/adjust', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const { type, quantity, remarks } = request.body;
      const qty = Number(quantity);

      if (!['in', 'out'].includes(type) || !(qty > 0)) {
        return reply.status(400).send({
          success: false,
          message: '请提供有效的调整类型(in/out)与正数数量'
        });
      }

      const material = await Material.findById(request.params.id);
      if (!material) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      const op = {
        materialId: material._id,
        quantity: qty,
        source: 'adjustment',
        ref: { type: 'manual' },
        operator: request.user.userId,
        remarks: remarks || '手动库存调整'
      };

      const result = type === 'in'
        ? await inventoryService.stockIn(op)
        : await inventoryService.stockOut(op);

      if (!result.ok) {
        return reply.status(400).send({
          success: false,
          message: result.reason === 'insufficient_stock' ? '库存不足，无法出库调整' : '库存调整失败'
        });
      }

      return {
        success: true,
        data: result.material,
        message: '库存调整成功'
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 出入库流水查询：可按物料筛选
  fastify.get('/api/materials/:id/transactions', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 20 } = request.query;
    const query = { materialId: request.params.id };

    const list = await StockTransaction.find(query)
      .populate('operator', 'name')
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

  // 全部出入库流水查询（可按类型/来源筛选）
  fastify.get('/api/stock-transactions', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 20, type = '', source = '' } = request.query;
    const query = {};
    if (type) query.type = type;
    if (source) query.source = source;

    const list = await StockTransaction.find(query)
      .populate('operator', 'name')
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
