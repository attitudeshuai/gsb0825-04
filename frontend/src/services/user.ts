import request from '@/utils/request'
import type { ApiResponse, PaginatedResponse, User } from '@/types'

export interface UserQuery {
  page?: number
  pageSize?: number
  keyword?: string
}

export const getUsers = (params?: UserQuery): Promise<ApiResponse<PaginatedResponse<User>>> => {
  return request.get('/users', { params })
}

export const getUser = (id: string): Promise<ApiResponse<User>> => {
  return request.get(`/users/${id}`)
}

export const createUser = (data: Partial<User>): Promise<ApiResponse<User>> => {
  return request.post('/users', data)
}

export const updateUser = (id: string, data: Partial<User>): Promise<ApiResponse<User>> => {
  return request.put(`/users/${id}`, data)
}

export const deleteUser = (id: string): Promise<ApiResponse<void>> => {
  return request.delete(`/users/${id}`)
}
