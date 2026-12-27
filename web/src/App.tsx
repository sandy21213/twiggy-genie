import { useState } from 'react'
import {ShoppingBag,MapPin,ArrowRight} from 'lucide-react'
import { api } from './lib/api'
import type {Profile,Cart} from './types'
import ChatPanel from './components/ChatPanel'
import CartPanel from './components/CartPanel'

export default function App() {
  const [profile, setProfile] =
    useState<Profile | null>(null)

  const [cart, setCart] =
    useState<Cart | null>(null)

  const [loading, setLoading] =
    useState(false)

  const [error, setError] =
    useState('')

  const [chatBusy, setChatBusy] =
    useState(false)
  async function startDemo() {
    setLoading(true)
    setError('')

    try {
      const session = await api<{ token: string }>(
        '/eval/token',
        {
          method: 'POST',

          body: JSON.stringify({
            diet: 'veg',
            allergens: ['peanut'],
            city: 'Bengaluru',
            budget: 500
          })
        }
      )

      sessionStorage.setItem(
        'twiggy_token',
        session.token
      )

      const [user, currentCart] =
        await Promise.all([
          api<Profile>('/profile'),
          api<Cart>('/cart')
        ])

      setProfile(user)
      setCart(currentCart)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start demo'
      )
    } finally {
      setLoading(false)
    }
  }
  async function refreshCart() {
    try {
      const updatedCart =
        await api<Cart>('/cart')
  
      setCart(previous =>
        !previous ||
        updatedCart.version >= previous.version
          ? updatedCart
          : previous
      )
  
      setError('')
    } catch {
      setError('Could not refresh your cart')
    }
  }

  return (
    <main className="min-h-screen bg-canvas">
      <header className="flex items-center justify-between border-b border-border bg-white px-6 py-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-brand p-3 text-white">
            <ShoppingBag size={23} />
          </div>

          <h1 className="text-xl font-bold">
            Twiggy Genie
          </h1>
        </div>

        {profile && (
          <div className="flex items-center gap-2">
            <MapPin size={18} />
            {profile.city}
          </div>
        )}
      </header>

      {!profile ? (
        <section className="mx-auto max-w-xl px-6 py-28 text-center">
          <h2 className="text-5xl font-bold tracking-tight">
            What are you craving?
          </h2>

          <p className="mt-5 text-lg text-muted">
            Find food that fits your taste,
            budget and dietary needs.
          </p>

          <button
            onClick={startDemo}
            disabled={loading}
            className="mt-8 inline-flex items-center gap-3 rounded-xl bg-brand px-7 py-4 font-semibold text-white hover:bg-brand-dark"
          >
            {loading ? 'Starting...' : 'Try Genie'}

            <ArrowRight size={20} />
          </button>

          {error && (
            <p className="mt-4 text-red-600">
              {error}
            </p>
          )}
        </section>
      ) : (
        <section className="mx-auto max-w-5xl p-8">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
          <ChatPanel
            onCartChange={() => {
              void refreshCart()
            }}
            onBusyChange={setChatBusy}
          />
          
          <CartPanel
            cart={cart}
            onCartChange={refreshCart}
            disabled={chatBusy}
          />

            {error && (
              <p
                role="alert"
                className="px-5 py-2 text-red-600"
              >
                {error}
              </p>
            )}

          </div>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            <div className="rounded-2xl border border-border bg-white p-6">
              <p className="text-muted">
                Your budget
              </p>

              <p className="mt-2 text-3xl font-bold">
                ₹{profile.budget}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-white p-6">
              <p className="text-muted">
                Dietary preference
              </p>

              <p className="mt-2 text-xl font-semibold capitalize">
                {profile.diet}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-white p-6">
              <p className="text-muted">
                Cart total
              </p>

              <p className="mt-2 text-3xl font-bold">
                ₹{cart?.total ?? 0}
              </p>
            </div>
          </div>
        </section>
      )}
    </main>
  )
}
