import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, SalesOrder } from '@/types'

export interface SalesOrderQuery {
  page?: number
  pageSize?: number
  keyword?: string
  status?: string
}

export const getSalesOrders = (params?: SalesOrderQuery): Promise<ApiResponse<PaginatedResponse<SalesOrder>>> => {
  return request.get('/sales-orders', { params })
}

export const getSalesOrder = (id: string): Promise<ApiResponse<SalesOrder>> => {
  return request.get(`/sales-orders/${id}`)
}

export const createSalesOrder = (data: Partial<SalesOrder>): Promise<ApiResponse<SalesOrder>> => {
  return request.post('/sales-orders', data)
}

export const updateSalesOrder = (id: string, data: Partial<SalesOrder>): Promise<ApiResponse<SalesOrder>> => {
  return request.put(`/sales-orders/${id}`, data)
}

export const deleteSalesOrder = (id: string): Promise<ApiResponse<void>> => {
  return request.delete(`/sales-orders/${id}`)
}

export const updateSalesOrderStatus = (id: string, status: string): Promise<ApiResponse<SalesOrder>> => {
  return request.patch(`/sales-orders/${id}/status`, { status })
}
