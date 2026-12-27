import { ShoppingBag } from 'lucide-react'

import type { Cart } from '../types'

interface CartPanelProps {
  cart: Cart | null
}

export default function CartPanel({
  cart
}: CartPanelProps) {
  return (
    <aside className="border-l border-border bg-white p-6">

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
                className="flex items-start justify-between gap-4 border-b border-border pb-4"
              >

                <div>

                  <p className="font-medium">
                    {item.name}
                  </p>

                  <p className="mt-1 text-sm text-muted">
                    ₹{item.price} × {item.quantity}
                  </p>

                </div>

                <span className="font-semibold">
                  ₹{item.subtotal}
                </span>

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

          <p className="mt-6 rounded-xl bg-orange-50 p-4 text-sm">
            Type “checkout” in Genie to review your order.
          </p>

        </div>
      )}

    </aside>
  )
}