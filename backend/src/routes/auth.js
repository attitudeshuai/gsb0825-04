const User = require('../models/User');

async function authRoutes(fastify, options) {
  fastify.post('/api/auth/login', async (request, reply) => {
    const { username, password } = request.body;

    if (!username || !password) {
      return reply.status(400).send({
        success: false,
        message: '用户名和密码不能为空'
      });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return reply.status(401).send({
        success: false,
        message: '用户名或密码错误'
      });
    }

    if (user.status !== 'active') {
      return reply.status(403).send({
        success: false,
        message: '账户已被禁用'
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return reply.status(401).send({
        success: false,
        message: '用户名或密码错误'
      });
    }

    const token = fastify.jwt.sign({
      userId: user._id,
      username: user.username,
      role: user.role
    }, { expiresIn: '24h' });

    return {
      success: true,
      data: {
        token,
        user: {
          id: user._id,
          username: user.username,
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department
        }
      }
    };
  });

  fastify.get('/api/auth/profile', {
    preHandler: [fastify.authenticate]
  }, async (request, reply) => {
    const user = await User.findById(request.user.userId).select('-password');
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
}

module.exports = authRoutes;
