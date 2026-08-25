require('dotenv').config();
const fastify = require('fastify')({ logger: true });
const mongoose = require('mongoose');
const cors = require('@fastify/cors');
const jwt = require('@fastify/jwt');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const salesOrderRoutes = require('./routes/salesOrders');
const productionOrderRoutes = require('./routes/productionOrders');
const materialRoutes = require('./routes/materials');
const bomRoutes = require('./routes/boms');
const mrpRoutes = require('./routes/mrp');
const inventoryTransactionRoutes = require('./routes/inventoryTransactions');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/production_scheduling';
const JWT_SECRET = process.env.JWT_SECRET || 'production-scheduling-secret-key';
const PORT = process.env.PORT || 3000;

fastify.register(cors, {
  origin: true,
  credentials: true
});

fastify.register(jwt, {
  secret: JWT_SECRET
});

fastify.decorate('authenticate', async (request, reply) => {
  try {
    await request.jwtVerify();
  } catch (err) {
    return reply.code(401).send({
      success: false,
      message: '未授权访问，请先登录'
    });
  }
});

fastify.decorate('authorize', (roles) => {
  return async (request, reply) => {
    if (!request.user || !roles.includes(request.user.role)) {
      return reply.code(403).send({
        success: false,
        message: '权限不足，无法执行此操作'
      });
    }
  };
});

fastify.get('/api/health', async (request, reply) => {
  return {
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
    }
  };
});

fastify.register(authRoutes);
fastify.register(userRoutes);
fastify.register(salesOrderRoutes);
fastify.register(productionOrderRoutes);
fastify.register(materialRoutes);
fastify.register(bomRoutes);
fastify.register(mrpRoutes);
fastify.register(inventoryTransactionRoutes);

async function connectWithRetry() {
  let attempts = 0;
  const maxAttempts = 10;
  
  while (attempts < maxAttempts) {
    try {
      await mongoose.connect(MONGODB_URI);
      fastify.log.info('Connected to MongoDB successfully');
      return;
    } catch (err) {
      attempts++;
      fastify.log.error(`MongoDB connection attempt ${attempts} failed: ${err.message}`);
      if (attempts === maxAttempts) {
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
}

const start = async () => {
  try {
    await connectWithRetry();
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    fastify.log.info(`Server running on port ${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
