export interface User {
  _id: string
  username: string
  name: string
  email: string
  role: 'admin' | 'manager' | 'operator'
  department: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

export interface SalesOrderItem {
  productCode: string
  productName: string
  quantity: number
  unitPrice: number
  deliveryDate: string
  remarks?: string
}

export interface SalesOrder {
  _id: string
  orderNo: string
  customerName: string
  customerContact?: string
  customerPhone?: string
  items: SalesOrderItem[]
  totalAmount: number
  status: 'draft' | 'confirmed' | 'in_production' | 'completed' | 'cancelled'
  orderDate: string
  expectedDeliveryDate?: string
  actualDeliveryDate?: string
  createdBy: string | User
  remarks?: string
  createdAt: string
  updatedAt: string
}

export interface MaterialRequirement {
  materialId: string | Material
  materialCode: string
  materialName: string
  requiredQuantity: number
  allocatedQuantity: number
  unit: string
}

export interface InventoryTransaction {
  _id: string
  transactionNo: string
  materialId: string
  materialCode: string
  materialName: string
  type: 'inbound' | 'outbound'
  quantity: number
  unit: string
  balanceAfter: number
  reason: 'purchase_in' | 'production_out' | 'production_in' | 'manual_adjust' | 'picking' | 'sales_out' | 'other'
  productionOrderId?: string
  productionOrderNo?: string
  salesOrderId?: string
  salesOrderNo?: string
  remarks?: string
  createdBy: string | User
  createdAt: string
  updatedAt: string
}

export interface ProductionOrder {
  _id: string
  orderNo: string
  salesOrderId?: string
  salesOrderNo?: string
  productCode: string
  productName: string
  quantity: number
  unit: string
  status: 'pending' | 'ready' | 'in_production' | 'paused' | 'completed' | 'cancelled'
  priority: 'low' | 'medium' | 'high' | 'urgent'
  plannedStartDate?: string
  plannedEndDate?: string
  actualStartDate?: string
  actualEndDate?: string
  workshop?: string
  productionLine?: string
  materialRequirements: MaterialRequirement[]
  completedQuantity: number
  createdBy: string | User
  remarks?: string
  createdAt: string
  updatedAt: string
}

export interface Material {
  _id: string
  materialCode: string
  materialName: string
  category: 'raw_material' | 'semi_finished' | 'finished' | 'packaging' | 'auxiliary'
  unit: string
  spec?: string
  currentStock: number
  safetyStock: number
  unitPrice: number
  supplier?: string
  status: 'active' | 'inactive'
  remarks?: string
  createdAt: string
  updatedAt: string
}

export interface BomItem {
  materialId: string
  materialCode: string
  materialName: string
  quantity: number
  unit: string
  remarks?: string
}

export interface Bom {
  _id: string
  productCode: string
  productName: string
  version: string
  items: BomItem[]
  status: 'draft' | 'active' | 'obsolete'
  createdBy: string | User
  remarks?: string
  createdAt: string
  updatedAt: string
}

export interface ApiResponse<T = any> {
  success: boolean
  data: T
  message?: string
}

export interface PaginatedResponse<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export interface LoginForm {
  username: string
  password: string
}

export interface LoginResponse {
  token: string
  user: User
}
