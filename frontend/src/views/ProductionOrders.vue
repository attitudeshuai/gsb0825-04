<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal, InputNumber as AInputNumber } from 'ant-design-vue'
import { DownOutlined } from '@ant-design/icons-vue'
import dayjs from 'dayjs'
import {
  getProductionOrders,
  getProductionOrder,
  createProductionOrder,
  updateProductionOrder,
  deleteProductionOrder,
  pickMaterials,
  completeProductionOrder
} from '@/services/productionOrder'
import type { ProductionOrder, MaterialRequirement } from '@/types'

const loading = ref(false)
const modalVisible = ref(false)
const detailVisible = ref(false)
const pickVisible = ref(false)
const completeVisible = ref(false)
const modalLoading = ref(false)
const pickLoading = ref(false)
const completeLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

const queryParams = ref({
  keyword: '',
  status: '',
  priority: '',
  page: 1,
  pageSize: 10
})

const total = ref(0)
const dataSource = ref<ProductionOrder[]>([])
const currentOrder = ref<ProductionOrder | null>(null)

const pickQuantities = ref<Record<string, number>>({})
const completeQty = ref(0)

const formRef = ref()
const formData = ref({
  salesOrderNo: '',
  productCode: '',
  productName: '',
  quantity: 1,
  unit: '台',
  priority: 'medium',
  plannedStartDate: '',
  plannedEndDate: '',
  workshop: '',
  productionLine: '',
  remarks: ''
})

const statusOptions = [
  { label: '待处理', value: 'pending' },
  { label: '就绪', value: 'ready' },
  { label: '生产中', value: 'in_production' },
  { label: '暂停', value: 'paused' },
  { label: '已完成', value: 'completed' },
  { label: '已取消', value: 'cancelled' }
]

const priorityOptions = [
  { label: '低', value: 'low' },
  { label: '中', value: 'medium' },
  { label: '高', value: 'high' },
  { label: '紧急', value: 'urgent' }
]

const statusColors: Record<string, string> = {
  pending: 'default',
  ready: 'processing',
  in_production: 'warning',
  paused: 'purple',
  completed: 'success',
  cancelled: 'error'
}

const statusLabels: Record<string, string> = {
  pending: '待处理',
  ready: '就绪',
  in_production: '生产中',
  paused: '暂停',
  completed: '已完成',
  cancelled: '已取消'
}

const priorityColors: Record<string, string> = {
  low: 'default',
  medium: 'blue',
  high: 'orange',
  urgent: 'red'
}

const priorityLabels: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
  urgent: '紧急'
}

function getMaterialStock(mr: MaterialRequirement): number {
  const mat = mr.materialId as any
  return mat?.currentStock ?? 0
}

function getMaterialIdStr(mr: MaterialRequirement): string {
  const mat = mr.materialId as any
  return mat?._id ? mat._id.toString() : mr.materialId.toString()
}

function materialRowKey(mr: MaterialRequirement): string {
  return mr.materialCode || getMaterialIdStr(mr)
}

function canPick(status: string): boolean {
  return ['ready', 'in_production', 'paused'].includes(status)
}

function canComplete(status: string): boolean {
  return ['ready', 'in_production', 'paused'].includes(status)
}

const columns = [
  { title: '工单号', dataIndex: 'orderNo', key: 'orderNo', width: 150 },
  { title: '关联销售单', dataIndex: 'salesOrderNo', key: 'salesOrderNo', width: 130 },
  { title: '产品编码', dataIndex: 'productCode', key: 'productCode', width: 120 },
  { title: '产品名称', dataIndex: 'productName', key: 'productName', width: 150 },
  { title: '生产数量', dataIndex: 'quantity', key: 'quantity', width: 90 },
  {
    title: '完成数量',
    dataIndex: 'completedQuantity',
    key: 'completedQuantity',
    width: 90,
    customRender: ({ value, record }: { value: number; record: ProductionOrder }) =>
      h('span', { style: { color: value >= record.quantity ? '#52c41a' : '#fa8c16', fontWeight: 500 } }, `${value || 0}`)
  },
  {
    title: '优先级',
    dataIndex: 'priority',
    key: 'priority',
    width: 80,
    customRender: ({ value }: { value: string }) => h('a-tag', { color: priorityColors[value] }, { default: () => priorityLabels[value] })
  },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 90,
    customRender: ({ value }: { value: string }) => h('a-tag', { color: statusColors[value] }, { default: () => statusLabels[value] })
  },
  { title: '车间', dataIndex: 'workshop', key: 'workshop', width: 100 },
  {
    title: '操作',
    key: 'action',
    width: 280,
    fixed: 'right' as const,
    customRender: ({ record }: { record: ProductionOrder }) => h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, [
      h('a', { onClick: () => viewDetail(record._id), style: { cursor: 'pointer' } }, '详情'),
      h('a-divider', { type: 'vertical' }),
      canPick(record.status)
        ? h('a', { onClick: () => openPick(record), style: { cursor: 'pointer', color: '#1890ff' } }, '领料')
        : null,
      canPick(record.status) && canComplete(record.status) ? h('a-divider', { type: 'vertical' }) : null,
      canComplete(record.status)
        ? h('a', { onClick: () => openComplete(record), style: { cursor: 'pointer', color: '#52c41a' } }, '完工')
        : null,
      (canPick(record.status) || canComplete(record.status)) ? h('a-divider', { type: 'vertical' }) : null,
      h('a-dropdown', { trigger: ['click'] }, {
        default: () => h('a', { style: { cursor: 'pointer' } }, [
          '更多',
          h(DownOutlined)
        ]),
        overlay: () => h('a-menu', {}, {
          default: () => [
            h('a-menu-item', { key: 'edit', onClick: () => handleEdit(record) }, '编辑'),
            h('a-menu-item', {
              key: 'delete',
              danger: true,
              onClick: () => handleDelete(record._id)
            }, '删除')
          ]
        })
      })
    ].filter(Boolean))
  }
]

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getProductionOrders(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch production orders:', error)
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  isEdit.value = false
  currentId.value = ''
  formData.value = {
    salesOrderNo: '',
    productCode: '',
    productName: '',
    quantity: 1,
    unit: '台',
    priority: 'medium',
    plannedStartDate: '',
    plannedEndDate: '',
    workshop: '',
    productionLine: '',
    remarks: ''
  }
  modalVisible.value = true
}

const handleEdit = (record: ProductionOrder) => {
  isEdit.value = true
  currentId.value = record._id
  formData.value = {
    salesOrderNo: record.salesOrderNo || '',
    productCode: record.productCode,
    productName: record.productName,
    quantity: record.quantity,
    unit: record.unit,
    priority: record.priority,
    plannedStartDate: record.plannedStartDate ? dayjs(record.plannedStartDate).format('YYYY-MM-DD') : '',
    plannedEndDate: record.plannedEndDate ? dayjs(record.plannedEndDate).format('YYYY-MM-DD') : '',
    workshop: record.workshop || '',
    productionLine: record.productionLine || '',
    remarks: record.remarks || ''
  }
  modalVisible.value = true
}

const viewDetail = async (id: string) => {
  try {
    const response = await getProductionOrder(id)
    currentOrder.value = response.data
    detailVisible.value = true
  } catch (error) {
    console.error('Failed to fetch order detail:', error)
  }
}

const handleDelete = (id: string) => {
  Modal.confirm({
    title: '确认删除',
    content: '确定要删除这条生产工单吗？',
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteProductionOrder(id)
        message.success('删除成功')
        fetchData()
      } catch (error) {
        console.error('Failed to delete production order:', error)
      }
    }
  })
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
    modalLoading.value = true

    if (isEdit.value) {
      await updateProductionOrder(currentId.value, formData.value)
      message.success('更新成功')
    } else {
      await createProductionOrder(formData.value)
      message.success('创建成功')
    }

    modalVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to save production order:', error)
  } finally {
    modalLoading.value = false
  }
}

const openPick = async (record: ProductionOrder) => {
  try {
    const response = await getProductionOrder(record._id)
    currentOrder.value = response.data
    pickQuantities.value = {}
    if (response.data.materialRequirements) {
      for (const mr of response.data.materialRequirements) {
        const remaining = mr.requiredQuantity - (mr.allocatedQuantity || 0)
        pickQuantities.value[getMaterialIdStr(mr)] = remaining > 0 ? remaining : 0
      }
    }
    pickVisible.value = true
  } catch (error) {
    console.error('Failed to load order for picking:', error)
  }
}

const handlePick = async () => {
  if (!currentOrder.value) return

  const items = Object.entries(pickQuantities.value)
    .filter(([_, qty]) => qty > 0)
    .map(([materialId, quantity]) => ({ materialId, quantity }))

  if (items.length === 0) {
    message.warning('请至少选择一项物料进行领用')
    return
  }

  pickLoading.value = true
  try {
    const response = await pickMaterials(currentOrder.value._id, items)
    message.success(response.message || '领料成功')
    pickVisible.value = false
    fetchData()
    if (currentOrder.value) {
      viewDetail(currentOrder.value._id)
    }
  } catch (error: any) {
    const errMsg = error?.response?.data?.message || '领料失败'
    message.error(errMsg)
  } finally {
    pickLoading.value = false
  }
}

const handlePickAll = () => {
  if (!currentOrder.value?.materialRequirements) return
  for (const mr of currentOrder.value.materialRequirements) {
    const remaining = mr.requiredQuantity - (mr.allocatedQuantity || 0)
    pickQuantities.value[getMaterialIdStr(mr)] = remaining > 0 ? remaining : 0
  }
}

const openComplete = (record: ProductionOrder) => {
  currentOrder.value = record
  const remaining = record.quantity - (record.completedQuantity || 0)
  completeQty.value = remaining > 0 ? remaining : 0
  completeVisible.value = true
}

const handleComplete = async () => {
  if (!currentOrder.value) return
  if (completeQty.value <= 0) {
    message.warning('完工数量必须大于0')
    return
  }

  completeLoading.value = true
  try {
    const response = await completeProductionOrder(currentOrder.value._id, completeQty.value)
    message.success(response.message || '完工成功')
    completeVisible.value = false
    fetchData()
    if (response.data?.salesOrder) {
      message.info(`关联销售订单 ${response.data.salesOrder.orderNo} 状态已更新为「${statusLabels[response.data.salesOrder.status] || response.data.salesOrder.status}」`)
    }
  } catch (error: any) {
    const errMsg = error?.response?.data?.message || '完工失败'
    message.error(errMsg)
  } finally {
    completeLoading.value = false
  }
}

const handleTableChange = (pagination: any) => {
  queryParams.value.page = pagination.current
  queryParams.value.pageSize = pagination.pageSize
  fetchData()
}

const handleSearch = () => {
  queryParams.value.page = 1
  fetchData()
}

const handleReset = () => {
  queryParams.value = {
    keyword: '',
    status: '',
    priority: '',
    page: 1,
    pageSize: 10
  }
  fetchData()
}

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">生产工单管理</div>
    </div>

    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="搜索工单号/产品/销售单"
            style="width: 220px;"
            allow-clear
            @search="handleSearch"
          />
          <a-select
            v-model:value="queryParams.status"
            placeholder="工单状态"
            style="width: 130px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option v-for="opt in statusOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </a-select-option>
          </a-select>
          <a-select
            v-model:value="queryParams.priority"
            placeholder="优先级"
            style="width: 100px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option v-for="opt in priorityOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </a-select-option>
          </a-select>
          <a-button @click="handleReset">重置</a-button>
        </div>
        <a-button type="primary" @click="handleAdd">
          <PlusOutlined />
          新建工单
        </a-button>
      </div>

      <a-table
        :columns="columns"
        :data-source="dataSource"
        :loading="loading"
        row-key="_id"
        :pagination="{
          current: queryParams.page,
          pageSize: queryParams.pageSize,
          total,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => `共 ${total} 条`
        }"
        :scroll="{ x: 1400 }"
        @change="handleTableChange"
      />
    </div>

    <a-modal
      v-model:open="modalVisible"
      :title="isEdit ? '编辑生产工单' : '新建生产工单'"
      :width="700"
      :confirm-loading="modalLoading"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
      class="form-modal"
    >
      <a-form ref="formRef" :model="formData" layout="vertical">
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="关联销售单号">
              <a-input v-model:value="formData.salesOrderNo" placeholder="请输入销售单号" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="优先级">
              <a-select v-model:value="formData.priority" style="width: 100%;">
                <a-select-option v-for="opt in priorityOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="产品编码" :rules="[{ required: true, message: '请输入产品编码' }]">
              <a-input v-model:value="formData.productCode" placeholder="请输入产品编码" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="产品名称" :rules="[{ required: true, message: '请输入产品名称' }]">
              <a-input v-model:value="formData.productName" placeholder="请输入产品名称" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="生产数量" :rules="[{ required: true, message: '请输入数量' }]">
              <a-input-number v-model:value="formData.quantity" :min="1" style="width: 100%;" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="单位">
              <a-input v-model:value="formData.unit" placeholder="如：台、件" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="车间">
              <a-input v-model:value="formData.workshop" placeholder="如：一车间" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="计划开始日期">
              <a-date-picker v-model:value="formData.plannedStartDate" style="width: 100%;" value-format="YYYY-MM-DD" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="计划完成日期">
              <a-date-picker v-model:value="formData.plannedEndDate" style="width: 100%;" value-format="YYYY-MM-DD" />
            </a-form-item>
          </a-col>
          <a-col :span="24">
            <a-form-item label="生产线">
              <a-input v-model:value="formData.productionLine" placeholder="如：A线" />
            </a-form-item>
          </a-col>
        </a-row>

        <a-form-item label="备注">
          <a-textarea v-model:value="formData.remarks" :rows="3" placeholder="请输入备注" />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="detailVisible"
      title="工单详情"
      :width="900"
      :footer="null"
    >
      <div v-if="currentOrder">
        <a-descriptions :column="2" bordered size="small">
          <a-descriptions-item label="工单号">{{ currentOrder.orderNo }}</a-descriptions-item>
          <a-descriptions-item label="状态">
            <a-tag :color="statusColors[currentOrder.status]">{{ statusLabels[currentOrder.status] }}</a-tag>
          </a-descriptions-item>
          <a-descriptions-item label="关联销售单">{{ currentOrder.salesOrderNo || '-' }}</a-descriptions-item>
          <a-descriptions-item label="优先级">
            <a-tag :color="priorityColors[currentOrder.priority]">{{ priorityLabels[currentOrder.priority] }}</a-tag>
          </a-descriptions-item>
          <a-descriptions-item label="产品编码">{{ currentOrder.productCode }}</a-descriptions-item>
          <a-descriptions-item label="产品名称">{{ currentOrder.productName }}</a-descriptions-item>
          <a-descriptions-item label="生产数量">{{ currentOrder.quantity }} {{ currentOrder.unit }}</a-descriptions-item>
          <a-descriptions-item label="完成数量">
            <span :style="{ color: currentOrder.completedQuantity >= currentOrder.quantity ? '#52c41a' : '#fa8c16', fontWeight: 500 }">
              {{ currentOrder.completedQuantity }} {{ currentOrder.unit }}
            </span>
          </a-descriptions-item>
          <a-descriptions-item label="车间">{{ currentOrder.workshop || '-' }}</a-descriptions-item>
          <a-descriptions-item label="生产线">{{ currentOrder.productionLine || '-' }}</a-descriptions-item>
          <a-descriptions-item label="计划开始">{{ currentOrder.plannedStartDate ? dayjs(currentOrder.plannedStartDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="计划完成">{{ currentOrder.plannedEndDate ? dayjs(currentOrder.plannedEndDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="实际开始">{{ currentOrder.actualStartDate ? dayjs(currentOrder.actualStartDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="实际完成">{{ currentOrder.actualEndDate ? dayjs(currentOrder.actualEndDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
        </a-descriptions>

        <a-divider v-if="currentOrder.materialRequirements && currentOrder.materialRequirements.length > 0" orientation="left">
          物料需求与领用情况
        </a-divider>

        <a-table
          v-if="currentOrder.materialRequirements && currentOrder.materialRequirements.length > 0"
          :columns="[
            { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
            { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
            { title: '需求数量', dataIndex: 'requiredQuantity', key: 'requiredQuantity', width: 100 },
            { title: '已领/分配量', dataIndex: 'allocatedQuantity', key: 'allocatedQuantity', width: 110 },
            {
              title: '待领数量',
              key: 'remaining',
              width: 100,
              customRender: ({ record }: { record: MaterialRequirement }) => {
                const remaining = (record.requiredQuantity || 0) - (record.allocatedQuantity || 0)
                return h('span', { style: { color: remaining > 0 ? '#fa8c16' : '#52c41a', fontWeight: 500 } }, remaining.toFixed(2))
              }
            },
            {
              title: '当前库存',
              key: 'currentStock',
              width: 100,
              customRender: ({ record }: { record: MaterialRequirement }) => {
                const stock = getMaterialStock(record)
                const remaining = (record.requiredQuantity || 0) - (record.allocatedQuantity || 0)
                return h('span', { style: { color: remaining > 0 && stock < remaining ? '#ff4d4f' : 'inherit' } }, stock)
              }
            },
            { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 }
          ]"
          :data-source="currentOrder.materialRequirements"
          :pagination="false"
          :row-key="materialRowKey"
          size="small"
        />

        <div v-else style="padding: 20px; text-align: center; color: rgba(0,0,0,0.45);">
          暂无物料需求，请先在 MRP 页面计算物料需求
        </div>

        <div v-if="canPick(currentOrder.status) || canComplete(currentOrder.status)" style="margin-top: 16px; text-align: right;">
          <a-space>
            <a-button v-if="canPick(currentOrder.status)" type="primary" @click="openPick(currentOrder)">
              领料
            </a-button>
            <a-button v-if="canComplete(currentOrder.status)" type="primary" ghost @click="openComplete(currentOrder)">
              完工上报
            </a-button>
          </a-space>
        </div>

        <a-divider v-if="currentOrder.remarks" orientation="left">备注</a-divider>
        <p v-if="currentOrder.remarks" style="color: rgba(0,0,0,0.65);">{{ currentOrder.remarks }}</p>
      </div>
    </a-modal>

    <a-modal
      v-model:open="pickVisible"
      title="工单领料"
      :width="800"
      :confirm-loading="pickLoading"
      ok-text="确认领料"
      cancel-text="取消"
      @ok="handlePick"
      @cancel="pickVisible = false"
    >
      <div v-if="currentOrder">
        <a-alert
          message="领料将从库存中扣减对应物料数量，库存不足将无法领用。"
          type="info"
          show-icon
          style="margin-bottom: 16px;"
        />
        <a-descriptions :column="3" size="small" bordered style="margin-bottom: 16px;">
          <a-descriptions-item label="工单号">{{ currentOrder.orderNo }}</a-descriptions-item>
          <a-descriptions-item label="产品">{{ currentOrder.productName }}</a-descriptions-item>
          <a-descriptions-item label="生产数量">{{ currentOrder.quantity }}{{ currentOrder.unit }}</a-descriptions-item>
        </a-descriptions>

        <a-space style="margin-bottom: 12px;">
          <a-button size="small" @click="handlePickAll">一键填入待领数量</a-button>
        </a-space>

        <a-table
          :columns="[
            { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
            { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
            { title: '需求数量', dataIndex: 'requiredQuantity', key: 'requiredQuantity', width: 100 },
            { title: '已领量', dataIndex: 'allocatedQuantity', key: 'allocatedQuantity', width: 100 },
            {
              title: '当前库存',
              key: 'stock',
              width: 100,
              customRender: ({ record }: { record: MaterialRequirement }) => {
                const stock = getMaterialStock(record)
                const qty = pickQuantities[getMaterialIdStr(record)] || 0
                const insufficient = qty > stock
                return h('span', { style: { color: insufficient ? '#ff4d4f' : '#52c41a', fontWeight: 500 } }, `${stock}${insufficient ? ' (不足)' : ''}`)
              }
            },
            {
              title: '本次领用',
              key: 'pickQty',
              width: 140,
              customRender: ({ record }: { record: MaterialRequirement }) => {
                const remaining = (record.requiredQuantity || 0) - (record.allocatedQuantity || 0)
                const matKey = getMaterialIdStr(record)
                return h(AInputNumber, {
                  value: pickQuantities[matKey],
                  'onUpdate:value': (v: number) => pickQuantities[matKey] = v,
                  min: 0,
                  max: remaining,
                  step: 0.01,
                  precision: 2,
                  style: 'width: 100%;'
                })
              }
            },
            { title: '单位', dataIndex: 'unit', key: 'unit', width: 70 }
          ]"
          :data-source="currentOrder.materialRequirements"
          :pagination="false"
          :row-key="materialRowKey"
          size="small"
        />
      </div>
    </a-modal>

    <a-modal
      v-model:open="completeVisible"
      title="工单完工上报"
      :width="500"
      :confirm-loading="completeLoading"
      ok-text="确认完工"
      cancel-text="取消"
      @ok="handleComplete"
      @cancel="completeVisible = false"
    >
      <div v-if="currentOrder">
        <a-alert
          message="完工时将自动倒扣尚未领用的物料库存，并更新完成数量。若全部完成，工单将结案，关联销售订单状态也会同步推进。"
          type="warning"
          show-icon
          style="margin-bottom: 16px;"
        />
        <a-descriptions :column="1" size="small" bordered style="margin-bottom: 16px;">
          <a-descriptions-item label="工单号">{{ currentOrder.orderNo }}</a-descriptions-item>
          <a-descriptions-item label="产品">{{ currentOrder.productName }}</a-descriptions-item>
          <a-descriptions-item label="计划数量">{{ currentOrder.quantity }} {{ currentOrder.unit }}</a-descriptions-item>
          <a-descriptions-item label="已完成数量">{{ currentOrder.completedQuantity || 0 }} {{ currentOrder.unit }}</a-descriptions-item>
        </a-descriptions>

        <a-form-item label="本次完工数量">
          <a-input-number
            v-model:value="completeQty"
            :min="0.01"
            :max="currentOrder.quantity - (currentOrder.completedQuantity || 0)"
            :step="0.01"
            :precision="2"
            style="width: 100%;"
            placeholder="请输入本次完工数量"
          />
        </a-form-item>
      </div>
    </a-modal>
  </div>
</template>
