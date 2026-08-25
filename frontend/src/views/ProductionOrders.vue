<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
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
  pickProductionOrder,
  completeProductionOrder
} from '@/services/productionOrder'
import type { ProductionOrder } from '@/types'

const loading = ref(false)
const modalVisible = ref(false)
const detailVisible = ref(false)
const modalLoading = ref(false)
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

const columns = [
  { title: '工单号', dataIndex: 'orderNo', key: 'orderNo', width: 150 },
  { title: '关联销售单', dataIndex: 'salesOrderNo', key: 'salesOrderNo', width: 130 },
  { title: '产品编码', dataIndex: 'productCode', key: 'productCode', width: 120 },
  { title: '产品名称', dataIndex: 'productName', key: 'productName', width: 150 },
  { title: '数量', dataIndex: 'quantity', key: 'quantity', width: 80 },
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
  { title: '生产线', dataIndex: 'productionLine', key: 'productionLine', width: 100 },
  {
    title: '操作',
    key: 'action',
    width: 280,
    fixed: 'right' as const,
    customRender: ({ record }: { record: ProductionOrder }) => {
      const actions: any[] = [
        h('a', { onClick: () => viewDetail(record._id), style: { cursor: 'pointer' } }, '详情'),
        h('a-divider', { type: 'vertical' }),
        h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑')
      ]
      // 可投产/生产中的工单可领料
      if (record.status === 'ready' || record.status === 'in_production') {
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', { onClick: () => handlePick(record), style: { cursor: 'pointer' } }, '领料'))
      }
      // 可投产/生产中的工单可完工结案
      if (record.status === 'ready' || record.status === 'in_production') {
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
            .filter(o => o.value !== record.status && o.value !== 'completed')
            .map(opt =>
              h('a-menu-item', {
                key: opt.value,
                onClick: () => changeStatus(record._id, opt.value)
              }, { default: () => opt.label })
            )
        })
      }))
      return h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, actions)
    }
  }
]

const changeStatus = async (id: string, status: string) => {
  try {
    await updateProductionOrderStatus(id, status)
    message.success('状态更新成功')
    fetchData()
  } catch (error) {
    console.error('Failed to update status:', error)
  }
}

// 缺料提示弹窗
const shortageVisible = ref(false)
const shortageList = ref<any[]>([])
const shortageTitle = ref('')

const showShortage = (title: string, list: any[]) => {
  shortageTitle.value = title
  shortageList.value = list || []
  shortageVisible.value = true
}

// 工单领料：领满剩余需求，缺料则弹出缺料清单
const handlePick = (record: ProductionOrder) => {
  Modal.confirm({
    title: '确认领料',
    content: `确定为工单 ${record.orderNo} 领用剩余物料需求？库存将被扣减并记录出库流水。`,
    okText: '确认领料',
    cancelText: '取消',
    onOk: async () => {
      try {
        const res = await pickProductionOrder(record._id)
        message.success(res.message || '领料成功')
        fetchData()
      } catch (error: any) {
        const shortages = error?.response?.data?.data?.shortages
        if (shortages?.length) {
          showShortage('领料失败：以下物料库存不足', shortages)
        } else {
          console.error('Failed to pick:', error)
        }
      }
    }
  })
}

// 工单完工结案：倒冲余料+成品入库+联动销售订单
const handleComplete = (record: ProductionOrder) => {
  Modal.confirm({
    title: '确认完工结案',
    content: `确定将工单 ${record.orderNo} 结案？将倒冲未领用余料、成品入库、更新完成数量并联动销售订单。`,
    okText: '确认完工',
    cancelText: '取消',
    onOk: async () => {
      try {
        const res = await completeProductionOrder(record._id)
        message.success(res.message || '工单已完工结案')
        fetchData()
      } catch (error: any) {
        const shortages = error?.response?.data?.data?.shortages
        if (shortages?.length) {
          showShortage('完工失败：余料库存不足', shortages)
        } else {
          console.error('Failed to complete:', error)
        }
      }
    }
  })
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
        :scroll="{ x: 1200 }"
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
      :width="800"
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
        
        <a-divider v-if="currentOrder.remarks" orientation="left">备注</a-divider>
        <p v-if="currentOrder.remarks" style="color: rgba(0,0,0,0.65);">{{ currentOrder.remarks }}</p>

        <a-divider orientation="left">物料需求与领用</a-divider>
        <a-table
          v-if="currentOrder.materialRequirements && currentOrder.materialRequirements.length"
          :columns="[
            { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode' },
            { title: '物料名称', dataIndex: 'materialName', key: 'materialName' },
            { title: '需求量', dataIndex: 'requiredQuantity', key: 'requiredQuantity' },
            { title: '已领用', dataIndex: 'allocatedQuantity', key: 'allocatedQuantity' },
            {
              title: '未领用',
              key: 'remaining',
              customRender: ({ record }: { record: any }) => (record.requiredQuantity - (record.allocatedQuantity || 0))
            },
            { title: '单位', dataIndex: 'unit', key: 'unit' }
          ]"
          :data-source="currentOrder.materialRequirements"
          :pagination="false"
          row-key="materialCode"
          size="small"
        />
        <a-empty v-else description="暂无物料需求，请先在 MRP 页面计算并写回工单" />
      </div>
    </a-modal>

    <a-modal
      v-model:open="shortageVisible"
      :title="shortageTitle"
      :width="640"
      :footer="null"
    >
      <a-table
        :columns="[
          { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode' },
          { title: '物料名称', dataIndex: 'materialName', key: 'materialName' },
          { title: '需求量', dataIndex: 'requiredQuantity', key: 'requiredQuantity' },
          { title: '当前库存', dataIndex: 'currentStock', key: 'currentStock' },
          {
            title: '缺口',
            dataIndex: 'shortage',
            key: 'shortage',
            customRender: ({ value }: { value: number }) => h('span', { style: { color: '#ff4d4f', fontWeight: 500 } }, value ?? '-')
          },
          { title: '单位', dataIndex: 'unit', key: 'unit' }
        ]"
        :data-source="shortageList"
        :pagination="false"
        row-key="materialCode"
        size="small"
      />
    </a-modal>
  </div>
</template>
