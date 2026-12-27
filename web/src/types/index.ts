export type Diet =
  | 'veg'
  | 'jain'
  | 'eggetarian'
  | 'nonveg'

export interface Profile {
  id: string
  email: string | null
  city: string
  address: string | null
  diet: Diet
  allergens: string[]
  budget: number
}

export interface CartItem {
  dishId: string
  name: string
  price: number
  quantity: number
  subtotal: number
}

export interface Cart {
  restaurantId: string | null
  restaurantName: string | null
  items: CartItem[]
  totalItems: number
  total: number
  remainingBudget: number
  version: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  tools?: string[]
}

export interface Order {
  orderId: string
  status: string
  total: number
  placedAt: string
}