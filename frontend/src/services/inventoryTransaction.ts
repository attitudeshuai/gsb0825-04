import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, InventoryTransaction } from '@/types'

export interface TransactionQuery {
  page?: number
  pageSize?: number
  materialCode?: string
  type?: string
  reason?: string
  productionOrderNo?: string
  startDate?: string
  endDate?: string
}

export const getInventoryTransactions = (params?: TransactionQuery): Promise<ApiResponse<PaginatedResponse<InventoryTransaction>>> => {
  return request.get('/inventory-transactions', { params })
}

export const getMaterialTransactions = (materialId: string, params?: { page?: number; pageSize?: number }): Promise<ApiResponse<PaginatedResponse<InventoryTransaction>>> => {
  return request.get(`/inventory-transactions/material/${materialId}`, { params })
}

export const getTransactionStats = (): Promise<ApiResponse<any[]>> => {
  return request.get('/inventory-transactions/stats/summary')
}
