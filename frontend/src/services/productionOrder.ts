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

// 工单领料：可选 items 指定本次领用量，不传则领满剩余需求
export const pickProductionOrder = (
  id: string,
  items?: { materialId: string; quantity: number }[]
): Promise<ApiResponse<ProductionOrder>> => {
  return request.post(`/production-orders/${id}/pick`, items ? { items } : {})
}

// 工单完工结案：可选 completedQuantity 指定完成数量
export const completeProductionOrder = (
  id: string,
  completedQuantity?: number
): Promise<ApiResponse<ProductionOrder>> => {
  return request.post(`/production-orders/${id}/complete`, completedQuantity != null ? { completedQuantity } : {})
}

export const getProductionOrderStats = (): Promise<ApiResponse<any[]>> => {
  return request.get('/production-orders/stats/summary')
}
