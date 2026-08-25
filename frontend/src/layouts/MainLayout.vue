<script setup lang="ts">
import { ref, computed, h } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import type { MenuProps } from 'ant-design-vue'
import {
  DashboardOutlined,
  ShoppingCartOutlined,
  ClockCircleOutlined,
  InboxOutlined,
  TableOutlined,
  CalculatorOutlined,
  TeamOutlined,
  DownOutlined,
  UserOutlined,
  LogoutOutlined,
  FileTextOutlined
} from '@ant-design/icons-vue'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const collapsed = ref(false)

const selectedKeys = computed(() => [route.path])

const menuItems: MenuProps['items'] = [
  {
    key: '/dashboard',
    icon: h(DashboardOutlined),
    label: '仪表盘'
  },
  {
    key: '/sales-orders',
    icon: h(ShoppingCartOutlined),
    label: '销售订单'
  },
  {
    key: '/production-orders',
    icon: h(ClockCircleOutlined),
    label: '生产工单'
  },
  {
    key: '/materials',
    icon: h(InboxOutlined),
    label: '物料管理'
  },
  {
    key: '/inventory-transactions',
    icon: h(FileTextOutlined),
    label: '库存流水'
  },
  {
    key: '/boms',
    icon: h(TableOutlined),
    label: 'BOM管理'
  },
  {
    key: '/mrp',
    icon: h(CalculatorOutlined),
    label: '物料需求计算'
  },
  ...(authStore.user?.role === 'admin' ? [{
    key: '/users',
    icon: h(TeamOutlined),
    label: '用户管理'
  }] : [])
]

const handleMenuClick = ({ key }: { key: string }) => {
  router.push(key)
}

const handleLogout = () => {
  authStore.clearAuth()
  router.push('/login')
}
</script>

<template>
  <a-layout style="min-height: 100vh;">
    <a-layout-header class="layout-header">
      <div class="logo">
        <DashboardOutlined class="logo-icon" />
        <span>生产排程系统</span>
      </div>
      <div class="header-right">
        <a-dropdown>
          <div style="cursor: pointer; display: flex; align-items: center; gap: 8px;">
            <a-avatar size="small" style="background-color: #1890ff;">
              {{ authStore.user?.name?.charAt(0) }}
            </a-avatar>
            <span>{{ authStore.user?.name }}</span>
            <DownOutlined />
          </div>
          <template #overlay>
            <a-menu>
              <a-menu-item key="profile" disabled>
                <UserOutlined />
                {{ authStore.user?.role === 'admin' ? '管理员' : authStore.user?.role === 'manager' ? '经理' : '操作员' }}
              </a-menu-item>
              <a-menu-divider />
              <a-menu-item key="logout" @click="handleLogout">
                <LogoutOutlined />
                退出登录
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </a-layout-header>
    
    <a-layout>
      <a-layout-sider
        v-model:collapsed="collapsed"
        collapsible
        class="layout-sider"
        :trigger="null"
      >
        <a-menu
          v-model:selectedKeys="selectedKeys"
          mode="inline"
          theme="dark"
          :items="menuItems"
          @click="handleMenuClick"
        />
      </a-layout-sider>
      
      <a-layout-content class="layout-content">
        <router-view />
      </a-layout-content>
    </a-layout>
  </a-layout>
</template>
