<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { useRoute } from 'vue-router'
import dayjs from 'dayjs'
import { getStockTransactions } from '@/services/stockTransaction'
import type { StockTransaction } from '@/types'

const route = useRoute()
const loading = ref(false)

const queryParams = ref({
  keyword: '',
  type: '',
  bizType: '',
  page: 1,
  pageSize: 10
})

const total = ref(0)
const dataSource = ref<StockTransaction[]>([])

const bizTypeOptions = [
  '期初库存',
  '采购入库',
  '生产领料',
  '领料退库',
  '完工入库',
  '完工倒冲',
  '库存调整',
  '其他入库',
  '其他出库'
]

const columns = [
  { title: '流水号', dataIndex: 'transactionNo', key: 'transactionNo', width: 200 },
  {
    title: '时间',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 160,
    customRender: ({ value }: { value: string }) => value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '-'
  },
  { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 110 },
  { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 140 },
  {
    title: '类型',
    dataIndex: 'type',
    key: 'type',
    width: 80,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', { color: value === 'inbound' ? 'success' : 'error' },
        { default: () => value === 'inbound' ? '入库' : '出库' })
  },
  { title: '业务类型', dataIndex: 'bizType', key: 'bizType', width: 100 },
  {
    title: '数量',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 110,
    customRender: ({ record }: { record: StockTransaction }) =>
      h('span', {
        style: {
          color: record.type === 'inbound' ? '#52c41a' : '#ff4d4f',
          fontWeight: 600
        }
      }, `${record.type === 'inbound' ? '+' : '-'}${record.quantity} ${record.unit || ''}`)
  },
  { title: '结存', dataIndex: 'balanceAfter', key: 'balanceAfter', width: 100 },
  { title: '关联单号', dataIndex: 'refNo', key: 'refNo', width: 150, customRender: ({ value }: { value: string }) => value || '-' },
  {
    title: '操作人',
    key: 'operator',
    width: 100,
    customRender: ({ record }: { record: any }) =>
      typeof record.operator === 'object' && record.operator ? record.operator.name : '-'
  },
  { title: '备注', dataIndex: 'remarks', key: 'remarks' }
]

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getStockTransactions(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch stock transactions:', error)
  } finally {
    loading.value = false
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
    type: '',
    bizType: '',
    page: 1,
    pageSize: 10
  }
  fetchData()
}

onMounted(() => {
  if (route.query.keyword) {
    queryParams.value.keyword = String(route.query.keyword)
  }
  fetchData()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">出入库流水</div>
    </div>

    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.keyword"
            placeholder="物料编码/名称/流水号/关联单号"
            style="width: 240px;"
            allow-clear
            @search="handleSearch"
          />
          <a-select
            v-model:value="queryParams.type"
            placeholder="出入库类型"
            style="width: 120px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option value="inbound">入库</a-select-option>
            <a-select-option value="outbound">出库</a-select-option>
          </a-select>
          <a-select
            v-model:value="queryParams.bizType"
            placeholder="业务类型"
            style="width: 130px;"
            allow-clear
            @change="handleSearch"
          >
            <a-select-option v-for="opt in bizTypeOptions" :key="opt" :value="opt">
              {{ opt }}
            </a-select-option>
          </a-select>
          <a-button @click="handleReset">重置</a-button>
        </div>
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
  </div>
</template>
