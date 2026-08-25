const Material = require('../models/Material');
const { applyStockMovements, recordTransaction, InventoryError, BIZ_TYPES, round4 } = require('../services/inventoryService');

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
      const initialStock = round4(request.body.currentStock || 0);
      if (initialStock < 0) {
        return reply.status(400).send({
          success: false,
          message: '初始库存不能为负数'
        });
      }

      const material = new Material(request.body);
      await material.save();

      if (initialStock > 0) {
        await recordTransaction({
          type: 'inbound',
          bizType: BIZ_TYPES.INITIAL,
          materialId: material._id,
          materialCode: material.materialCode,
          materialName: material.materialName,
          unit: material.unit,
          quantity: initialStock,
          balanceAfter: round4(material.currentStock),
          refType: 'Material',
          refId: material._id,
          refNo: material.materialCode,
          operator: request.user.userId,
          remarks: '物料期初库存'
        });
      }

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

      const updateData = { ...request.body };

      if (updateData.currentStock !== undefined) {
        const targetStock = round4(updateData.currentStock);
        if (targetStock < 0) {
          return reply.status(400).send({
            success: false,
            message: '库存不能调整为负数'
          });
        }
        const delta = round4(targetStock - existing.currentStock);
        delete updateData.currentStock;

        if (delta !== 0) {
          try {
            await applyStockMovements([{
              materialId: existing._id,
              quantity: delta,
              bizType: BIZ_TYPES.ADJUST,
              refType: 'Material',
              refId: existing._id,
              refNo: existing.materialCode,
              remarks: request.body.stockRemarks || `手动库存调整：${existing.currentStock} -> ${targetStock}`
            }], request.user.userId);
          } catch (error) {
            if (error instanceof InventoryError) {
              return reply.status(400).send({
                success: false,
                message: `库存调整失败：${error.shortages.map(s => `${s.materialName} 库存不足（当前 ${s.currentStock}${s.unit || ''}）`).join('；')}`
              });
            }
            throw error;
          }
        }
      }

      const material = await Material.findByIdAndUpdate(
        request.params.id,
        updateData,
        { new: true, runValidators: true }
      );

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

  // 入库：采购入库 / 其他入库，库存增加并写入入库流水
  fastify.post('/api/materials/:id/stock-in', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const material = await Material.findById(request.params.id);
      if (!material) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      const quantity = round4(request.body?.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return reply.status(400).send({
          success: false,
          message: '入库数量必须大于0'
        });
      }

      const transactions = await applyStockMovements([{
        materialId: material._id,
        quantity,
        bizType: request.body?.bizType || BIZ_TYPES.PURCHASE_IN,
        refType: 'Material',
        refId: material._id,
        refNo: material.materialCode,
        remarks: request.body?.remarks
      }], request.user.userId);

      const updated = await Material.findById(material._id);

      return reply.status(201).send({
        success: true,
        data: { material: updated, transactions },
        message: '入库成功'
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  // 出库：其他出库，校验库存（不足拒绝），库存扣减并写出库流水
  fastify.post('/api/materials/:id/stock-out', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin', 'manager'])]
  }, async (request, reply) => {
    try {
      const material = await Material.findById(request.params.id);
      if (!material) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      const quantity = round4(request.body?.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return reply.status(400).send({
          success: false,
          message: '出库数量必须大于0'
        });
      }

      let transactions;
      try {
        transactions = await applyStockMovements([{
          materialId: material._id,
          quantity: -quantity,
          bizType: request.body?.bizType || BIZ_TYPES.OTHER_OUT,
          refType: 'Material',
          refId: material._id,
          refNo: material.materialCode,
          remarks: request.body?.remarks
        }], request.user.userId);
      } catch (error) {
        if (error instanceof InventoryError) {
          const s = error.shortages[0];
          return reply.status(400).send({
            success: false,
            message: `出库失败：${s.materialName} 库存不足（当前 ${s.currentStock}${s.unit || ''}，需出库 ${quantity}${s.unit || ''}）`
          });
        }
        throw error;
      }

      const updated = await Material.findById(material._id);

      return reply.status(201).send({
        success: true,
        data: { material: updated, transactions },
        message: '出库成功'
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });
}

module.exports = materialRoutes;
