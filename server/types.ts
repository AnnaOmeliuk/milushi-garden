import type { Quality } from '../src/types/product.js'

export type ServerEnvironment = 'preview' | 'production' | 'development'

export type OrderItem = {
  slug: string
  quality: Quality
  quantity: number
}

export type OrderInput = {
  requestId: string
  name: string
  phone: string
  delivery: 'pickup' | 'lutsk'
  comment?: string
  website?: string
  items: OrderItem[]
}
