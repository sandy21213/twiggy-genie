import { useEffect, useState } from 'react'
import {Bike,CheckCircle2,ChefHat,Clock,LoaderCircle,PackageCheck,X,XCircle} from 'lucide-react'
import { ApiError } from '../lib/api'
import { cancelOrder, getOrder } from '../lib/orders'
import type { OrderStatus, TrackedOrder } from '../types'

interface OrderTrackerProps {
  orderId: string
  onClose: () => void
  onUnauthorized: () => void
}

const POLL_INTERVAL_MS = 5000

const STEPS: {
  status: Exclude<OrderStatus, 'CANCELLED'>
  label: string
  icon: typeof Clock
}[] = [
  { status: 'PLACED', label: 'Placed', icon: Clock },
  { status: 'ACCEPTED', label: 'Accepted', icon: CheckCircle2 },
  { status: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'On the way', icon: Bike },
  { status: 'DELIVERED', label: 'Delivered', icon: PackageCheck }
]

const TERMINAL_STATUSES: OrderStatus[] = [
  'DELIVERED',
  'CANCELLED'
]

export default function OrderTracker({
  orderId,
  onClose,
  onUnauthorized
}: OrderTrackerProps) {
  const [order, setOrder] =
    useState<TrackedOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setInterval> | undefined

    async function fetchStatus() {
      try {
        const latest = await getOrder(orderId)

        if (!active) return

        setOrder(latest)
        setError('')

        if (
          TERMINAL_STATUSES.includes(latest.status) &&
          timer
        ) {
          clearInterval(timer)
          timer = undefined
        }
      } catch (err) {
        if (!active) return

        if (err instanceof ApiError && err.status === 401) {
          if (timer) clearInterval(timer)
          onUnauthorized()
          return
        }

        setError(
          err instanceof Error
            ? err.message
            : 'Could not refresh order status'
        )
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    void fetchStatus()

    timer = setInterval(() => {
      void fetchStatus()
    }, POLL_INTERVAL_MS)

    return () => {
      active = false
      if (timer) clearInterval(timer)
    }
  }, [orderId, onUnauthorized])

  async function handleCancel() {
    if (!order || cancelling) return

    setCancelling(true)
    setError('')

    try {
      await cancelOrder(order.id)
      const latest = await getOrder(order.id)
      setOrder(latest)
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
      setCancelling(false)
    }
  }

  const canCancel =
    order?.status === 'PLACED' ||
    order?.status === 'ACCEPTED'

  const isCancelled = order?.status === 'CANCELLED'

  const currentIndex = order
    ? STEPS.findIndex(step => step.status === order.status)
    : -1

  return (
    <section
      aria-label="Live order tracking"
      aria-live="polite"
      className="mb-6 rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-brand">
            Live order tracking
          </p>

          <h2 className="mt-1 text-xl font-bold">
            {order?.restaurant.name ?? 'Loading order...'}
          </h2>

          <p className="mt-1 font-mono text-xs text-muted">
            Order ID: {orderId}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Hide order tracker"
          className="rounded-lg p-2 hover:bg-stone-100"
        >
          <X size={18} />
        </button>
      </div>

      {loading && !order ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted">
          <LoaderCircle size={18} className="animate-spin" />
          Fetching latest status...
        </div>
      ) : isCancelled ? (
        <div className="mt-5 flex items-center gap-3 rounded-xl bg-red-50 p-4 text-red-700">
          <XCircle size={22} />
          <div>
            <p className="font-semibold">Order cancelled</p>
            <p className="text-sm">
              This order was cancelled and will not be delivered.
            </p>
          </div>
        </div>
      ) : (
        <ol className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STEPS.map((step, index) => {
            const Icon = step.icon
            const reached = index <= currentIndex
            const current = index === currentIndex

            return (
              <li
                key={step.status}
                aria-current={current ? 'step' : undefined}
                className={
                  reached
                    ? 'flex flex-col items-center rounded-xl border border-brand bg-orange-50 p-3 text-center text-brand'
                    : 'flex flex-col items-center rounded-xl border border-border p-3 text-center text-muted'
                }
              >
                <Icon size={20} />
                <span className="mt-2 text-xs font-semibold">
                  {step.label}
                </span>
              </li>
            )
          })}
        </ol>
      )}

      {order && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4 text-sm">
          <div>
            <p className="text-muted">
              {order.items
                .map(item => `${item.quantity} × ${item.dishName}`)
                .join(', ')}
            </p>
            <p className="mt-1 font-semibold">
              Total: ₹{order.total} · Delivering to {order.address}
            </p>
          </div>

          {canCancel && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancel()}
              className="rounded-xl border border-red-200 px-4 py-2 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              {cancelling ? 'Cancelling...' : 'Cancel order'}
            </button>
          )}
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
  )
}