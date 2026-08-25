<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import dayjs from 'dayjs'
import { getBoms, getBom, createBom, updateBom, deleteBom } from '@/services/bom'
import { getAllMaterials } from '@/services/material'
import type { Bom, BomItem, Material } from '@/types'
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
const dataSource = ref<Bom[]>([])
const currentBom = ref<Bom | null>(null)
const materialList = ref<Material[]>([])

const formRef = ref()
const formData = ref({
  productCode: '',
  productName: '',
  version: '1.0',
  items: [{ materialId: '', materialCode: '', materialName: '', quantity: 1, unit: '' }] as BomItem[],
  status: 'active',
  remarks: ''
})

const statusLabels: Record<string, string> = {
  draft: '草稿',
  active: '生效',
  obsolete: '废弃'
}

const columns = [
  { title: '产品编码', dataIndex: 'productCode', key: 'productCode', width: 130 },
  { title: '产品名称', dataIndex: 'productName', key: 'productName', width: 150 },
  { title: '版本', dataIndex: 'version', key: 'version', width: 100 },
  { title: '物料数量', dataIndex: 'items', key: 'items', width: 100, customRender: ({ value }: { value: any[] }) => value?.length || 0 },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 100,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', {
        color: value === 'active' ? 'success' : value === 'obsolete' ? 'error' : 'default'
      }, { default: () => statusLabels[value] })
  },
  {
    title: '创建时间',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 150,
    customRender: ({ value }: { value: string }) => dayjs(value).format('YYYY-MM-DD HH:mm')
  },
  {
    title: '操作',
    key: 'action',
    width: 200,
    fixed: 'right' as const,
    customRender: ({ record }: { record: Bom }) => {
      const actions = [
        h('a', { onClick: () => viewDetail(record._id), style: { cursor: 'pointer' } }, '详情'),
        h('a-divider', { type: 'vertical' })
      ]
      
      if (authStore.hasRole(['admin', 'manager'])) {
        actions.push(
          h('a', { onClick: () => handleEdit(record), style: { cursor: 'pointer' } }, '编辑'),
          h('a-divider', { type: 'vertical' }),
          h('a', {
            onClick: () => handleDelete(record._id),
            style: { cursor: 'pointer', color: '#ff4d4f' }
          }, '删除')
        )
      }
      
      return h('div', { style: { display: 'flex', gap: '8px' } }, actions)
    }
  }
]

const fetchMaterials = async () => {
  try {
    const response = await getAllMaterials()
    materialList.value = response.data
  } catch (error) {
    console.error('Failed to fetch materials:', error)
  }
}

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getBoms(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch boms:', error)
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  isEdit.value = false
  currentId.value = ''
  formData.value = {
    productCode: '',
    productName: '',
    version: '1.0',
    items: [{ materialId: '', materialCode: '', materialName: '', quantity: 1, unit: '' }],
    status: 'active',
    remarks: ''
  }
  modalVisible.value = true
}

const handleEdit = async (record: Bom) => {
  isEdit.value = true
  currentId.value = record._id
  formData.value = {
    productCode: record.productCode,
    productName: record.productName,
    version: record.version,
    items: [...record.items],
    status: record.status,
    remarks: record.remarks || ''
  }
  modalVisible.value = true
}

const viewDetail = async (id: string) => {
  try {
    const response = await getBom(id)
    currentBom.value = response.data
    detailVisible.value = true
  } catch (error) {
    console.error('Failed to fetch bom detail:', error)
  }
}

const handleDelete = (id: string) => {
  Modal.confirm({
    title: '确认删除',
    content: '确定要删除这条BOM吗？',
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteBom(id)
        message.success('删除成功')
        fetchData()
      } catch (error) {
        console.error('Failed to delete bom:', error)
      }
    }
  })
}

const handleMaterialChange = (index: number, materialId: string) => {
  const material = materialList.value.find(m => m._id === materialId)
  if (material) {
    formData.value.items[index].materialId = material._id
    formData.value.items[index].materialCode = material.materialCode
    formData.value.items[index].materialName = material.materialName
    formData.value.items[index].unit = material.unit
  }
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
    modalLoading.value = true
    
    if (isEdit.value) {
      await updateBom(currentId.value, formData.value)
      message.success('更新成功')
    } else {
      await createBom(formData.value)
      message.success('创建成功')
    }
    
    modalVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to save bom:', error)
  } finally {
    modalLoading.value = false
  }
}

const addItem = () => {
  formData.value.items.push({ materialId: '', materialCode: '', materialName: '', quantity: 1, unit: '' })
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
  fetchMaterials()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">BOM管理</div>
    </div>
    
    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="搜索产品编码/名称"
            style="width: 200px;"
            allow-clear
            @search="handleSearch"
          />
          <a-select
            v-model:value="queryParams.status"
            placeholder="状态"
            style="width: 120px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option value="draft">草稿</a-select-option>
            <a-select-option value="active">生效</a-select-option>
            <a-select-option value="obsolete">废弃</a-select-option>
          </a-select>
          <a-button @click="handleReset">重置</a-button>
        </div>
        <a-button
          v-if="authStore.hasRole(['admin', 'manager'])"
          type="primary"
          @click="handleAdd"
        >
          <PlusOutlined />
          新建BOM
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
      :title="isEdit ? '编辑BOM' : '新建BOM'"
      :width="800"
      :confirm-loading="modalLoading"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
      class="form-modal"
    >
      <a-form ref="formRef" :model="formData" layout="vertical">
        <a-row :gutter="16">
          <a-col :span="8">
            <a-form-item label="产品编码" name="productCode" :rules="[{ required: true, message: '请输入产品编码' }]">
              <a-input v-model:value="formData.productCode" placeholder="产品编码" :disabled="isEdit" />
            </a-form-item>
          </a-col>
          <a-col :span="8">
            <a-form-item label="产品名称" name="productName" :rules="[{ required: true, message: '请输入产品名称' }]">
              <a-input v-model:value="formData.productName" placeholder="产品名称" />
            </a-form-item>
          </a-col>
          <a-col :span="4">
            <a-form-item label="版本">
              <a-input v-model:value="formData.version" placeholder="1.0" />
            </a-form-item>
          </a-col>
          <a-col :span="4">
            <a-form-item label="状态">
              <a-select v-model:value="formData.status" style="width: 100%;">
                <a-select-option value="draft">草稿</a-select-option>
                <a-select-option value="active">生效</a-select-option>
                <a-select-option value="obsolete">废弃</a-select-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
        
        <a-divider orientation="left">物料清单</a-divider>
        
        <div v-for="(item, index) in formData.items" :key="index" style="margin-bottom: 12px;">
          <a-row :gutter="8" align="middle">
            <a-col :span="9">
              <a-form-item :label="index === 0 ? '物料' : ''" style="margin-bottom: 0;">
                <a-select
                  v-model:value="item.materialId"
                  placeholder="选择物料"
                  style="width: 100%;"
                  show-search
                  :filter-option="(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  "
                  @change="(val) => handleMaterialChange(index, val)"
                >
                  <a-select-option
                    v-for="mat in materialList"
                    :key="mat._id"
                    :value="mat._id"
                    :label="`${mat.materialCode} - ${mat.materialName}`"
                  >
                    {{ mat.materialCode }} - {{ mat.materialName }}
                  </a-select-option>
                </a-select>
              </a-form-item>
            </a-col>
            <a-col :span="4">
              <a-form-item :label="index === 0 ? '用量' : ''" style="margin-bottom: 0;">
                <a-input-number v-model:value="item.quantity" :min="0.001" :precision="3" style="width: 100%;" />
              </a-form-item>
            </a-col>
            <a-col :span="3">
              <a-form-item :label="index === 0 ? '单位' : ''" style="margin-bottom: 0;">
                <a-input v-model:value="item.unit" disabled />
              </a-form-item>
            </a-col>
            <a-col :span="6">
              <a-form-item :label="index === 0 ? '备注' : ''" style="margin-bottom: 0;">
                <a-input v-model:value="item.remarks" placeholder="备注" />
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
          <PlusOutlined /> 添加物料
        </a-button>
        
        <a-form-item label="备注">
          <a-textarea v-model:value="formData.remarks" :rows="2" placeholder="请输入备注" />
        </a-form-item>
      </a-form>
    </a-modal>
    
    <a-modal
      v-model:open="detailVisible"
      title="BOM详情"
      :width="800"
      :footer="null"
    >
      <div v-if="currentBom">
        <a-descriptions :column="3" bordered size="small">
          <a-descriptions-item label="产品编码">{{ currentBom.productCode }}</a-descriptions-item>
          <a-descriptions-item label="产品名称">{{ currentBom.productName }}</a-descriptions-item>
          <a-descriptions-item label="版本">{{ currentBom.version }}</a-descriptions-item>
          <a-descriptions-item label="状态">
            <a-tag :color="currentBom.status === 'active' ? 'success' : 'default'">
              {{ statusLabels[currentBom.status] }}
            </a-tag>
          </a-descriptions-item>
          <a-descriptions-item label="物料数量">{{ currentBom.items?.length || 0 }}</a-descriptions-item>
          <a-descriptions-item label="创建时间">{{ dayjs(currentBom.createdAt).format('YYYY-MM-DD HH:mm') }}</a-descriptions-item>
        </a-descriptions>
        
        <a-divider orientation="left">物料清单</a-divider>
        
        <a-table
          :columns="[
            { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
            { title: '物料名称', dataIndex: 'materialName', key: 'materialName' },
            { title: '用量', dataIndex: 'quantity', key: 'quantity', width: 100 },
            { title: '单位', dataIndex: 'unit', key: 'unit', width: 80 },
            { title: '备注', dataIndex: 'remarks', key: 'remarks' }
          ]"
          :data-source="currentBom.items"
          :pagination="false"
          size="small"
        />
      </div>
    </a-modal>
  </div>
</template>
