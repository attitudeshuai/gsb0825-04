import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, InventoryTransaction, Material } from '@/types'

export interface TransactionQuery {
  page?: number
  pageSize?: number
  materialId?: string
  type?: string
  sourceType?: string
  keyword?: string
}

export const getInventoryTransactions = (params?: TransactionQuery): Promise<ApiResponse<PaginatedResponse<InventoryTransaction>>> => {
  return request.get('/inventory/transactions', { params })
}

export const adjustStock = (data: {
  materialId: string
  type: 'in' | 'out'
  quantity: number
  remarks?: string
}): Promise<ApiResponse<{ material: Material; transaction: InventoryTransaction }>> => {
  return request.post('/inventory/adjust', data)
}
