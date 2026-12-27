import { setTimeout as wait } from 'node:timers/promises'
import { google } from '@ai-sdk/google'
import { APICallError, wrapLanguageModel } from 'ai'

export class ModelBusyError extends Error {
  constructor(readonly rateLimited = false) {
    super(rateLimited
      ? 'Gemini has reached its request limit. Check your cart and try again after the quota resets.'
      : 'Gemini is busy. Check your cart before trying again in a moment.')
  }
}

// Retry only the current provider request. Restarting the agent could add
// a dish twice if an earlier generation step already called add_to_cart.
async function withCapacityRetry<T>(
  primary: (signal: AbortSignal) => PromiseLike<T>,
  fallback: ((signal: AbortSignal) => PromiseLike<T>) | undefined,
  signal?: AbortSignal,
  timeoutMs = 30_000
): Promise<T> {
  let useBackup = false
  let skipDelay = false
  for (let index = 0; index < 3; index++) {
    signal?.throwIfAborted()
    if (index > 0 && !skipDelay) {
      await wait(500 * 2 ** (index - 1) + Math.random() * 250, undefined, { signal })
    }
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), timeoutMs)
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
    try {
      return await (useBackup && fallback ? fallback : primary)(combined)
    } catch (error) {
      signal?.throwIfAborted()
      // A model's daily quota won't recover during a short retry delay.
      if (APICallError.isInstance(error) && error.statusCode === 429) {
        if (useBackup || !fallback) throw new ModelBusyError(true)
        useBackup = true
        skipDelay = true
        continue
      }
      if (!deadline.signal.aborted &&
          (!APICallError.isInstance(error) || !error.isRetryable)) throw error
      if (useBackup) break
      useBackup = !!fallback && (deadline.signal.aborted || index === 1)
    } finally {
      // Once the stream has opened, only the caller can abort it.
      clearTimeout(timer)
    }
  }
  throw new ModelBusyError()
}

export function genieModel() {
  const id = process.env.GEMINI_MODEL?.trim()
  if (!id) throw new Error('GEMINI_MODEL is missing')
  const backup = process.env.GEMINI_FALLBACK_MODEL?.trim() ?? 'gemini-3.5-flash-lite'
  const fallback = backup && backup !== id ? google(backup) : undefined

  return wrapLanguageModel({
    model: google(id),
    middleware: {
      specificationVersion: 'v3',
      wrapGenerate: ({ model, params }) =>
        withCapacityRetry(
          abortSignal => model.doGenerate({ ...params, abortSignal }),
          fallback && (abortSignal => fallback.doGenerate({ ...params, abortSignal })),
          params.abortSignal
        ),
      wrapStream: ({ model, params }) =>
        withCapacityRetry(
          abortSignal => model.doStream({ ...params, abortSignal }),
          fallback && (abortSignal => fallback.doStream({ ...params, abortSignal })),
          params.abortSignal, 12_000
        )
    }
  })
}
