<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import dayjs from 'dayjs'
import {
  getMaterials,
  getMaterial,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  adjustMaterialStock,
  getMaterialTransactions
} from '@/services/material'
import type { Material } from '@/types'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()
const loading = ref(false)
const modalVisible = ref(false)
const modalLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

// 库存调整弹窗
const adjustVisible = ref(false)
const adjustLoading = ref(false)
const adjustMaterial = ref<Material | null>(null)
const adjustForm = ref<{ type: 'in' | 'out'; quantity: number; remarks: string }>({
  type: 'in',
  quantity: 1,
  remarks: ''
})

// 出入库流水弹窗
const txnVisible = ref(false)
const txnLoading = ref(false)
const txnList = ref<any[]>([])
const txnMaterial = ref<Material | null>(null)

const sourceLabels: Record<string, string> = {
  picking: '工单领料',
  backflush: '完工倒冲',
  production_in: '成品入库',
  adjustment: '手动调整'
}

const openAdjust = (record: Material) => {
  adjustMaterial.value = record
  adjustForm.value = { type: 'in', quantity: 1, remarks: '' }
  adjustVisible.value = true
}

const submitAdjust = async () => {
  if (!adjustMaterial.value || !(adjustForm.value.quantity > 0)) {
    message.warning('请输入有效的调整数量')
    return
  }
  adjustLoading.value = true
  try {
    const res = await adjustMaterialStock(adjustMaterial.value._id, {
      type: adjustForm.value.type,
      quantity: adjustForm.value.quantity,
      remarks: adjustForm.value.remarks
    })
    message.success(res.message || '库存调整成功')
    adjustVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to adjust stock:', error)
  } finally {
    adjustLoading.value = false
  }
}

const openTransactions = async (record: Material) => {
  txnMaterial.value = record
  txnVisible.value = true
  txnLoading.value = true
  try {
    const res = await getMaterialTransactions(record._id, { pageSize: 50 })
    txnList.value = res.data.list
  } catch (error) {
    console.error('Failed to fetch transactions:', error)
  } finally {
    txnLoading.value = false
  }
}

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
    width: 220,
    fixed: 'right' as const,
    customRender: ({ record }: { record: Material }) => {
      const actions: any[] = [
        h('a', { onClick: () => openTransactions(record), style: { cursor: 'pointer' } }, '流水')
      ]
      if (authStore.hasRole(['admin', 'manager'])) {
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', { onClick: () => openAdjust(record), style: { cursor: 'pointer' } }, '库存调整'))
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑'))
        actions.push(h('a-divider', { type: 'vertical' }))
        actions.push(h('a', {
          onClick: () => handleDelete(record._id),
          style: { cursor: 'pointer', color: '#ff4d4f' }
        }, '删除'))
      }
      return h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, actions)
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
        <a-button
          v-if="authStore.hasRole(['admin', 'manager'])"
          type="primary"
          @click="handleAdd"
        >
          <PlusOutlined />
          新建物料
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
              <span v-if="isEdit" style="color: rgba(0,0,0,0.45); font-size: 12px;">库存变动请使用"库存调整"，以保留出入库流水</span>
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
      v-model:open="adjustVisible"
      title="库存调整"
      :width="480"
      :confirm-loading="adjustLoading"
      @ok="submitAdjust"
      @cancel="adjustVisible = false"
    >
      <a-form layout="vertical">
        <a-form-item label="物料">
          <span>{{ adjustMaterial?.materialCode }} - {{ adjustMaterial?.materialName }}（当前库存 {{ adjustMaterial?.currentStock }} {{ adjustMaterial?.unit }}）</span>
        </a-form-item>
        <a-form-item label="调整类型">
          <a-radio-group v-model:value="adjustForm.type">
            <a-radio-button value="in">入库(+)</a-radio-button>
            <a-radio-button value="out">出库(-)</a-radio-button>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="数量">
          <a-input-number v-model:value="adjustForm.quantity" :min="0.01" style="width: 100%;" />
        </a-form-item>
        <a-form-item label="备注">
          <a-textarea v-model:value="adjustForm.remarks" :rows="2" placeholder="调整原因，如盘盈/盘亏" />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="txnVisible"
      :title="`出入库流水 - ${txnMaterial?.materialName || ''}`"
      :width="800"
      :footer="null"
    >
      <a-table
        :loading="txnLoading"
        :columns="[
          {
            title: '时间',
            dataIndex: 'createdAt',
            key: 'createdAt',
            customRender: ({ value }: { value: string }) => value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '-'
          },
          {
            title: '类型',
            dataIndex: 'type',
            key: 'type',
            customRender: ({ value }: { value: string }) => h('a-tag', { color: value === 'in' ? 'success' : 'error' }, { default: () => value === 'in' ? '入库' : '出库' })
          },
          {
            title: '业务来源',
            dataIndex: 'source',
            key: 'source',
            customRender: ({ value }: { value: string }) => sourceLabels[value] || value
          },
          { title: '数量', dataIndex: 'quantity', key: 'quantity' },
          { title: '变动前', dataIndex: 'stockBefore', key: 'stockBefore' },
          { title: '变动后', dataIndex: 'stockAfter', key: 'stockAfter' },
          { title: '关联单据', dataIndex: 'refNo', key: 'refNo', customRender: ({ value }: { value: string }) => value || '-' }
        ]"
        :data-source="txnList"
        :pagination="false"
        row-key="_id"
        size="small"
      />
    </a-modal>
  </div>
</template>
