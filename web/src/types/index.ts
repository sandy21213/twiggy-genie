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
  lat?: number | null
  lng?: number | null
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
export interface DeliveryProfile {
    city: string
    address: string
    diet: Diet
    allergens: string[]
    budget: number
    lat?: number
    lng?: number
  }
  
export interface Credentials {
    email: string
    password: string
}
  
export interface SignupRequest extends Credentials {
    profile: DeliveryProfile
}
  
export interface AuthResponse {
    token: string
}