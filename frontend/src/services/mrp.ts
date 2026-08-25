import request from '@/utils/request'
import type { ApiResponse } from '@/types'

export const calculateMrp = (productionOrderId: string): Promise<ApiResponse<any>> => {
  return request.post('/mrp/calculate', { productionOrderId })
}

export const calculateBatchMrp = (status: string = 'pending'): Promise<ApiResponse<any>> => {
  return request.post('/mrp/calculate-batch', { status })
}

export const applyMrp = (productionOrderId: string): Promise<ApiResponse<any>> => {
  return request.post('/mrp/apply', { productionOrderId })
}
