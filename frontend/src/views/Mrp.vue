<script setup lang="ts">
import { ref, onMounted, h, computed } from 'vue'
import { message } from 'ant-design-vue'
import { calculateMrp, calculateBatchMrp } from '@/services/mrp'
import { getProductionOrders } from '@/services/productionOrder'
import type { ProductionOrder } from '@/types'

const loading = ref(false)
const calculating = ref(false)
const batchCalculating = ref(false)
const productionOrders = ref<ProductionOrder[]>([])
const mrpResult = ref<any>(null)
const batchMrpResult = ref<any>(null)
const selectedOrderId = ref('')
const activeTab = ref('single')

const fetchProductionOrders = async () => {
  loading.value = true
  try {
    const response = await getProductionOrders({ status: 'pending', pageSize: 100 })
    productionOrders.value = response.data.list
  } catch (error) {
    console.error('Failed to fetch production orders:', error)
  } finally {
    loading.value = false
  }
}

const handleCalculate = async () => {
  if (!selectedOrderId.value) {
    message.warning('请选择生产工单')
    return
  }
  
  calculating.value = true
  try {
    const response = await calculateMrp(selectedOrderId.value)
    mrpResult.value = response.data
    message.success(response.message || '计算完成')
    fetchProductionOrders()
  } catch (error) {
    console.error('Failed to calculate MRP:', error)
  } finally {
    calculating.value = false
  }
}

const handleBatchCalculate = async () => {
  batchCalculating.value = true
  try {
    const response = await calculateBatchMrp('pending')
    batchMrpResult.value = response.data
    message.success(response.message || '批量计算完成')
    fetchProductionOrders()
  } catch (error) {
    console.error('Failed to calculate batch MRP:', error)
  } finally {
    batchCalculating.value = false
  }
}

const shortageCount = computed(() => {
  return mrpResult.value?.materialRequirements?.filter((m: any) => m.status === 'insufficient').length || 0
})

const batchShortageCount = computed(() => {
  return batchMrpResult.value?.allMaterialRequirements?.filter((m: any) => m.status === 'insufficient').length || 0
})

onMounted(() => {
  fetchProductionOrders()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">物料需求计算 (MRP)</div>
      <p style="color: rgba(0,0,0,0.45);">根据生产工单和BOM计算物料需求</p>
    </div>
    
    <a-tabs v-model:activeKey="activeTab">
      <a-tab-pane key="single" tab="单个工单计算">
        <div class="card" style="padding: 20px; margin-bottom: 16px;">
          <a-space direction="vertical" style="width: 100%;">
            <a-row :gutter="16">
              <a-col :span="12">
                <a-form-item label="选择生产工单" style="margin-bottom: 0;">
                  <a-select
                    v-model:value="selectedOrderId"
                    placeholder="请选择待处理的生产工单"
                    style="width: 100%;"
                    show-search
                    :loading="loading"
                  >
                    <a-select-option
                      v-for="order in productionOrders"
                      :key="order._id"
                      :value="order._id"
                    >
                      {{ order.orderNo }} - {{ order.productName }} ({{ order.quantity }}{{ order.unit }})
                    </a-select-option>
                  </a-select>
                </a-form-item>
              </a-col>
              <a-col :span="6">
                <a-button
                  type="primary"
                  :loading="calculating"
                  @click="handleCalculate"
                  style="margin-top: 4px;"
                >
                  <CalculatorOutlined />
                  开始计算
                </a-button>
              </a-col>
            </a-row>
          </a-space>
        </div>
        
        <div v-if="mrpResult" class="card" style="padding: 20px;">
          <a-alert
            v-if="mrpResult.persisted"
            :type="mrpResult.ready ? 'success' : 'warning'"
            show-icon
            style="margin-bottom: 16px;"
            :message="mrpResult.ready
              ? '物料需求已写回工单，工单已置为「就绪（可投产）」，可到【生产工单】页面执行领料投产'
              : '物料需求已写回工单，但存在缺料，工单保持「待处理」，请先通过物料入库补足库存后再领料投产'"
          />
          <a-descriptions title="计算结果概览" :column="4" bordered size="small">
            <a-descriptions-item label="工单号">
              {{ mrpResult.productionOrder?.orderNo }}
            </a-descriptions-item>
            <a-descriptions-item label="产品">
              {{ mrpResult.productionOrder?.productName }}
            </a-descriptions-item>
            <a-descriptions-item label="生产数量">
              {{ mrpResult.productionOrder?.quantity }}
            </a-descriptions-item>
            <a-descriptions-item label="BOM版本">
              {{ mrpResult.bom?.version }}
            </a-descriptions-item>
            <a-descriptions-item label="物料总数">
              {{ mrpResult.summary?.totalItems }}
            </a-descriptions-item>
            <a-descriptions-item label="充足物料">
              <a-tag color="success">{{ mrpResult.summary?.sufficientItems }}</a-tag>
            </a-descriptions-item>
            <a-descriptions-item label="不足物料">
              <a-tag color="error">{{ mrpResult.summary?.insufficientItems }}</a-tag>
            </a-descriptions-item>
            <a-descriptions-item label="总缺口数量">
              <span style="color: #ff4d4f; font-weight: 500;">
                {{ mrpResult.summary?.totalShortageValue }}
              </span>
            </a-descriptions-item>
          </a-descriptions>
          
          <a-divider orientation="left">物料需求明细</a-divider>
          
          <a-table
            :columns="[
              { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
              { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
              { title: 'BOM用量', dataIndex: 'bomQuantity', key: 'bomQuantity', width: 100 },
              { title: '需求数量', dataIndex: 'requiredQuantity', key: 'requiredQuantity', width: 100 },
              { title: '当前库存', dataIndex: 'currentStock', key: 'currentStock', width: 100 },
              { title: '安全库存', dataIndex: 'safetyStock', key: 'safetyStock', width: 100 },
              { 
                title: '缺口数量', 
                dataIndex: 'shortage', 
                key: 'shortage', 
                width: 100,
                customRender: ({ value }: { value: number }) => h('span', { style: { color: value > 0 ? '#ff4d4f' : '#52c41a', fontWeight: 500 } }, value)
              },
              { 
                title: '状态', 
                dataIndex: 'status', 
                key: 'status', 
                width: 100,
                customRender: ({ value }: { value: string }) => 
                  h('a-tag', { color: value === 'sufficient' ? 'success' : 'error' }, 
                    { default: () => value === 'sufficient' ? '充足' : '不足' })
              },
              { title: '供应商', dataIndex: 'supplier', key: 'supplier' }
            ]"
            :data-source="mrpResult.materialRequirements"
            :pagination="false"
            :row-class-name="(record: any) => record.status === 'insufficient' ? 'table-row-warning' : ''"
            size="small"
          />
        </div>
        
        <div v-else class="card" style="padding: 40px; text-align: center;">
          <EmptyOutlined style="font-size: 48px; color: #d9d9d9; margin-bottom: 16px;" />
          <p style="color: rgba(0,0,0,0.45);">选择生产工单后点击"开始计算"查看物料需求</p>
        </div>
      </a-tab-pane>
      
      <a-tab-pane key="batch" tab="批量计算">
        <div class="card" style="padding: 20px; margin-bottom: 16px;">
          <a-space>
            <a-button type="primary" :loading="batchCalculating" @click="handleBatchCalculate">
              <CalculatorOutlined />
              批量计算所有待处理工单
            </a-button>
            <a type="link" @click="fetchProductionOrders">刷新工单列表</a>
          </a-space>
        </div>
        
        <div v-if="batchMrpResult" class="card" style="padding: 20px;">
          <a-alert
            v-if="batchMrpResult.orderResults"
            :type="batchMrpResult.summary.readyOrders > 0 ? 'success' : 'warning'"
            show-icon
            style="margin-bottom: 16px;"
            :message="`物料需求已批量写回工单：${batchMrpResult.summary.readyOrders} 张工单已置为可投产，${batchMrpResult.summary.shortageOrders} 张工单缺料待补库${batchMrpResult.summary.noBomOrders ? `，${batchMrpResult.summary.noBomOrders} 张工单未配置BOM` : ''}`"
          />
          <a-descriptions title="批量计算结果" :column="4" bordered size="small">
            <a-descriptions-item label="工单总数">
              {{ batchMrpResult.summary?.totalOrders }}
            </a-descriptions-item>
            <a-descriptions-item label="物料总数">
              {{ batchMrpResult.summary?.totalMaterials }}
            </a-descriptions-item>
            <a-descriptions-item label="充足物料">
              <a-tag color="success">{{ batchMrpResult.summary?.sufficientMaterials }}</a-tag>
            </a-descriptions-item>
            <a-descriptions-item label="不足物料">
              <a-tag color="error">{{ batchMrpResult.summary?.insufficientMaterials }}</a-tag>
            </a-descriptions-item>
          </a-descriptions>
          
          <a-divider orientation="left">汇总物料需求</a-divider>
          
          <a-table
            :columns="[
              { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
              { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
              { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 },
              { title: '总需求量', dataIndex: 'totalRequired', key: 'totalRequired', width: 100 },
              { title: '当前库存', dataIndex: 'currentStock', key: 'currentStock', width: 100 },
              { 
                title: '缺口数量', 
                dataIndex: 'shortage', 
                key: 'shortage', 
                width: 100,
                customRender: ({ value }: { value: number }) => h('span', { style: { color: value > 0 ? '#ff4d4f' : '#52c41a', fontWeight: 500 } }, value)
              },
              { 
                title: '状态', 
                dataIndex: 'status', 
                key: 'status', 
                width: 100,
                customRender: ({ value }: { value: string }) => 
                  h('a-tag', { color: value === 'sufficient' ? 'success' : 'error' }, 
                    { default: () => value === 'sufficient' ? '充足' : '不足' })
              },
              { 
                title: '关联工单', 
                dataIndex: 'productionOrders', 
                key: 'productionOrders',
                customRender: ({ value }: { value: any[] }) => value?.length || 0
              }
            ]"
            :data-source="batchMrpResult.allMaterialRequirements"
            :pagination="false"
            :row-class-name="(record: any) => record.status === 'insufficient' ? 'table-row-warning' : ''"
            size="small"
          />
        </div>
        
        <div v-else class="card" style="padding: 40px; text-align: center;">
          <EmptyOutlined style="font-size: 48px; color: #d9d9d9; margin-bottom: 16px;" />
          <p style="color: rgba(0,0,0,0.45);">点击"批量计算所有待处理工单"进行计算</p>
        </div>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<style scoped>
.table-row-warning {
  background-color: #fff2f0 !important;
}
</style>
