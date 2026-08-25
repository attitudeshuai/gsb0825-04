# 生产排程系统 (Production Scheduling System)

一个功能完整的生产排程管理系统，基于 Vue 3 + Node.js + MongoDB 技术栈构建。

## 功能特性

### 核心功能
- **用户登录与权限认证** - 支持 JWT 认证，三级权限（管理员/经理/操作员）
- **销售订单管理** - 订单的创建、编辑、删除、状态追踪
- **生产工单管理** - 工单的创建、分配、进度跟踪、状态管理
- **物料需求计算 (MRP)** - 基于 BOM 和生产计划自动计算物料需求
- **物料管理** - 物料档案、库存管理、库存预警
- **BOM 管理** - 产品物料清单的维护和版本管理
- **数据仪表盘** - 可视化展示各项生产数据统计

### 技术栈

**前端**
- Vue 3 + TypeScript
- Vite
- Ant Design Vue
- Pinia (状态管理)
- ECharts (图表)
- Axios

**后端**
- Node.js + Fastify
- MongoDB + Mongoose
- JWT 认证
- bcryptjs (密码加密)

**部署**
- Docker Compose 一键部署
- Nginx (前端静态文件服务)

## 快速开始

### 方式一：Docker Compose 一键启动 (推荐)

确保您的系统已安装 Docker 和 Docker Compose。

```bash
# 克隆项目后，进入项目根目录
cd production-scheduling

# 一键启动所有服务
docker-compose up --build
```

启动完成后，访问：
- 前端应用: http://localhost:8080
- 后端 API: http://localhost:3000

### 方式二：本地开发运行

**启动 MongoDB (使用 Docker)**
```bash
docker run -d \
  --name mongodb \
  -p 27017:27017 \
  -e MONGO_INITDB_ROOT_USERNAME=admin \
  -e MONGO_INITDB_ROOT_PASSWORD=admin123 \
  -e MONGO_INITDB_DATABASE=production_scheduling \
  mongo:5.0
```

**启动后端服务**
```bash
cd backend
npm install
npm run dev
```

**启动前端服务**
```bash
cd frontend
npm install
npm run dev
```

## 默认账号

系统内置演示账号，可直接登录体验：

| 用户名 | 密码 | 角色 | 权限 |
|--------|------|------|------|
| admin | 123456 | 管理员 | 所有权限 |
| manager | 123456 | 经理 | 业务管理权限 |
| operator | 123456 | 操作员 | 基础操作权限 |

## 项目结构

```
.
├── docker-compose.yml          # Docker Compose 配置
├── backend/                    # 后端服务
│   ├── Dockerfile
│   ├── package.json
│   └── src/
│       ├── index.js           # 应用入口
│       ├── models/            # 数据模型
│       │   ├── User.js
│       │   ├── SalesOrder.js
│       │   ├── ProductionOrder.js
│       │   ├── Material.js
│       │   └── Bom.js
│       ├── routes/            # API 路由
│       │   ├── auth.js
│       │   ├── users.js
│       │   ├── salesOrders.js
│       │   ├── productionOrders.js
│       │   ├── materials.js
│       │   ├── boms.js
│       │   └── mrp.js
│       └── seeders/           # 数据初始化
│           └── seed.js
└── frontend/                   # 前端应用
    ├── Dockerfile
    ├── nginx.conf
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── main.ts
        ├── App.vue
        ├── router/            # 路由配置
        ├── stores/            # Pinia 状态
        ├── services/          # API 服务
        ├── views/             # 页面组件
        │   ├── Login.vue
        │   ├── Dashboard.vue
        │   ├── SalesOrders.vue
        │   ├── ProductionOrders.vue
        │   ├── Materials.vue
        │   ├── Boms.vue
        │   ├── Mrp.vue
        │   └── Users.vue
        ├── layouts/           # 布局组件
        ├── types/             # TypeScript 类型
        ├── utils/             # 工具函数
        └── assets/            # 静态资源
```

## API 文档

### 认证接口
- `POST /api/auth/login` - 用户登录
- `GET /api/auth/profile` - 获取当前用户信息

### 用户管理
- `GET /api/users` - 获取用户列表 (管理员)
- `POST /api/users` - 创建用户 (管理员)
- `GET /api/users/:id` - 获取用户详情
- `PUT /api/users/:id` - 更新用户 (管理员)
- `DELETE /api/users/:id` - 删除用户 (管理员)

### 销售订单
- `GET /api/sales-orders` - 获取销售订单列表
- `POST /api/sales-orders` - 创建销售订单
- `GET /api/sales-orders/:id` - 获取订单详情
- `PUT /api/sales-orders/:id` - 更新订单
- `DELETE /api/sales-orders/:id` - 删除订单 (管理员/经理)
- `PATCH /api/sales-orders/:id/status` - 更新订单状态

### 生产工单
- `GET /api/production-orders` - 获取生产工单列表
- `POST /api/production-orders` - 创建生产工单
- `GET /api/production-orders/:id` - 获取工单详情
- `PUT /api/production-orders/:id` - 更新工单
- `DELETE /api/production-orders/:id` - 删除工单 (管理员/经理)
- `PATCH /api/production-orders/:id/status` - 更新工单状态
- `GET /api/production-orders/stats/summary` - 获取工单统计

### 物料管理
- `GET /api/materials` - 获取物料列表
- `GET /api/materials/all` - 获取所有启用的物料 (下拉选择用)
- `POST /api/materials` - 创建物料 (管理员/经理)
- `GET /api/materials/:id` - 获取物料详情
- `PUT /api/materials/:id` - 更新物料 (管理员/经理)
- `DELETE /api/materials/:id` - 删除物料 (管理员)
- `GET /api/materials/stats/low-stock` - 获取低库存物料

### BOM 管理
- `GET /api/boms` - 获取 BOM 列表
- `GET /api/boms/all` - 获取所有生效的 BOM
- `POST /api/boms` - 创建 BOM (管理员/经理)
- `GET /api/boms/:id` - 获取 BOM 详情
- `GET /api/boms/product/:productCode` - 根据产品编码获取 BOM
- `PUT /api/boms/:id` - 更新 BOM (管理员/经理)
- `DELETE /api/boms/:id` - 删除 BOM (管理员)

### 物料需求计算 (MRP)
- `POST /api/mrp/calculate` - 单个工单物料需求计算
- `POST /api/mrp/calculate-batch` - 批量计算待处理工单物料需求

## 数据初始化

首次启动后，可运行以下命令初始化演示数据：

```bash
# 进入后端容器
docker exec -it production-scheduling-backend sh

# 运行数据初始化脚本
npm run seed
```

初始化数据包含：
- 3 个演示用户 (admin/manager/operator)
- 10 种物料
- 2 个产品 BOM
- 3 个销售订单
- 3 个生产工单

## 开发说明

### 环境变量

**后端环境变量** (`backend/.env`)
```env
NODE_ENV=development
MONGODB_URI=mongodb://admin:admin123@localhost:27017/production_scheduling?authSource=admin
JWT_SECRET=your-secret-key
PORT=3000
```

### 代码规范

- 后端使用 JavaScript (ES6+)
- 前端使用 TypeScript + Vue 3 Composition API
- 所有 API 响应统一格式：
  ```json
  {
    "success": true,
    "data": {},
    "message": "可选错误信息"
  }
  ```

## 部署说明

### 生产环境部署

1. 修改 `docker-compose.yml` 中的环境变量，特别是 `JWT_SECRET`
2. 修改前端 `nginx.conf` 配置（如有需要）
3. 运行启动命令：
   ```bash
   docker-compose up -d --build
   ```

### 服务端口说明

| 服务 | 容器内端口 | 主机映射端口 | 说明 |
|------|-----------|-------------|------|
| MongoDB | 27017 | 27017 | 数据库 |
| Backend | 3000 | 3000 | API 服务 |
| Frontend | 80 | 8080 | Web 应用 |

## 常见问题

### 1. Docker 启动后无法访问？
- 检查容器状态：`docker ps`
- 查看日志：`docker logs production-scheduling-backend`

### 2. 数据库连接失败？
- 确保 MongoDB 容器已启动
- 检查连接字符串是否正确
- 首次启动可能需要等待 MongoDB 初始化完成

### 3. 如何重置数据？
```bash
# 删除数据库卷
docker-compose down -v

# 重新启动
docker-compose up --build
```

## 许可证

MIT License

## 联系方式

如有问题或建议，欢迎提交 Issue。
