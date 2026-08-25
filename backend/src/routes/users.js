const User = require('../models/User');

async function userRoutes(fastify, options) {
  fastify.get('/api/users', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    const { page = 1, pageSize = 10, keyword = '' } = request.query;
    
    const query = {};
    if (keyword) {
      query.$or = [
        { username: { $regex: keyword, $options: 'i' } },
        { name: { $regex: keyword, $options: 'i' } },
        { email: { $regex: keyword, $options: 'i' } }
      ];
    }

    const users = await User.find(query)
      .select('-password')
      .skip((page - 1) * pageSize)
      .limit(parseInt(pageSize))
      .sort({ createdAt: -1 });

    const total = await User.countDocuments(query);

    return {
      success: true,
      data: {
        list: users,
        total,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    };
  });

  fastify.post('/api/users', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    try {
      const user = new User(request.body);
      await user.save();
      
      const userResponse = user.toObject();
      delete userResponse.password;

      return reply.status(201).send({
        success: true,
        data: userResponse
      });
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.get('/api/users/:id', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const user = await User.findById(request.params.id).select('-password');
    if (!user) {
      return reply.status(404).send({
        success: false,
        message: '用户不存在'
      });
    }

    return {
      success: true,
      data: user
    };
  });

  fastify.put('/api/users/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    try {
      const user = await User.findById(request.params.id);
      if (!user) {
        return reply.status(404).send({
          success: false,
          message: '用户不存在'
        });
      }

      const updateData = { ...request.body };
      
      if (!updateData.password) {
        delete updateData.password;
      }

      Object.assign(user, updateData);
      await user.save();

      const userResponse = user.toObject();
      delete userResponse.password;

      return {
        success: true,
        data: userResponse
      };
    } catch (error) {
      return reply.status(400).send({
        success: false,
        message: error.message
      });
    }
  });

  fastify.delete('/api/users/:id', {
    preHandler: [fastify.authenticate, fastify.authorize(['admin'])]
  }, async (request, reply) => {
    const user = await User.findByIdAndDelete(request.params.id);
    if (!user) {
      return reply.status(404).send({
        success: false,
        message: '用户不存在'
      });
    }

    return {
      success: true,
      message: '删除成功'
    };
  });
}

module.exports = userRoutes;
