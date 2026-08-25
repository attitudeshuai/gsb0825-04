<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import dayjs from 'dayjs'
import {
  getSalesOrders,
  getSalesOrder,
  createSalesOrder,
  updateSalesOrder,
  deleteSalesOrder,
  updateSalesOrderStatus
} from '@/services/salesOrder'
import type { SalesOrder, SalesOrderItem } from '@/types'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()
const loading = ref(false)
const modalVisible = ref(false)
const detailVisible = ref(false)
const modalLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

const queryParams = ref({
  keyword: '',
  status: '',
  page: 1,
  pageSize: 10
})

const total = ref(0)
const dataSource = ref<SalesOrder[]>([])
const currentOrder = ref<SalesOrder | null>(null)

const formRef = ref()
const formData = ref({
  customerName: '',
  customerContact: '',
  customerPhone: '',
  items: [{ productCode: '', productName: '', quantity: 1, unitPrice: 0, deliveryDate: '' }] as SalesOrderItem[],
  expectedDeliveryDate: '',
  remarks: ''
})

const statusOptions = [
  { label: '草稿', value: 'draft' },
  { label: '已确认', value: 'confirmed' },
  { label: '生产中', value: 'in_production' },
  { label: '已完成', value: 'completed' },
  { label: '已取消', value: 'cancelled' }
]

const statusColors: Record<string, string> = {
  draft: 'default',
  confirmed: 'processing',
  in_production: 'warning',
  completed: 'success',
  cancelled: 'error'
}

const statusLabels: Record<string, string> = {
  draft: '草稿',
  confirmed: '已确认',
  in_production: '生产中',
  completed: '已完成',
  cancelled: '已取消'
}

const columns = [
  { title: '订单号', dataIndex: 'orderNo', key: 'orderNo', width: 150 },
  { title: '客户名称', dataIndex: 'customerName', key: 'customerName', width: 150 },
  { title: '联系电话', dataIndex: 'customerPhone', key: 'customerPhone', width: 130 },
  {
    title: '订单金额',
    dataIndex: 'totalAmount',
    key: 'totalAmount',
    width: 120,
    customRender: ({ value }: { value: number }) => `¥${value?.toLocaleString() || 0}`
  },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 100,
    customRender: ({ value }: { value: string }) => h('a-tag', { color: statusColors[value] }, { default: () => statusLabels[value] })
  },
  {
    title: '订单日期',
    dataIndex: 'orderDate',
    key: 'orderDate',
    width: 120,
    customRender: ({ value }: { value: string }) => dayjs(value).format('YYYY-MM-DD')
  },
  {
    title: '操作',
    key: 'action',
    width: 220,
    fixed: 'right' as const,
    customRender: ({ record }: { record: SalesOrder }) => h('div', { style: { display: 'flex', gap: '8px' } }, [
      h('a', { onClick: () => viewDetail(record._id), style: { cursor: 'pointer' } }, '详情'),
      h('a-divider', { type: 'vertical' }),
      h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑'),
      h('a-divider', { type: 'vertical' }),
      h('a', { 
        onClick: () => handleDelete(record._id), 
        style: { cursor: 'pointer', color: '#ff4d4f' } 
      }, '删除')
    ])
  }
]

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getSalesOrders(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch sales orders:', error)
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  isEdit.value = false
  currentId.value = ''
  formData.value = {
    customerName: '',
    customerContact: '',
    customerPhone: '',
    items: [{ productCode: '', productName: '', quantity: 1, unitPrice: 0, deliveryDate: '' }],
    expectedDeliveryDate: '',
    remarks: ''
  }
  modalVisible.value = true
}

const handleEdit = (record: SalesOrder) => {
  isEdit.value = true
  currentId.value = record._id
  formData.value = {
    customerName: record.customerName,
    customerContact: record.customerContact || '',
    customerPhone: record.customerPhone || '',
    items: [...record.items],
    expectedDeliveryDate: record.expectedDeliveryDate ? dayjs(record.expectedDeliveryDate).format('YYYY-MM-DD') : '',
    remarks: record.remarks || ''
  }
  modalVisible.value = true
}

const viewDetail = async (id: string) => {
  try {
    const response = await getSalesOrder(id)
    currentOrder.value = response.data
    detailVisible.value = true
  } catch (error) {
    console.error('Failed to fetch order detail:', error)
  }
}

const handleDelete = (id: string) => {
  Modal.confirm({
    title: '确认删除',
    content: '确定要删除这条销售订单吗？',
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteSalesOrder(id)
        message.success('删除成功')
        fetchData()
      } catch (error) {
        console.error('Failed to delete sales order:', error)
      }
    }
  })
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
    modalLoading.value = true
    
    if (isEdit.value) {
      await updateSalesOrder(currentId.value, formData.value)
      message.success('更新成功')
    } else {
      await createSalesOrder(formData.value)
      message.success('创建成功')
    }
    
    modalVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to save sales order:', error)
  } finally {
    modalLoading.value = false
  }
}

const addItem = () => {
  formData.value.items.push({ productCode: '', productName: '', quantity: 1, unitPrice: 0, deliveryDate: '' })
}

const removeItem = (index: number) => {
  if (formData.value.items.length > 1) {
    formData.value.items.splice(index, 1)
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
      <div class="page-title">销售订单管理</div>
    </div>
    
    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="搜索订单号/客户名称"
            style="width: 200px;"
            allow-clear
            @search="handleSearch"
          />
          <a-select
            v-model:value="queryParams.status"
            placeholder="订单状态"
            style="width: 150px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option v-for="opt in statusOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </a-select-option>
          </a-select>
          <a-button @click="handleReset">重置</a-button>
        </div>
        <a-button type="primary" @click="handleAdd">
          <PlusOutlined />
          新建订单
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
        :scroll="{ x: 1000 }"
        @change="handleTableChange"
      />
    </div>
    
    <a-modal
      v-model:open="modalVisible"
      :title="isEdit ? '编辑销售订单' : '新建销售订单'"
      :width="800"
      :confirm-loading="modalLoading"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
      class="form-modal"
    >
      <a-form ref="formRef" :model="formData" layout="vertical">
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="客户名称" name="customerName" :rules="[{ required: true, message: '请输入客户名称' }]">
              <a-input v-model:value="formData.customerName" placeholder="请输入客户名称" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="联系人">
              <a-input v-model:value="formData.customerContact" placeholder="请输入联系人" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="联系电话">
              <a-input v-model:value="formData.customerPhone" placeholder="请输入联系电话" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="预计交货日期">
              <a-date-picker
                v-model:value="formData.expectedDeliveryDate"
                style="width: 100%;"
                value-format="YYYY-MM-DD"
              />
            </a-form-item>
          </a-col>
        </a-row>
        
        <a-divider orientation="left">订单明细</a-divider>
        
        <div v-for="(item, index) in formData.items" :key="index" style="margin-bottom: 16px;">
          <a-row :gutter="8" align="middle">
            <a-col :span="5">
              <a-form-item :label="index === 0 ? '产品编码' : ''" style="margin-bottom: 0;">
                <a-input v-model:value="item.productCode" placeholder="产品编码" />
              </a-form-item>
            </a-col>
            <a-col :span="5">
              <a-form-item :label="index === 0 ? '产品名称' : ''" style="margin-bottom: 0;">
                <a-input v-model:value="item.productName" placeholder="产品名称" />
              </a-form-item>
            </a-col>
            <a-col :span="3">
              <a-form-item :label="index === 0 ? '数量' : ''" style="margin-bottom: 0;">
                <a-input-number v-model:value="item.quantity" :min="1" style="width: 100%;" />
              </a-form-item>
            </a-col>
            <a-col :span="4">
              <a-form-item :label="index === 0 ? '单价' : ''" style="margin-bottom: 0;">
                <a-input-number v-model:value="item.unitPrice" :min="0" :precision="2" style="width: 100%;" />
              </a-form-item>
            </a-col>
            <a-col :span="5">
              <a-form-item :label="index === 0 ? '交货日期' : ''" style="margin-bottom: 0;">
                <a-date-picker v-model:value="item.deliveryDate" style="width: 100%;" value-format="YYYY-MM-DD" />
              </a-form-item>
            </a-col>
            <a-col :span="2">
              <a-button
                v-if="formData.items.length > 1"
                type="link"
                danger
                @click="removeItem(index)"
                style="margin-top: index === 0 ? 24 : 0;"
              >
                删除
              </a-button>
            </a-col>
          </a-row>
        </div>
        
        <a-button type="dashed" block @click="addItem" style="margin-bottom: 16px;">
          <PlusOutlined /> 添加产品
        </a-button>
        
        <a-form-item label="备注">
          <a-textarea v-model:value="formData.remarks" :rows="3" placeholder="请输入备注" />
        </a-form-item>
      </a-form>
    </a-modal>
    
    <a-modal
      v-model:open="detailVisible"
      title="订单详情"
      :width="800"
      :footer="null"
    >
      <div v-if="currentOrder">
        <a-descriptions :column="2" bordered size="small">
          <a-descriptions-item label="订单号">{{ currentOrder.orderNo }}</a-descriptions-item>
          <a-descriptions-item label="状态">
            <a-tag :color="statusColors[currentOrder.status]">{{ statusLabels[currentOrder.status] }}</a-tag>
          </a-descriptions-item>
          <a-descriptions-item label="客户名称">{{ currentOrder.customerName }}</a-descriptions-item>
          <a-descriptions-item label="联系电话">{{ currentOrder.customerPhone || '-' }}</a-descriptions-item>
          <a-descriptions-item label="订单日期">{{ dayjs(currentOrder.orderDate).format('YYYY-MM-DD') }}</a-descriptions-item>
          <a-descriptions-item label="预计交货">{{ currentOrder.expectedDeliveryDate ? dayjs(currentOrder.expectedDeliveryDate).format('YYYY-MM-DD') : '-' }}</a-descriptions-item>
          <a-descriptions-item label="订单金额" :span="2">¥{{ currentOrder.totalAmount?.toLocaleString() }}</a-descriptions-item>
        </a-descriptions>
        
        <a-divider orientation="left">订单明细</a-divider>
        
        <a-table
          :columns="[
            { title: '产品编码', dataIndex: 'productCode', key: 'productCode' },
            { title: '产品名称', dataIndex: 'productName', key: 'productName' },
            { title: '数量', dataIndex: 'quantity', key: 'quantity' },
            { title: '单价', dataIndex: 'unitPrice', key: 'unitPrice', customRender: ({ value }: any) => `¥${value}` },
            { title: '金额', dataIndex: 'amount', key: 'amount', customRender: ({ record }: any) => `¥${(record.quantity * record.unitPrice).toFixed(2)}` },
            { title: '交货日期', dataIndex: 'deliveryDate', key: 'deliveryDate', customRender: ({ value }: any) => value ? dayjs(value).format('YYYY-MM-DD') : '-' }
          ]"
          :data-source="currentOrder.items"
          :pagination="false"
          size="small"
        />
        
        <a-divider v-if="currentOrder.remarks" orientation="left">备注</a-divider>
        <p v-if="currentOrder.remarks" style="color: rgba(0,0,0,0.65);">{{ currentOrder.remarks }}</p>
      </div>
    </a-modal>
  </div>
</template>
