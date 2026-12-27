import { useEffect, useState } from 'react'
import type { SubmitEvent } from 'react'

import { X } from 'lucide-react'

import ProfileFields from './ProfileFields'

import { updateProfile } from '../lib/auth'

import type {Profile,DeliveryProfile} from '../types'

interface ProfilePanelProps {
  profile: Profile
  onClose: () => void
  onSaved: () => Promise<void>
}

export default function ProfilePanel({
  profile,
  onClose,
  onSaved
}: ProfilePanelProps) {

  const [form, setForm] =
    useState<DeliveryProfile>({
      city: profile.city,
      address: profile.address ?? '',
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget,
      lat: profile.lat ?? undefined,
      lng: profile.lng ?? undefined
    })

  const [loading, setLoading] =
    useState(false)

  const [error, setError] =
    useState('')

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !loading) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [loading, onClose])

  async function handleSubmit(
    event: SubmitEvent<HTMLFormElement>
  ) {
    event.preventDefault()

    if (loading) return

    setLoading(true)
    setError('')

    try {
      await updateProfile(form)

      await onSaved()

      onClose()

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save profile'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">

      <section
        role="dialog"
        aria-modal="true"
        aria-label="Edit profile"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
      >

        <div className="mb-6 flex items-center justify-between">

          <h2 className="text-2xl font-bold">
            Your preferences
          </h2>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close profile"
            className="rounded-lg p-2 hover:bg-stone-100"
          >
            <X size={20} />
          </button>

        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-5"
        >

          <ProfileFields
            value={form}
            onChange={setForm}
          />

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
            disabled={loading}
            className="w-full rounded-xl bg-brand py-3 font-semibold text-white hover:bg-brand-dark"
          >
            {loading
              ? 'Saving...'
              : 'Save preferences'}
          </button>

        </form>

      </section>

    </div>
  )
}