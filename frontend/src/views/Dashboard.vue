<script setup lang="ts">
import { ref, onMounted, computed, h } from 'vue'
import { getSalesOrders } from '@/services/salesOrder'
import { getProductionOrders, getProductionOrderStats } from '@/services/productionOrder'
import { getMaterials, getLowStockMaterials } from '@/services/material'
import type { SalesOrder, ProductionOrder, Material } from '@/types'

const loading = ref(false)
const salesOrders = ref<SalesOrder[]>([])
const productionOrders = ref<ProductionOrder[]>([])
const lowStockMaterials = ref<Material[]>([])
const productionStats = ref<any[]>([])

const salesOrderStats = computed(() => {
  const statusMap: Record<string, number> = {
    draft: 0,
    confirmed: 0,
    in_production: 0,
    completed: 0,
    cancelled: 0
  }
  salesOrders.value.forEach(order => {
    statusMap[order.status] = (statusMap[order.status] || 0) + 1
  })
  return statusMap
})

const salesOrderChartOption = computed(() => ({
  tooltip: { trigger: 'item' },
  legend: { bottom: '0', left: 'center' },
  series: [{
    type: 'pie',
    radius: ['40%', '70%'],
    avoidLabelOverlap: false,
    itemStyle: { borderRadius: 10, borderColor: '#fff', borderWidth: 2 },
    label: { show: false },
    emphasis: { label: { show: true, fontSize: 16, fontWeight: 'bold' } },
    data: [
      { value: salesOrderStats.value.draft, name: '草稿', itemStyle: { color: '#d9d9d9' } },
      { value: salesOrderStats.value.confirmed, name: '已确认', itemStyle: { color: '#1890ff' } },
      { value: salesOrderStats.value.in_production, name: '生产中', itemStyle: { color: '#faad14' } },
      { value: salesOrderStats.value.completed, name: '已完成', itemStyle: { color: '#52c41a' } },
      { value: salesOrderStats.value.cancelled, name: '已取消', itemStyle: { color: '#ff4d4f' } }
    ]
  }]
}))

const productionOrderChartOption = computed(() => {
  const statusMap: Record<string, number> = {
    pending: 0,
    ready: 0,
    in_production: 0,
    paused: 0,
    completed: 0,
    cancelled: 0
  }
  productionOrders.value.forEach(order => {
    statusMap[order.status] = (statusMap[order.status] || 0) + 1
  })
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
    xAxis: { type: 'category', data: ['待处理', '就绪', '生产中', '暂停', '已完成', '已取消'] },
    yAxis: { type: 'value' },
    series: [{
      type: 'bar',
      data: [
        { value: statusMap.pending, itemStyle: { color: '#d9d9d9' } },
        { value: statusMap.ready, itemStyle: { color: '#1890ff' } },
        { value: statusMap.in_production, itemStyle: { color: '#faad14' } },
        { value: statusMap.paused, itemStyle: { color: '#722ed1' } },
        { value: statusMap.completed, itemStyle: { color: '#52c41a' } },
        { value: statusMap.cancelled, itemStyle: { color: '#ff4d4f' } }
      ],
      barWidth: '50%'
    }]
  }
})

const fetchData = async () => {
  loading.value = true
  try {
    const [salesRes, productionRes, lowStockRes] = await Promise.all([
      getSalesOrders({ pageSize: 100 }),
      getProductionOrders({ pageSize: 100 }),
      getLowStockMaterials()
    ])
    salesOrders.value = salesRes.data.list
    productionOrders.value = productionRes.data.list
    lowStockMaterials.value = lowStockRes.data
  } catch (error) {
    console.error('Failed to fetch dashboard data:', error)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">仪表盘</div>
      <p style="color: rgba(0,0,0,0.45);">欢迎使用生产排程系统</p>
    </div>
    
    <a-row :gutter="[16, 16]">
      <a-col :xs="24" :sm="12" :lg="6">
        <div class="stat-card">
          <div style="display: flex; justify-content: space-between; align-items: start;">
            <div>
              <div class="stat-value" style="color: #1890ff;">{{ salesOrders.length }}</div>
              <div class="stat-label">销售订单总数</div>
            </div>
            <a-badge :count="salesOrderStats.confirmed + salesOrderStats.in_production" />
          </div>
        </div>
      </a-col>
      <a-col :xs="24" :sm="12" :lg="6">
        <div class="stat-card">
          <div style="display: flex; justify-content: space-between; align-items: start;">
            <div>
              <div class="stat-value" style="color: #faad14;">{{ productionOrders.length }}</div>
              <div class="stat-label">生产工单总数</div>
            </div>
            <a-badge :count="productionOrders.filter(o => o.status === 'in_production').length" />
          </div>
        </div>
      </a-col>
      <a-col :xs="24" :sm="12" :lg="6">
        <div class="stat-card">
          <div style="display: flex; justify-content: space-between; align-items: start;">
            <div>
              <div class="stat-value" style="color: #52c41a;">
                {{ productionOrders.filter(o => o.status === 'completed').length }}
              </div>
              <div class="stat-label">已完成工单</div>
            </div>
          </div>
        </div>
      </a-col>
      <a-col :xs="24" :sm="12" :lg="6">
        <div class="stat-card">
          <div style="display: flex; justify-content: space-between; align-items: start;">
            <div>
              <div class="stat-value" style="color: #ff4d4f;">{{ lowStockMaterials.length }}</div>
              <div class="stat-label">库存不足物料</div>
            </div>
            <WarningOutlined style="font-size: 24px; color: #ff4d4f;" />
          </div>
        </div>
      </a-col>
    </a-row>
    
    <a-row :gutter="[16, 16]" style="margin-top: 16px;">
      <a-col :xs="24" :lg="12">
        <div class="card" style="padding: 20px;">
          <div style="margin-bottom: 16px; font-weight: 600;">销售订单状态分布</div>
          <div class="chart-container">
            <v-chart :option="salesOrderChartOption" autoresize />
          </div>
        </div>
      </a-col>
      <a-col :xs="24" :lg="12">
        <div class="card" style="padding: 20px;">
          <div style="margin-bottom: 16px; font-weight: 600;">生产工单状态分布</div>
          <div class="chart-container">
            <v-chart :option="productionOrderChartOption" autoresize />
          </div>
        </div>
      </a-col>
    </a-row>
    
    <a-row :gutter="[16, 16]" style="margin-top: 16px;">
      <a-col :xs="24" :lg="12">
        <div class="card" style="padding: 20px;">
          <div style="margin-bottom: 16px; font-weight: 600; display: flex; justify-content: space-between; align-items: center;">
            <span>最近销售订单</span>
            <a type="link" @click="$router.push('/sales-orders')">查看全部</a>
          </div>
          <a-table
            :columns="[
              { title: '订单号', dataIndex: 'orderNo', key: 'orderNo' },
              { title: '客户', dataIndex: 'customerName', key: 'customerName' },
              { title: '金额', dataIndex: 'totalAmount', key: 'totalAmount', customRender: ({ value }: any) => `¥${value?.toLocaleString()}` },
              { title: '状态', dataIndex: 'status', key: 'status', customRender: ({ value }: any) => h('a-tag', { color: value === 'completed' ? 'success' : value === 'cancelled' ? 'error' : value === 'in_production' ? 'warning' : 'processing' }, { default: () => ({ draft: '草稿', confirmed: '已确认', in_production: '生产中', completed: '已完成', cancelled: '已取消' }[value]) }) }
            ]"
            :data-source="salesOrders.slice(0, 5)"
            :pagination="false"
            size="small"
          />
        </div>
      </a-col>
      <a-col :xs="24" :lg="12">
        <div class="card" style="padding: 20px;">
          <div style="margin-bottom: 16px; font-weight: 600; display: flex; justify-content: space-between; align-items: center;">
            <span>库存预警</span>
            <a type="link" @click="$router.push('/materials')">查看全部</a>
          </div>
          <a-table
            :columns="[
              { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode' },
              { title: '物料名称', dataIndex: 'materialName', key: 'materialName' },
              { title: '当前库存', dataIndex: 'currentStock', key: 'currentStock' },
              { title: '安全库存', dataIndex: 'safetyStock', key: 'safetyStock' }
            ]"
            :data-source="lowStockMaterials.slice(0, 5)"
            :pagination="false"
            size="small"
          />
        </div>
      </a-col>
    </a-row>
  </div>
</template>
