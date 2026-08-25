import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'Login',
      component: () => import('@/views/Login.vue'),
      meta: { requiresAuth: false }
    },
    {
      path: '/',
      component: () => import('@/layouts/MainLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          redirect: '/dashboard'
        },
        {
          path: 'dashboard',
          name: 'Dashboard',
          component: () => import('@/views/Dashboard.vue'),
          meta: { title: '仪表盘' }
        },
        {
          path: 'sales-orders',
          name: 'SalesOrders',
          component: () => import('@/views/SalesOrders.vue'),
          meta: { title: '销售订单' }
        },
        {
          path: 'production-orders',
          name: 'ProductionOrders',
          component: () => import('@/views/ProductionOrders.vue'),
          meta: { title: '生产工单' }
        },
        {
          path: 'materials',
          name: 'Materials',
          component: () => import('@/views/Materials.vue'),
          meta: { title: '物料管理' }
        },
        {
          path: 'inventory-transactions',
          name: 'InventoryTransactions',
          component: () => import('@/views/InventoryTransactions.vue'),
          meta: { title: '库存流水' }
        },
        {
          path: 'boms',
          name: 'Boms',
          component: () => import('@/views/Boms.vue'),
          meta: { title: 'BOM管理' }
        },
        {
          path: 'mrp',
          name: 'Mrp',
          component: () => import('@/views/Mrp.vue'),
          meta: { title: '物料需求计算' }
        },
        {
          path: 'users',
          name: 'Users',
          component: () => import('@/views/Users.vue'),
          meta: { title: '用户管理', roles: ['admin'] }
        }
      ]
    }
  ]
})

router.beforeEach((to, from, next) => {
  const authStore = useAuthStore()
  const isAuthenticated = authStore.isAuthenticated()

  if (to.meta.requiresAuth && !isAuthenticated) {
    next('/login')
  } else if (to.path === '/login' && isAuthenticated) {
    next('/dashboard')
  } else if (to.meta.roles && !authStore.hasRole(to.meta.roles as string[])) {
    next('/dashboard')
  } else {
    next()
  }
})

export default router
