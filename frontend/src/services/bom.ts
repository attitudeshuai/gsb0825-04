import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, Bom } from '@/types'

export interface BomQuery {
  page?: number
  pageSize?: number
  keyword?: string
  status?: string
}

export const getBoms = (params?: BomQuery): Promise<ApiResponse<PaginatedResponse<Bom>>> => {
  return request.get('/boms', { params })
}

export const getAllBoms = (): Promise<ApiResponse<Bom[]>> => {
  return request.get('/boms/all')
}

export const getBom = (id: string): Promise<ApiResponse<Bom>> => {
  return request.get(`/boms/${id}`)
}

export const getBomByProductCode = (productCode: string): Promise<ApiResponse<Bom>> => {
  return request.get(`/boms/product/${productCode}`)
}

export const createBom = (data: Partial<Bom>): Promise<ApiResponse<Bom>> => {
  return request.post('/boms', data)
}

export const updateBom = (id: string, data: Partial<Bom>): Promise<ApiResponse<Bom>> => {
  return request.put(`/boms/${id}`, data)
}

export const deleteBom = (id: string): Promise<ApiResponse<void>> => {
  return request.delete(`/boms/${id}`)
}
