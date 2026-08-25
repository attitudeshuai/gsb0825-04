<script setup lang="ts">
import { ref, onMounted, h } from 'vue'
import { message } from 'ant-design-vue'
import dayjs from 'dayjs'
import { getInventoryTransactions } from '@/services/inventoryTransaction'
import type { InventoryTransaction } from '@/types'

const loading = ref(false)
const dataSource = ref<InventoryTransaction[]>([])
const total = ref(0)

const queryParams = ref({
  materialCode: '',
  type: '',
  reason: '',
  productionOrderNo: '',
  startDate: '',
  endDate: '',
  page: 1,
  pageSize: 20
})

const typeOptions = [
  { label: '入库', value: 'inbound' },
  { label: '出库', value: 'outbound' }
]

const reasonLabels: Record<string, string> = {
  purchase_in: '采购入库',
  production_out: '生产领料出库',
  production_in: '生产入库',
  manual_adjust: '手动调整',
  picking: '工单领料',
  sales_out: '销售出库',
  other: '其他'
}

const columns = [
  { title: '流水号', dataIndex: 'transactionNo', key: 'transactionNo', width: 200 },
  {
    title: '类型',
    dataIndex: 'type',
    key: 'type',
    width: 80,
    customRender: ({ value }: { value: string }) =>
      h('a-tag', { color: value === 'inbound' ? 'success' : 'error' },
        { default: () => value === 'inbound' ? '入库' : '出库' })
  },
  { title: '物料编码', dataIndex: 'materialCode', key: 'materialCode', width: 120 },
  { title: '物料名称', dataIndex: 'materialName', key: 'materialName', width: 150 },
  {
    title: '数量',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 100,
    customRender: ({ record }: { record: InventoryTransaction }) =>
      h('span', {
        style: {
          color: record.type === 'inbound' ? '#52c41a' : '#ff4d4f',
          fontWeight: 500
        }
      }, `${record.type === 'inbound' ? '+' : '-'}${record.quantity} ${record.unit || ''}`)
  },
  {
    title: '变动后库存',
    dataIndex: 'balanceAfter',
    key: 'balanceAfter',
    width: 110
  },
  {
    title: '变动原因',
    dataIndex: 'reason',
    key: 'reason',
    width: 120,
    customRender: ({ value }: { value: string }) => reasonLabels[value] || value
  },
  { title: '关联工单', dataIndex: 'productionOrderNo', key: 'productionOrderNo', width: 150 },
  { title: '备注', dataIndex: 'remarks', key: 'remarks', ellipsis: true },
  {
    title: '操作人',
    key: 'createdByName',
    width: 100,
    customRender: ({ record }: { record: InventoryTransaction }) => {
      const u = record.createdBy as any
      return u?.name || '-'
    }
  },
  {
    title: '时间',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 160,
    customRender: ({ value }: { value: string }) => dayjs(value).format('YYYY-MM-DD HH:mm:ss')
  }
]

const fetchData = async () => {
  loading.value = true
  try {
    const response = await getInventoryTransactions(queryParams.value)
    dataSource.value = response.data.list
    total.value = response.data.total
  } catch (error) {
    console.error('Failed to fetch inventory transactions:', error)
  } finally {
    loading.value = false
  }
}

const handleSearch = () => {
  queryParams.value.page = 1
  fetchData()
}

const handleReset = () => {
  queryParams.value = {
    materialCode: '',
    type: '',
    reason: '',
    productionOrderNo: '',
    startDate: '',
    endDate: '',
    page: 1,
    pageSize: 20
  }
  fetchData()
}

const handleTableChange = (pagination: any) => {
  queryParams.value.page = pagination.current
  queryParams.value.pageSize = pagination.pageSize
  fetchData()
}

onMounted(() => {
  fetchData()
})
</script>

<template>
  <div class="page-container">
    <div class="page-header">
      <div class="page-title">库存出入库流水</div>
      <p style="color: rgba(0,0,0,0.45);">记录所有库存变动，包括领料、完工倒扣、手动调整等</p>
    </div>

    <div class="card" style="padding: 20px;">
      <div class="table-toolbar">
        <div class="table-search">
          <a-input
            v-model:value="queryParams.materialCode"
            placeholder="物料编码"
            style="width: 150px;"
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
            <a-select-option v-for="opt in typeOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </a-select-option>
          </a-select>
          <a-input
            v-model:value="queryParams.productionOrderNo"
            placeholder="关联工单号"
            style="width: 160px;"
            allow-clear
            @search="handleSearch"
          />
          <a-range-picker
            v-model:value="[queryParams.startDate, queryParams.endDate]"
            style="width: 260px;"
            value-format="YYYY-MM-DD"
            @change="handleSearch"
          />
          <a-button @click="handleReset">重置</a-button>
        </div>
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
        :scroll="{ x: 1500 }"
        @change="handleTableChange"
      />
    </div>
  </div>
</template>
