import request from '@/utils/request'
import type { ApiResponse } from '@/types'

export const calculateMrp = (productionOrderId: string): Promise<ApiResponse<any>> => {
  return request.post('/mrp/calculate', { productionOrderId })
}

export const calculateBatchMrp = (status: string = 'pending'): Promise<ApiResponse<any>> => {
  return request.post('/mrp/calculate-batch', { status })
}

// 将 MRP 结果写回工单，并把工单置为可投产
export const applyMrp = (productionOrderId: string): Promise<ApiResponse<any>> => {
  return request.post('/mrp/apply', { productionOrderId })
}
