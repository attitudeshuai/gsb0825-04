import request from '@/utils/request'
import type { ApiResponse, LoginResponse, LoginForm, User } from '@/types'

export const login = (data: LoginForm): Promise<ApiResponse<LoginResponse>> => {
  return request.post('/auth/login', data)
}

export const getProfile = (): Promise<ApiResponse<User>> => {
  return request.get('/auth/profile')
}
