import { ShoppingBag,Plus,Minus,Trash2,LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { Cart } from '../types'
import { api } from '../lib/api'

interface CartPanelProps {
    cart: Cart | null
    onCartChange: () => Promise<void>
    disabled: boolean
}

export default function CartPanel({
  cart,
  onCartChange,
  disabled
}: CartPanelProps) {
    const [updating, setUpdating] =useState(false)

    const [error, setError] = useState('')
    async function updateQuantity(
        dishId: string,
        quantity: number
      ) {
        if (updating || disabled) {
          return
        }
      
        if (quantity < 1) {
          return
        }
      
        setUpdating(true)
        setError('')
      
        try {
          await api(
            `/cart/items/${encodeURIComponent(dishId)}`,
            {
              method: 'PATCH',
      
              body: JSON.stringify({
                quantity
              })
            }
          )
      
          await onCartChange()
      
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not update quantity'
          )
        } finally {
          setUpdating(false)
        }
    }
    async function removeItem(dishId: string) {
        if (updating || disabled) return
      
        setUpdating(true)
        setError('')
      
        try {
          await api(
            `/cart/items/${encodeURIComponent(dishId)}`,
            {
              method: 'DELETE'
            }
          )
      
          await onCartChange()
      
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not remove item'
          )
        } finally {
          setUpdating(false)
        }
    }
    async function clearCart() {
        if (updating || disabled) return
      
        setUpdating(true)
        setError('')
      
        try {
          await api('/cart', {
            method: 'DELETE'
          })
      
          await onCartChange()
      
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not clear cart'
          )
        } finally {
          setUpdating(false)
        }
    }
  return (
    <aside className="border-t border-border bg-white p-5 sm:p-6 lg:border-t-0 lg:border-l">

      <div className="flex items-center gap-3">

        <ShoppingBag
          size={22}
          className="text-brand"
        />

        <h2 className="text-xl font-bold">
          Your cart
        </h2>

        <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-semibold text-brand">
          {cart?.totalItems ?? 0}
        </span>

      </div>

      {!cart || cart.items.length === 0 ? (

        <div className="py-20 text-center">

          <ShoppingBag
            size={48}
            className="mx-auto text-stone-300"
          />

          <p className="mt-5 font-medium">
            Your cart is empty
          </p>

          <p className="mt-2 text-sm text-muted">
            Ask Genie to find something delicious.
          </p>

        </div>

      ) : (

        <div className="mt-6">

          <h3 className="font-semibold">
            {cart.restaurantName}
          </h3>

          <div className="mt-4 space-y-5">
          {cart.items.map(item => (
            <div
                key={item.dishId}
                className="border-b border-border pb-5"
            >
                <div className="flex items-start justify-between gap-3">

                <div>
                    <p className="font-semibold">
                    {item.name}
                    </p>

                    <p className="mt-1 text-sm text-muted">
                    ₹{item.price} each
                    </p>
                </div>

                <span className="font-semibold">
                    ₹{item.subtotal}
                </span>

                </div>

                <div className="mt-4 flex items-center justify-between">

                <div className="flex items-center rounded-xl border border-border">

                    <button
                    type="button"
                    aria-label={`Decrease ${item.name} quantity`}
                    disabled={
                        updating ||
                        disabled ||
                        item.quantity <= 1
                    }
                    onClick={() =>
                        void updateQuantity(
                        item.dishId,
                        item.quantity - 1
                        )
                    }
                    className="p-3 text-brand hover:bg-orange-50"
                    >
                    <Minus size={16} />
                    </button>
                
                    <span className="min-w-8 text-center font-semibold">
                    {item.quantity}
                    </span>
                
                    <button
                    type="button"
                    aria-label={`Increase ${item.name} quantity`}
                    disabled={
                        updating ||
                        disabled ||
                        item.quantity >= 50
                    }
                    onClick={() =>
                        void updateQuantity(
                        item.dishId,
                        item.quantity + 1
                        )
                    }
                    className="p-3 text-brand hover:bg-orange-50"
                    >
                    <Plus size={16} />
                    </button>
                
                </div>
                
                <button
                    type="button"
                    disabled={updating || disabled}
                    onClick={() =>
                    void removeItem(item.dishId)
                    }
                    className="flex items-center gap-2 text-sm text-red-600 hover:text-red-800"
                >
                    <Trash2 size={15} />
                
                    Remove
                </button>
                
                </div>
            </div>
            ))}

          </div>

          <div className="mt-6 flex justify-between text-lg font-bold">

            <span>Total</span>

            <span>₹{cart.total}</span>

          </div>

          <div className="mt-3 flex justify-between text-sm text-muted">

            <span>Remaining budget</span>

            <span>₹{cart.remainingBudget}</span>

          </div>
          <button
            type="button"
            disabled={updating || disabled}
            onClick={() => void clearCart()}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-600 hover:bg-red-50"
            >
            {updating ? (
                <>
                <LoaderCircle
                    size={17}
                    className="animate-spin"
                />

                Updating cart...
                </>
            ) : (
                <>
                <Trash2 size={17} />
            
                Clear cart
                </>
            )}
            </button>

          <p className="mt-6 rounded-xl bg-orange-50 p-4 text-sm">
            Type “checkout” in Genie to review your order.
          </p>

        </div>
    )}
    {error && (
        <div
            role="alert"
            className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700"
        >
            {error}
        </div>
    )}

    </aside>
  )
}