import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, Material } from '@/types'

export interface MaterialQuery {
  page?: number
  pageSize?: number
  keyword?: string
  category?: string
  status?: string
}

export const getMaterials = (params?: MaterialQuery): Promise<ApiResponse<PaginatedResponse<Material>>> => {
  return request.get('/materials', { params })
}

export const getAllMaterials = (): Promise<ApiResponse<Material[]>> => {
  return request.get('/materials/all')
}

export const getMaterial = (id: string): Promise<ApiResponse<Material>> => {
  return request.get(`/materials/${id}`)
}

export const createMaterial = (data: Partial<Material>): Promise<ApiResponse<Material>> => {
  return request.post('/materials', data)
}

export const updateMaterial = (id: string, data: Partial<Material>): Promise<ApiResponse<Material>> => {
  return request.put(`/materials/${id}`, data)
}

export const deleteMaterial = (id: string): Promise<ApiResponse<void>> => {
  return request.delete(`/materials/${id}`)
}

export const getLowStockMaterials = (): Promise<ApiResponse<Material[]>> => {
  return request.get('/materials/stats/low-stock')
}

export interface StockMovementData {
  quantity: number
  bizType?: string
  remarks?: string
}

export const stockIn = (id: string, data: StockMovementData): Promise<ApiResponse<any>> => {
  return request.post(`/materials/${id}/stock-in`, data)
}

export const stockOut = (id: string, data: StockMovementData): Promise<ApiResponse<any>> => {
  return request.post(`/materials/${id}/stock-out`, data)
}
