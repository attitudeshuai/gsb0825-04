<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message, Modal } from 'ant-design-vue'
import dayjs from 'dayjs'
import { getUsers, getUser, createUser, updateUser, deleteUser } from '@/services/user'
import type { User } from '@/types'

const loading = ref(false)
const modalVisible = ref(false)
const modalLoading = ref(false)
const isEdit = ref(false)
const currentId = ref('')

const queryParams = ref({
  keyword: '',
  page: 1,
  pageSize: 10
})

const total = ref(0)
const dataSource = ref<User[]>([])

const formRef = ref()
const formData = ref({
  username: '',
  password: '',
  name: '',
  email: '',
  role: 'operator',
  department: '',
  status: 'active'
})

const roleOptions = [
  { label: '管理员', value: 'admin' },
  { label: '经理', value: 'manager' },
  { label: '操作员', value: 'operator' }
]

const roleLabels: Record<string, string> = {
  admin: '管理员',
  manager: '经理',
  operator: '操作员'
}

const columns = [
  { title: '用户名', dataIndex: 'username', key: 'username', width: 120 },
  { title: '姓名', dataIndex: 'name', key: 'name', width: 120 },
  { title: '邮箱', dataIndex: 'email', key: 'email', width: 200 },
  {
    title: '角色',
    dataIndex: 'role',
    key: 'role',
    width: 100,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', { color: value === 'admin' ? 'red' : value === 'manager' ? 'blue' : 'green' },
        { default: () => roleLabels[value] })
  },
  { title: '部门', dataIndex: 'department', key: 'department', width: 120 },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 100,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', { color: value === 'active' ? 'success' : 'error' },
        { default: () => value === 'active' ? '启用' : '禁用' })
  },
  {
    title: '创建时间',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 160,
    customRender: ({ value }: { value: string }) => dayjs(value).format('YYYY-MM-DD HH:mm')
  },
  {
    title: '操作',
    key: 'action',
    width: 150,
    fixed: 'right' as const,
    customRender: ({ record }: { record: User }) => h('div', { style: { display: 'flex', gap: '8px' } }, [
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
    const response = await getUsers(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch users:', error)
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  isEdit.value = false
  currentId.value = ''
  formData.value = {
    username: '',
    password: '',
    name: '',
    email: '',
    role: 'operator',
    department: '',
    status: 'active'
  }
  modalVisible.value = true
}

const handleEdit = async (record: User) => {
  isEdit.value = true
  currentId.value = record._id
  formData.value = {
    username: record.username,
    password: '',
    name: record.name,
    email: record.email,
    role: record.role,
    department: record.department,
    status: record.status
  }
  modalVisible.value = true
}

const handleDelete = (id: string) => {
  Modal.confirm({
    title: '确认删除',
    content: '确定要删除该用户吗？',
    okText: '确认',
    cancelText: '取消',
    onOk: async () => {
      try {
        await deleteUser(id)
        message.success('删除成功')
        fetchData()
      } catch (error) {
        console.error('Failed to delete user:', error)
      }
    }
  })
}

const handleSubmit = async () => {
  try {
    await formRef.value.validate()
    modalLoading.value = true
    
    if (isEdit.value) {
      await updateUser(currentId.value, formData.value)
      message.success('更新成功')
    } else {
      await createUser(formData.value)
      message.success('创建成功')
    }
    
    modalVisible.value = false
    fetchData()
  } catch (error) {
    console.error('Failed to save user:', error)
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
      <div class="page-title">用户管理</div>
    </div>
    
    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="搜索用户名/姓名/邮箱"
            style="width: 250px;"
            allow-clear
            @search="handleSearch"
          />
          <a-button @click="handleReset">重置</a-button>
        </div>
        <a-button type="primary" @click="handleAdd">
          <PlusOutlined />
          新建用户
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
      :title="isEdit ? '编辑用户' : '新建用户'"
      :width="500"
      :confirm-loading="modalLoading"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
      class="form-modal"
    >
      <a-form ref="formRef" :model="formData" layout="vertical">
        <a-form-item label="用户名" name="username" :rules="[{ required: true, message: '请输入用户名' }]">
          <a-input v-model:value="formData.username" placeholder="请输入用户名" :disabled="isEdit" />
        </a-form-item>
        
        <a-form-item
          label="密码"
          name="password"
          :rules="isEdit ? [] : [{ required: true, message: '请输入密码' }]"
        >
          <a-input-password 
            v-model:value="formData.password" 
            :placeholder="isEdit ? '留空则不修改密码' : '请输入密码'" 
          />
        </a-form-item>
        
        <a-form-item label="姓名" name="name" :rules="[{ required: true, message: '请输入姓名' }]">
          <a-input v-model:value="formData.name" placeholder="请输入姓名" />
        </a-form-item>
        
        <a-form-item
          label="邮箱"
          name="email"
          :rules="[
            { required: true, message: '请输入邮箱' },
            { type: 'email', message: '请输入有效的邮箱地址' }
          ]"
        >
          <a-input v-model:value="formData.email" placeholder="请输入邮箱" />
        </a-form-item>
        
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="角色" name="role" :rules="[{ required: true }]">
              <a-select v-model:value="formData.role" style="width: 100%;">
                <a-select-option v-for="opt in roleOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </a-select-option>
              </a-select>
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
        
        <a-form-item label="部门">
          <a-input v-model:value="formData.department" placeholder="请输入部门" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>
