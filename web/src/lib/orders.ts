import { api } from './api'
import type {
  CancelOrderResponse,
  ListOrdersResponse,
  TrackOrderResponse
} from '../types'

export async function listOrders() {
  const response = await api<ListOrdersResponse>(
    '/orders'
  )

  return response.orders
}

export async function getOrder(orderId: string) {
  const response = await api<TrackOrderResponse>(
    `/orders/${encodeURIComponent(orderId)}`
  )

  return response.order
}

export async function cancelOrder(orderId: string) {
  return api<CancelOrderResponse>(
    `/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST'
    }
  )
}