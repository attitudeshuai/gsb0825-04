<script setup lang="ts">
import { ref, computed, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import { DownOutlined } from '@ant-design/icons-vue'
import dayjs from 'dayjs'
import {
  getProductionOrders,
  getProductionOrder,
  createProductionOrder,
  updateProductionOrder,
  deleteProductionOrder,
  updateProductionOrderStatus,
  pickMaterials,
  completeProduction
} from '@/services/productionOrder'
import type { ProductionOrder } from '@/types'

const round4 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000

const loading = ref(false)
const modalVisible = ref(false)
const detailVisible = ref(false)
const modalLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

const pickVisible = ref(false)
const pickLoading = ref(false)
const pickOrder = ref<ProductionOrder | null>(null)
const pickRows = ref<any[]>([])

const completeVisible = ref(false)
const completeLoading = ref(false)
const completeOrder = ref<ProductionOrder | null>(null)
const completeQty = ref(0)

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

const pickShortage = computed(() => pickRows.value.some(r => r.pickQty > r.currentStock))

const completeRemaining = computed(() => {
  if (!completeOrder.value) return 0
  return round4(completeOrder.value.quantity - (completeOrder.value.completedQuantity || 0))
})

const columns = [
  { title: '工单号', dataIndex: 'orderNo', key: 'orderNo', width: 150 },
  { title: '关联销售单', dataIndex: 'salesOrderNo', key: 'salesOrderNo', width: 130 },
  { title: '产品编码', dataIndex: 'productCode', key: 'productCode', width: 110 },
  { title: '产品名称', dataIndex: 'productName', key: 'productName', width: 140 },
  { title: '数量', dataIndex: 'quantity', key: 'quantity', width: 70 },
  {
    title: '完工进度',
    key: 'progress',
    width: 130,
    customRender: ({ record }: { record: ProductionOrder }) => h('div', {}, [
      h('div', { style: 'font-size: 12px; color: rgba(0,0,0,0.65);' }, `${record.completedQuantity || 0}/${record.quantity} ${record.unit || ''}`),
      h('a-progress', {
        percent: Math.min(100, Math.round(((record.completedQuantity || 0) / record.quantity) * 100)),
        size: 'small',
        status: record.status === 'completed' ? 'success' : 'active'
      })
    ])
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
  { title: '车间', dataIndex: 'workshop', key: 'workshop', width: 90 },
  {
    title: '操作',
    key: 'action',
    width: 300,
    fixed: 'right' as const,
    customRender: ({ record }: { record: ProductionOrder }) => {
      const actions: any[] = [
        h('a', { onClick: () => viewDetail(record._id), style: { cursor: 'pointer' } }, '详情'),
        h('a-divider', { type: 'vertical' }),
        h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑')
      ]

      if (['ready', 'in_production', 'paused'].includes(record.status) && record.materialRequirements?.length) {
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', { onClick: () => handlePick(record), style: { cursor: 'pointer', color: '#fa8c16' } }, '领料'))
      }
      if (['in_production', 'paused'].includes(record.status)) {
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', { onClick: () => handleComplete(record), style: { cursor: 'pointer', color: '#52c41a' } }, '完工'))
      }

      actions.push(h('a-divider', { type: 'vertical' }))
      actions.push(h('a-dropdown', { trigger: ['click'] }, {
        default: () => h('a', { style: { cursor: 'pointer' } }, [
          '状态',
          h(DownOutlined)
        ]),
        overlay: () => h('a-menu', {}, {
          default: () => statusOptions
            .filter(o => o.value !== record.status && !['completed', 'ready'].includes(o.value))
            .map(opt =>
              h('a-menu-item', {
                key: opt.value,
                onClick: () => changeStatus(record._id, opt.value)
              }, { default: () => opt.label })
            )
        })
      }))

      return h('div', { style: { display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'nowrap' } }, actions)
    }
  }
]

const pickColumns = [
  { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 110 },
  { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
  { title: '需求数量', dataIndex: 'requiredQuantity', key: 'requiredQuantity', width: 90 },
  { title: '已领数量', dataIndex: 'allocatedQuantity', key: 'allocatedQuantity', width: 90 },
  {
    title: '当前库存',
    dataIndex: 'currentStock',
    key: 'currentStock',
    width: 100,
    customRender: ({ value, record }: { value: number; record: any }) =>
      h('span', { style: { color: value < record.pickQty ? '#ff4d4f' : '#52c41a', fontWeight: 500 } }, `${value} ${record.unit || ''}`)
  },
  {
    title: '本次领用',
    key: 'pickQty',
    width: 150,
    customRender: ({ record }: { record: any }) =>
      h('a-input-number', {
        value: record.pickQty,
        min: 0,
        max: round4(record.requiredQuantity - record.allocatedQuantity),
        style: 'width: 100%',
        onChange: (v: number) => { record.pickQty = round4(Number(v) || 0) }
      })
  }
]

const detailMaterialColumns = [
  { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
  { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 160 },
  { title: '需求数量', dataIndex: 'requiredQuantity', key: 'requiredQuantity', width: 100 },
  { title: '已领数量', dataIndex: 'allocatedQuantity', key: 'allocatedQuantity', width: 100 },
  { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 },
  {
    title: '领用状态',
    key: 'allocStatus',
    width: 100,
    customRender: ({ record }: { record: any }) => {
      const allocated = record.allocatedQuantity || 0
      if (allocated <= 0) return h('a-tag', { color: 'default' }, { default: () => '未领用' })
      if (allocated >= record.requiredQuantity) return h('a-tag', { color: 'success' }, { default: () => '已领齐' })
      return h('a-tag', { color: 'warning' }, { default: () => '部分领用' })
    }
  }
]

const changeStatus = async (id: string, status: string) => {
  try {
    const res = await updateProductionOrderStatus(id, status)
    message.success((res as any)?.message || '状态更新成功')
    fetchData()
  } catch (error) {
    console.error('Failed to update status:', error)
  }
}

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

const handlePick = async (record: ProductionOrder) => {
  try {
    const response = await getProductionOrder(record._id)
    const order = response.data
    pickOrder.value = order
    pickRows.value = (order.materialRequirements || []).map((req: any) => {
      const populated = typeof req.materialId === 'object' && req.materialId ? req.materialId : null
      const remaining = round4(req.requiredQuantity - (req.allocatedQuantity || 0))
      return {
        materialId: populated?._id || String(req.materialId),
        materialCode: req.materialCode,
        materialName: req.materialName,
        requiredQuantity: req.requiredQuantity,
        allocatedQuantity: req.allocatedQuantity || 0,
        currentStock: populated?.currentStock ?? 0,
        unit: req.unit,
        pickQty: remaining
      }
    })
    pickVisible.value = true
  } catch (error) {
    console.error('Failed to load order for picking:', error)
  }
}

const handlePickSubmit = async () => {
  if (!pickOrder.value) return
  const items = pickRows.value
    .filter(r => r.pickQty > 0)
    .map(r => ({ materialId: r.materialId, quantity: r.pickQty }))

  if (items.length === 0) {
    message.warning('请填写领用数量')
    return
  }

  pickLoading.value = true
  try {
    const res = await pickMaterials(pickOrder.value._id, items)
    message.success(res.message || '领料成功')
    pickVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to pick materials:', error)
  } finally {
    pickLoading.value = false
  }
}

const handleComplete = (record: ProductionOrder) => {
  completeOrder.value = record
  completeQty.value = round4(record.quantity - (record.completedQuantity || 0))
  completeVisible.value = true
}

const handleCompleteSubmit = async () => {
  if (!completeOrder.value) return
  if (!completeQty.value || completeQty.value <= 0) {
    message.warning('请输入完工数量')
    return
  }
  if (completeQty.value > completeRemaining.value) {
    message.warning('完工数量不能超过待完工数量')
    return
  }

  completeLoading.value = true
  try {
    const res = await completeProduction(completeOrder.value._id, completeQty.value)
    message.success(res.message || '完工上报成功')
    completeVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to complete production:', error)
  } finally {
    completeLoading.value = false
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
            placeholder="搜索工单号/产品"
            style="width: 200px;"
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
        :pagination="{
          current: queryParams.page,
          pageSize: queryParams.pageSize,
          total,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => `共 ${total} 条`
        }"
        :scroll="{ x: 1500 }"
        row-key="_id"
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
      v-model:open="pickVisible"
      title="生产领料"
      :width="880"
      :confirm-loading="pickLoading"
      ok-text="确认领料"
      @ok="handlePickSubmit"
      @cancel="pickVisible = false"
    >
      <a-alert
        v-if="pickShortage"
        type="error"
        show-icon
        style="margin-bottom: 12px;"
        message="存在库存不足的物料（红色行）：缺料不能领料，请先通过物料入库补足库存，或减少本次领用数量"
      />
      <a-alert
        v-else
        type="info"
        show-icon
        style="margin-bottom: 12px;"
        message="领料时将校验库存并实时扣减、生成出库流水；工单首次领料将自动投产"
      />
      <a-table
        :columns="pickColumns"
        :data-source="pickRows"
        :pagination="false"
        size="small"
        row-key="materialId"
      />
    </a-modal>

    <a-modal
      v-model:open="completeVisible"
      title="完工上报"
      :width="560"
      :confirm-loading="completeLoading"
      ok-text="确认完工"
      @ok="handleCompleteSubmit"
      @cancel="completeVisible = false"
    >
      <a-descriptions v-if="completeOrder" :column="1" bordered size="small">
        <a-descriptions-item label="工单号">{{ completeOrder.orderNo }}</a-descriptions-item>
        <a-descriptions-item label="产品">{{ completeOrder.productName }}（{{ completeOrder.productCode }}）</a-descriptions-item>
        <a-descriptions-item label="计划数量">{{ completeOrder.quantity }} {{ completeOrder.unit }}</a-descriptions-item>
        <a-descriptions-item label="已完工数量">{{ completeOrder.completedQuantity || 0 }} {{ completeOrder.unit }}</a-descriptions-item>
        <a-descriptions-item label="待完工数量">{{ completeRemaining }} {{ completeOrder.unit }}</a-descriptions-item>
      </a-descriptions>
      <a-form layout="vertical" style="margin-top: 16px;">
        <a-form-item label="本次完工数量">
          <a-input-number v-model:value="completeQty" :min="0.01" :max="completeRemaining" style="width: 100%;" />
        </a-form-item>
      </a-form>
      <a-alert
        type="info"
        show-icon
        message="完工后系统将：按完工进度扣减物料库存（未领部分自动倒冲扣料）、成品办理入库、更新完成数量；工单全部完工时自动结案，并联动推进关联销售订单状态"
      />
    </a-modal>

    <a-modal
      v-model:open="detailVisible"
      title="工单详情"
      :width="860"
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
          <a-descriptions-item label="完成数量">{{ currentOrder.completedQuantity }} {{ currentOrder.unit }}</a-descriptions-item>
          <a-descriptions-item label="车间">{{ currentOrder.workshop || '-' }}</a-descriptions-item>
          <a-descriptions-item label="生产线">{{ currentOrder.productionLine || '-' }}</a-descriptions-item>
          <a-descriptions-item label="计划开始">{{ currentOrder.plannedStartDate ? dayjs(currentOrder.plannedStartDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="计划完成">{{ currentOrder.plannedEndDate ? dayjs(currentOrder.plannedEndDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="实际开始">{{ currentOrder.actualStartDate ? dayjs(currentOrder.actualStartDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="实际完成">{{ currentOrder.actualEndDate ? dayjs(currentOrder.actualEndDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
        </a-descriptions>

        <a-divider orientation="left">完工进度</a-divider>
        <a-progress
          :percent="Math.min(100, Math.round(((currentOrder.completedQuantity || 0) / currentOrder.quantity) * 100))"
          :status="currentOrder.status === 'completed' ? 'success' : 'active'"
        />

        <a-divider orientation="left">物料需求（MRP）</a-divider>
        <a-table
          v-if="currentOrder.materialRequirements && currentOrder.materialRequirements.length"
          :columns="detailMaterialColumns"
          :data-source="currentOrder.materialRequirements"
          :pagination="false"
          size="small"
          row-key="materialCode"
        />
        <a-empty v-else description="暂无物料需求，请先在 MRP 页面计算" />

        <a-divider v-if="currentOrder.remarks" orientation="left">备注</a-divider>
        <p v-if="currentOrder.remarks" style="color: rgba(0,0,0,0.65);">{{ currentOrder.remarks }}</p>
      </div>
    </a-modal>
  </div>
</template>
