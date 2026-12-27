import { useEffect, useState } from 'react'
import { LoaderCircle, ReceiptText, X } from 'lucide-react'
import { ApiError } from '../lib/api'
import { cancelOrder, listOrders } from '../lib/orders'
import type { OrderStatus, TrackedOrder } from '../types'

interface OrderHistoryPanelProps {
  onClose: () => void
  onTrack: (orderId: string) => void
  onUnauthorized: () => void
}

const statusLabels: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled'
}

const statusClasses: Record<OrderStatus, string> = {
  PLACED: 'bg-orange-100 text-brand',
  ACCEPTED: 'bg-orange-100 text-brand',
  PREPARING: 'bg-amber-100 text-amber-800',
  OUT_FOR_DELIVERY: 'bg-blue-100 text-blue-700',
  DELIVERED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-red-100 text-red-700'
}

export default function OrderHistoryPanel({
  onClose,
  onTrack,
  onUnauthorized
}: OrderHistoryPanelProps) {
  const [orders, setOrders] = useState<TrackedOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [cancellingId, setCancellingId] =
    useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const rows = await listOrders()

        if (!active) return

        setOrders(rows)
      } catch (err) {
        if (!active) return

        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized()
          return
        }

        setError(
          err instanceof Error
            ? err.message
            : 'Could not load orders'
        )
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [onUnauthorized])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  async function handleCancel(orderId: string) {
    if (cancellingId) return

    setCancellingId(orderId)
    setError('')

    try {
      await cancelOrder(orderId)

      setOrders(previous =>
        previous.map(order =>
          order.id === orderId
            ? { ...order, status: 'CANCELLED' }
            : order
        )
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }

      setError(
        err instanceof Error
          ? err.message
          : 'Could not cancel order'
      )
    } finally {
      setCancellingId(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Order history"
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
      >
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ReceiptText size={22} className="text-brand" />
            <h2 className="text-2xl font-bold">
              Your orders
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close order history"
            className="rounded-lg p-2 hover:bg-stone-100"
          >
            <X size={20} />
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-muted">
            <LoaderCircle size={20} className="animate-spin" />
            Loading orders...
          </div>
        ) : orders.length === 0 ? (
          <div className="py-12 text-center">
            <ReceiptText
              size={40}
              className="mx-auto text-stone-300"
            />
            <p className="mt-4 font-medium">
              No orders yet
            </p>
            <p className="mt-1 text-sm text-muted">
              Orders you place with Genie will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map(order => {
              const canCancel =
                order.status === 'PLACED' ||
                order.status === 'ACCEPTED'

              return (
                <article
                  key={order.id}
                  className="rounded-2xl border border-border p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">
                        {order.restaurant.name}
                      </h3>
                      <p className="mt-1 text-xs text-muted">
                        {new Date(order.placedAt).toLocaleString()}
                      </p>
                    </div>

                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClasses[order.status]}`}
                    >
                      {statusLabels[order.status]}
                    </span>
                  </div>

                  <p className="mt-3 text-sm text-muted">
                    {order.items
                      .map(item => `${item.quantity} × ${item.dishName}`)
                      .join(', ')}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <span className="font-bold">
                      ₹{order.total}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onTrack(order.id)
                          onClose()
                        }}
                        className="rounded-xl border border-border px-3 py-2 text-sm font-medium hover:bg-stone-50"
                      >
                        Track
                      </button>

                      {canCancel && (
                        <button
                          type="button"
                          disabled={cancellingId === order.id}
                          onClick={() => void handleCancel(order.id)}
                          className="rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          {cancellingId === order.id
                            ? 'Cancelling...'
                            : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
      </section>
    </div>
  )
}
