import { useState } from 'react'
import type { SubmitEvent } from 'react'

import { ArrowRight, LoaderCircle } from 'lucide-react'

import { login, signup } from '../lib/auth'

import ProfileFields from './ProfileFields'

import type { DeliveryProfile } from '../types'

interface AuthPanelProps {
  onSuccess: () => Promise<void>
  onDemo: () => Promise<void>
  busy: boolean
}

export default function AuthPanel({
  onSuccess,
  onDemo,
  busy
}: AuthPanelProps) {

  const [mode, setMode] =
    useState<'login' | 'signup'>('login')

  const [email, setEmail] = useState('')

  const [password, setPassword] = useState('')

  const [loading, setLoading] = useState(false)

  const [error, setError] = useState('')

  const [profile, setProfile] =
    useState<DeliveryProfile>({
      city: 'Bengaluru',
      address: '',
      diet: 'veg',
      allergens: [],
      budget: 500
    })

  const disabled = loading || busy

  async function handleSubmit(
    event: SubmitEvent<HTMLFormElement>
  ) {
    event.preventDefault()

    if (disabled) return

    setLoading(true)
    setError('')

    try {
      const credentials = {
        email: email.trim(),
        password
      }

      if (mode === 'login') {
        await login(credentials)
      } else {
        await signup({
          ...credentials,
          profile
        })
      }

      setPassword('')

      await onSuccess()

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Authentication failed'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="mx-auto max-w-md px-5 py-12">

      <div className="mb-8 text-center">

        <h2 className="text-4xl font-bold tracking-tight">
          What are you craving?
        </h2>

        <p className="mt-3 text-muted">
          Find food that fits your taste and budget.
        </p>

      </div>

      <div className="rounded-3xl border border-border bg-white p-6 shadow-sm">

        <div className="mb-6 flex rounded-xl bg-stone-100 p-1">

          {(['login', 'signup'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              disabled={disabled}
              onClick={() => {
                setMode(tab)
                setError('')
                setPassword('')
              }}
              className={
                mode === tab
                  ? 'flex-1 rounded-lg bg-white py-3 font-semibold shadow-sm'
                  : 'flex-1 rounded-lg py-3 text-muted'
              }
            >
              {tab === 'login'
                ? 'Sign in'
                : 'Create account'}
            </button>
          ))}

        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-5"
        >

          <label className="block text-sm font-medium">
            Email

            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={event =>
                setEmail(event.target.value)
              }
              placeholder="you@example.com"
              className="mt-2 w-full rounded-xl border border-border px-4 py-3 outline-none focus:border-brand"
            />
          </label>

          <label className="block text-sm font-medium">
            Password

            <input
              required
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete={
                mode === 'login'
                  ? 'current-password'
                  : 'new-password'
              }
              value={password}
              onChange={event =>
                setPassword(event.target.value)
              }
              placeholder="At least 8 characters"
              className="mt-2 w-full rounded-xl border border-border px-4 py-3 outline-none focus:border-brand"
            />
          </label>

          {mode === 'signup' && (
            <ProfileFields
              value={profile}
              onChange={setProfile}
            />
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={disabled}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3 font-semibold text-white hover:bg-brand-dark"
          >
            {loading ? (
              <LoaderCircle
                size={20}
                className="animate-spin"
              />
            ) : (
              <>
                {mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}

                <ArrowRight size={18} />
              </>
            )}
          </button>

        </form>

        <div className="my-5 text-center text-sm text-muted">
          or
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => void onDemo()}
          className="w-full rounded-xl border border-brand py-3 font-semibold text-brand hover:bg-orange-50"
        >
          {busy ? 'Starting...' : 'Try Genie'}
        </button>

      </div>

    </section>
  )
}