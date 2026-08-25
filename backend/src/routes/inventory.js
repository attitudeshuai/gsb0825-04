const Material = require('../models/Material');
const InventoryTransaction = require('../models/InventoryTransaction');

async function inventoryRoutes(fastify, options) {
  fastify.get('/api/inventory/transactions', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, materialId = '', type = '', sourceType = '', keyword = '' } = request.query;

    const query = {};
    if (materialId) query.materialId = materialId;
    if (type) query.type = type;
    if (sourceType) query.sourceType = sourceType;
    if (keyword) {
      query.$or = [
        { materialCode: { $regex: keyword, $options: 'i' } },
        { materialName: { $regex: keyword, $options: 'i' } },
        { productionOrderNo: { $regex: keyword, $options: 'i' } }
      ];
    }

    const transactions = await InventoryTransaction.find(query)
      .populate('operator', 'name')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await InventoryTransaction.countDocuments(query);

    return {
      success: true,
      data: {
        list: transactions,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.post('/api/inventory/adjust', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    try {
      const { materialId, type, quantity, remarks = '' } = request.body;

      if (!materialId || !['in', 'out'].includes(type) || !quantity || quantity <= 0) {
        return reply.status(400).send({
          success: false,
          message: '参数错误：物料、出入库类型必填，数量必须大于0'
        });
      }

      const material = await Material.findById(materialId);
      if (!material) {
        return reply.status(404).send({
          success: false,
          message: '物料不存在'
        });
      }

      // 出库用条件原子更新，保证库存不会被扣成负数
      const update = type === 'out' ? { $inc: { currentStock: -quantity } } : { $inc: { currentStock: quantity } };
      const filter = type === 'out'
        ? { _id: materialId, currentStock: { $gte: quantity } }
        : { _id: materialId };

      const updated = await Material.findOneAndUpdate(filter, update, { new: true });
      if (!updated) {
        return reply.status(400).send({
          success: false,
          message: `库存不足：${material.materialName} 当前库存 ${material.currentStock}${material.unit}，无法出库 ${quantity}${material.unit}`
        });
      }

      const transaction = new InventoryTransaction({
        materialId: updated._id,
        materialCode: updated.materialCode,
        materialName: updated.materialName,
        type,
        quantity,
        balanceAfter: updated.currentStock,
        sourceType: 'manual',
        operator: request.user.userId,
        remarks
      });
      await transaction.save();

      return reply.status(201).send({
        success: true,
        data: { material: updated, transaction }
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });
}

module.exports = inventoryRoutes;
