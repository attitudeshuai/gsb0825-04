import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, ProductionOrder } from '@/types'

export interface ProductionOrderQuery {
  page?: number
  pageSize?: number
  keyword?: string
  status?: string
  priority?: string
}

export const getProductionOrders = (params?: ProductionOrderQuery): Promise<ApiResponse<PaginatedResponse<ProductionOrder>>> => {
  return request.get('/production-orders', { params })
}

export const getProductionOrder = (id: string): Promise<ApiResponse<ProductionOrder>> => {
  return request.get(`/production-orders/${id}`)
}

export const createProductionOrder = (data: Partial<ProductionOrder>): Promise<ApiResponse<ProductionOrder>> => {
  return request.post('/production-orders', data)
}

export const updateProductionOrder = (id: string, data: Partial<ProductionOrder>): Promise<ApiResponse<ProductionOrder>> => {
  return request.put(`/production-orders/${id}`, data)
}

export const deleteProductionOrder = (id: string): Promise<ApiResponse<void>> => {
  return request.delete(`/production-orders/${id}`)
}

export const updateProductionOrderStatus = (id: string, status: string): Promise<ApiResponse<ProductionOrder>> => {
  return request.patch(`/production-orders/${id}/status`, { status })
}

export const getProductionOrderStats = (): Promise<ApiResponse<any[]>> => {
  return request.get('/production-orders/stats/summary')
}

export interface IssueItem {
  materialId: string
  quantity: number
}

export const issueMaterials = (id: string, items?: IssueItem[]): Promise<ApiResponse<ProductionOrder>> => {
  return request.post(`/production-orders/${id}/issue`, { items })
}

export const completeProductionOrder = (id: string, quantity?: number): Promise<ApiResponse<ProductionOrder>> => {
  return request.post(`/production-orders/${id}/complete`, { quantity })
}
