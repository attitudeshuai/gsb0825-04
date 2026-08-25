import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, StockTransaction } from '@/types'

export interface StockTransactionQuery {
  page?: number
  pageSize?: number
  keyword?: string
  type?: string
  bizType?: string
  refNo?: string
}

export const getStockTransactions = (params?: StockTransactionQuery): Promise<ApiResponse<PaginatedResponse<StockTransaction>>> => {
  return request.get('/stock-transactions', { params })
}
