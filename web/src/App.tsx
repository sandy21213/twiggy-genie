import { useState ,useEffect,useCallback} from 'react'
import {ShoppingBag,MapPin,LogOut,LoaderCircle,Settings,ReceiptText} from 'lucide-react'
import { api,ApiError } from './lib/api'
import type {Profile,Cart} from './types'
import ChatPanel from './components/ChatPanel'
import CartPanel from './components/CartPanel'
import {loadAccount,getToken,saveToken,clearToken,logout} from './lib/auth'
import AuthPanel from './components/AuthPanel'
import ProfilePanel from './components/ProfilePanel.tsx'
import OrderTracker from './components/OrderTracker'
import OrderHistoryPanel from './components/OrderHistoryPanel'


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
  const [restoring, setRestoring] =
    useState(true)
  
  const [showProfile, setShowProfile] =
    useState(false)
  const [activeOrderId, setActiveOrderId] =
    useState<string | null>(null)
  const [showOrders, setShowOrders] =
    useState(false)

  const handleSessionExpired = useCallback(() => {
      clearToken()
      setProfile(null)
      setCart(null)
      setShowProfile(false)
      setShowOrders(false)
      setActiveOrderId(null)
      setChatBusy(false)
      setError('Your session expired. Please sign in again.')
  }, [])
  async function handleAuthenticated() {
    const account = await loadAccount()
    
    setProfile(account.profile)
    setCart(account.cart)
    setError('')
  }
  async function refreshCart() {
    try {
      const updated = await api<Cart>('/cart')
      setCart(updated)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSessionExpired()
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not refresh cart'
        )
      }
    }
  }
  
  useEffect(() => {
    let active = true
  
    async function restoreSession() {
      try {
        if (!getToken()) {
          return
        }
  
        const account = await loadAccount()
  
        if (!active) return
  
        setProfile(account.profile)
        setCart(account.cart)
  
      } catch (err) {
        if (!active) return
  
        if (
          err instanceof ApiError &&
          err.status === 401
        ) {
          clearToken()
  
          setError(
            'Your session expired. Please sign in again.'
          )
        } else {
          setError(
            'Could not restore your session. Refresh to retry.'
          )
        }
      } finally {
        if (active) {
          setRestoring(false)
        }
      }
    }
  
    void restoreSession()
  
    return () => {
      active = false
    }
  }, []) 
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
  
      saveToken(session.token)
  
      await handleAuthenticated()
  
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
  async function handleLogout() {
    if (loading || chatBusy) return
  
    setLoading(true)
    setError('')
  
    try {
      await logout()
  
      setProfile(null)
      setCart(null)
      setShowProfile(false)
      setShowOrders(false)
      setChatBusy(false)
      setActiveOrderId(null)
  
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401
      ) {
        clearToken()
        setProfile(null)
        setCart(null)
        setShowProfile(false)
        setShowOrders(false)
        setActiveOrderId(null)
        setChatBusy(false)
      } else {
        setError(
          'Could not sign out. Please try again.'
        )
      }
    } finally {
      setLoading(false)
    }
  }
  if (restoring) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
  
        <div className="text-center">
  
          <LoaderCircle
            size={36}
            className="mx-auto animate-spin text-brand"
          />
  
          <p className="mt-4 text-muted">
            Getting Genie ready...
          </p>
  
        </div>
  
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-white/95 px-4 py-4 backdrop-blur sm:px-6 sm:py-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-brand p-3 text-white">
            <ShoppingBag size={23} />
          </div>

          <h1 className="text-xl font-bold">
            Twiggy Genie
          </h1>
        </div>
        {profile && (
          <div className="flex items-center gap-3">
          
            <div className="hidden items-center gap-2 sm:flex">
              <MapPin size={17} />
              {profile.city}
            </div>
                
            <button
              type="button"
              disabled={chatBusy || loading}
              onClick={() => setShowOrders(true)}
              aria-label="View orders"
              className="flex items-center gap-2 rounded-xl border border-border px-4 py-3 text-sm hover:bg-stone-50"
            >
              <ReceiptText size={17} />

              <span className="hidden sm:inline">
                Orders
              </span>
            </button>

            <button
              type="button"
              disabled={chatBusy || loading}
              onClick={() => setShowProfile(true)}
              aria-label="Edit preferences"
              className="rounded-xl border border-border p-3 hover:bg-stone-50"
            >
              <Settings size={19} />
            </button>
                
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loading || chatBusy}
              aria-label="Sign out"
              className="flex items-center gap-2 rounded-xl border border-border px-4 py-3 text-sm hover:bg-stone-50"
            >
              <LogOut size={17} />
                
              <span className="hidden sm:inline">
                Sign out
              </span>
            </button>
                
          </div>
        )}
      </header>

      {!profile ? (
          <div>
            <AuthPanel
              onSuccess={handleAuthenticated}
              onDemo={startDemo}
              busy={loading}
            />
          
            {error && (
              <p
                role="alert"
                className="mx-auto max-w-md px-5 text-center text-sm text-red-600"
              >
                {error}
              </p>
            )}
          </div>
      ) : (
        <section className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
          {activeOrderId && (
            <OrderTracker
              orderId={activeOrderId}
              onClose={() => setActiveOrderId(null)}
              onUnauthorized={handleSessionExpired}
            />
          )}
          <div className="overflow-hidden rounded-3xl border border-border bg-canvas shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
          <ChatPanel
            diet={profile.diet}
            onCartChange={() => {
              void refreshCart()
            }}
            onBusyChange={setChatBusy}
            onOrderPlaced={setActiveOrderId}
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
      {showProfile && profile && (
        <ProfilePanel
          profile={profile}
          onClose={() => setShowProfile(false)}
          onSaved={handleAuthenticated}
        />
      )}
      {showOrders && profile && (
        <OrderHistoryPanel
          onClose={() => setShowOrders(false)}
          onTrack={setActiveOrderId}
          onUnauthorized={handleSessionExpired}
        />
      )}
    </main>
  )
}
