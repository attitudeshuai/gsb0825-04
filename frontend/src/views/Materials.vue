<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import { useRouter } from 'vue-router'
import {
  getMaterials,
  getMaterial,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  stockIn,
  stockOut
} from '@/services/material'
import type { Material } from '@/types'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()
const router = useRouter()
const loading = ref(false)
const modalVisible = ref(false)
const modalLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

const stockVisible = ref(false)
const stockLoading = ref(false)
const stockForm = ref({
  materialId: '',
  materialCode: '',
  materialName: '',
  type: 'in' as 'in' | 'out',
  quantity: 1,
  bizType: '采购入库',
  remarks: ''
})

const inBizOptions = ['采购入库', '其他入库']
const outBizOptions = ['其他出库']

const queryParams = ref({
  keyword: '',
  category: '',
  status: '',
  page: 1,
  pageSize: 10
})

const total = ref(0)
const dataSource = ref<Material[]>([])

const formRef = ref()
const formData = ref({
  materialCode: '',
  materialName: '',
  category: 'raw_material',
  unit: '',
  spec: '',
  currentStock: 0,
  safetyStock: 0,
  unitPrice: 0,
  supplier: '',
  status: 'active',
  remarks: ''
})

const categoryOptions = [
  { label: '原材料', value: 'raw_material' },
  { label: '半成品', value: 'semi_finished' },
  { label: '成品', value: 'finished' },
  { label: '包装材料', value: 'packaging' },
  { label: '辅助材料', value: 'auxiliary' }
]

const categoryLabels: Record<string, string> = {
  raw_material: '原材料',
  semi_finished: '半成品',
  finished: '成品',
  packaging: '包装材料',
  auxiliary: '辅助材料'
}

const statusLabels: Record<string, string> = {
  active: '启用',
  inactive: '禁用'
}

const columns = [
  { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
  { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
  {
    title: '分类',
    dataIndex: 'category',
    key: 'category',
    width: 100,
    customRender: ({ value }: { value: string }) => categoryLabels[value]
  },
  { title: '规格', dataIndex: 'spec', key: 'spec', width: 100 },
  { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 },
  {
    title: '当前库存',
    dataIndex: 'currentStock',
    key: 'currentStock',
    width: 100,
    customRender: ({ value, record }: { value: number; record: Material }) =>
      h('span', {
        style: { color: value <= record.safetyStock ? '#ff4d4f' : '#52c41a', fontWeight: 500 }
      }, value)
  },
  { title: '安全库存', dataIndex: 'safetyStock', key: 'safetyStock', width: 100 },
  { title: '单价', dataIndex: 'unitPrice', key: 'unitPrice', width: 100, customRender: ({ value }: { value: number }) => `¥${value}` },
  { title: '供应商', dataIndex: 'supplier', key: 'supplier', width: 120 },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 80,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', { color: value === 'active' ? 'success' : 'default' }, { default: () => statusLabels[value] })
  },
  {
    title: '操作',
    key: 'action',
    width: 280,
    fixed: 'right' as const,
    customRender: ({ record }: { record: Material }) => {
      const items: any[] = [
        h('a', { onClick: () => goTransactions(record.materialCode), style: { cursor: 'pointer' } }, '流水')
      ]

      if (authStore.hasRole(['admin', 'manager'])) {
        items.unshift(
          h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑'),
          h('a-divider', { type: 'vertical' }),
          h('a', { onClick: () => handleStock(record, 'in'), style: { cursor: 'pointer', color: '#52c41a' } }, '入库'),
          h('a-divider', { type: 'vertical' }),
          h('a', { onClick: () => handleStock(record, 'out'), style: { cursor: 'pointer', color: '#fa8c16' } }, '出库'),
          h('a-divider', { type: 'vertical' })
        )
        items.push(
          h('a-divider', { type: 'vertical' }),
          h('a', {
            onClick: () => handleDelete(record._id),
            style: { cursor: 'pointer', color: '#ff4d4f' }
          }, '删除')
        )
      }

      return h('div', { style: { display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'nowrap' } }, items)
    }
  }
]

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getMaterials(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch materials:', error)
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  isEdit.value = false
  currentId.value = ''
  formData.value = {
    materialCode: '',
    materialName: '',
    category: 'raw_material',
    unit: '',
    spec: '',
    currentStock: 0,
    safetyStock: 0,
    unitPrice: 0,
    supplier: '',
    status: 'active',
    remarks: ''
  }
  modalVisible.value = true
}

const handleEdit = async (record: Material) => {
  isEdit.value = true
  currentId.value = record._id
  formData.value = { ...record }
  modalVisible.value = true
}

const handleDelete = (id: string) => {
  Modal.confirm({
    title: '确认删除',
    content: '确定要删除这条物料记录吗？',
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteMaterial(id)
        message.success('删除成功')
        fetchData()
      } catch (error) {
        console.error('Failed to delete material:', error)
      }
    }
  })
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
    modalLoading.value = true

    if (isEdit.value) {
      await updateMaterial(currentId.value, formData.value)
      message.success('更新成功')
    } else {
      await createMaterial(formData.value)
      message.success('创建成功')
    }

    modalVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to save material:', error)
  } finally {
    modalLoading.value = false
  }
}

const handleStock = (record: Material, type: 'in' | 'out') => {
  stockForm.value = {
    materialId: record._id,
    materialCode: record.materialCode,
    materialName: record.materialName,
    type,
    quantity: 1,
    bizType: type === 'in' ? '采购入库' : '其他出库',
    remarks: ''
  }
  stockVisible.value = true
}

const handleStockSubmit = async () => {
  if (!stockForm.value.quantity || stockForm.value.quantity <= 0) {
    message.warning('请输入大于0的数量')
    return
  }
  stockLoading.value = true
  try {
    const payload = {
      quantity: stockForm.value.quantity,
      bizType: stockForm.value.bizType,
      remarks: stockForm.value.remarks
    }
    const res = stockForm.value.type === 'in'
      ? await stockIn(stockForm.value.materialId, payload)
      : await stockOut(stockForm.value.materialId, payload)
    message.success(res.message || (stockForm.value.type === 'in' ? '入库成功' : '出库成功'))
    stockVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to process stock movement:', error)
  } finally {
    stockLoading.value = false
  }
}

const goTransactions = (materialCode?: string) => {
  router.push({ path: '/stock-transactions', query: materialCode ? { keyword: materialCode } : {} })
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
    category: '',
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
      <div class="page-title">物料管理</div>
    </div>
    
    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="搜索编码/名称"
            style="width: 180px;"
            allow-clear
            @search="handleSearch"
          />
          <a-select
            v-model:value="queryParams.category"
            placeholder="物料分类"
            style="width: 130px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option v-for="opt in categoryOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </a-select-option>
          </a-select>
          <a-select
            v-model:value="queryParams.status"
            placeholder="状态"
            style="width: 100px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option value="active">启用</a-select-option>
            <a-select-option value="inactive">禁用</a-select-option>
          </a-select>
          <a-button @click="handleReset">重置</a-button>
        </div>
        <a-space>
          <a-button @click="goTransactions()">
            <ProfileOutlined />
            出入库流水
          </a-button>
          <a-button
            v-if="authStore.hasRole(['admin', 'manager'])"
            type="primary"
            @click="handleAdd"
          >
            <PlusOutlined />
            新建物料
          </a-button>
        </a-space>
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
      :title="isEdit ? '编辑物料' : '新建物料'"
      :width="600"
      :confirm-loading="modalLoading"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
      class="form-modal"
    >
      <a-form ref="formRef" :model="formData" layout="vertical">
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="物料编码" name="materialCode" :rules="[{ required: true, message: '请输入物料编码' }]">
              <a-input v-model:value="formData.materialCode" placeholder="请输入物料编码" :disabled="isEdit" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="物料名称" name="materialName" :rules="[{ required: true, message: '请输入物料名称' }]">
              <a-input v-model:value="formData.materialName" placeholder="请输入物料名称" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="分类" name="category" :rules="[{ required: true }]">
              <a-select v-model:value="formData.category" style="width: 100%;">
                <a-select-option v-for="opt in categoryOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="单位" name="unit" :rules="[{ required: true, message: '请输入单位' }]">
              <a-input v-model:value="formData.unit" placeholder="如：kg、件" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="规格">
              <a-input v-model:value="formData.spec" placeholder="请输入规格" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="当前库存">
              <a-input-number v-model:value="formData.currentStock" :min="0" style="width: 100%;" :disabled="isEdit" />
              <div v-if="isEdit" style="font-size: 12px; color: rgba(0,0,0,0.45);">
                库存不能直接修改，请通过「入库/出库」操作调整并自动留痕
              </div>
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="安全库存">
              <a-input-number v-model:value="formData.safetyStock" :min="0" style="width: 100%;" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="单价">
              <a-input-number v-model:value="formData.unitPrice" :min="0" :precision="2" style="width: 100%;" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="供应商">
              <a-input v-model:value="formData.supplier" placeholder="请输入供应商" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="状态">
              <a-select v-model:value="formData.status" style="width: 100%;">
                <a-select-option value="active">启用</a-select-option>
                <a-select-option value="inactive">禁用</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
        
        <a-form-item label="备注">
          <a-textarea v-model:value="formData.remarks" :rows="3" placeholder="请输入备注" />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="stockVisible"
      :title="stockForm.type === 'in' ? '物料入库' : '物料出库'"
      :width="520"
      :confirm-loading="stockLoading"
      :ok-text="stockForm.type === 'in' ? '确认入库' : '确认出库'"
      @ok="handleStockSubmit"
      @cancel="stockVisible = false"
    >
      <a-descriptions :column="1" bordered size="small" style="margin-bottom: 16px;">
        <a-descriptions-item label="物料编码">{{ stockForm.materialCode }}</a-descriptions-item>
        <a-descriptions-item label="物料名称">{{ stockForm.materialName }}</a-descriptions-item>
      </a-descriptions>
      <a-form layout="vertical">
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item :label="stockForm.type === 'in' ? '入库数量' : '出库数量'">
              <a-input-number v-model:value="stockForm.quantity" :min="0.01" style="width: 100%;" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="业务类型">
              <a-select v-model:value="stockForm.bizType">
                <a-select-option
                  v-for="opt in (stockForm.type === 'in' ? inBizOptions : outBizOptions)"
                  :key="opt"
                  :value="opt"
                >
                  {{ opt }}
                </a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
        <a-form-item label="备注">
          <a-textarea v-model:value="stockForm.remarks" :rows="2" placeholder="请输入备注" />
        </a-form-item>
      </a-form>
      <a-alert
        :type="stockForm.type === 'in' ? 'success' : 'warning'"
        show-icon
        :message="stockForm.type === 'in'
          ? '入库后库存增加，并自动生成入库流水记录'
          : '出库时校验库存，库存不足将拒绝出库，并自动生成出库流水记录'"
      />
    </a-modal>
  </div>
</template>
