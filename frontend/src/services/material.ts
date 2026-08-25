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

// 库存手动调整（走出入库流水）
export const adjustMaterialStock = (
  id: string,
  data: { type: 'in' | 'out'; quantity: number; remarks?: string }
): Promise<ApiResponse<Material>> => {
  return request.post(`/materials/${id}/adjust`, data)
}

// 单物料出入库流水
export const getMaterialTransactions = (
  id: string,
  params?: { page?: number; pageSize?: number }
): Promise<ApiResponse<PaginatedResponse<any>>> => {
  return request.get(`/materials/${id}/transactions`, { params })
}

// 全部出入库流水
export const getStockTransactions = (
  params?: { page?: number; pageSize?: number; type?: string; source?: string }
): Promise<ApiResponse<PaginatedResponse<any>>> => {
  return request.get('/stock-transactions', { params })
}
