import { setTimeout as wait } from 'node:timers/promises'
import { google } from '@ai-sdk/google'
import { APICallError, wrapLanguageModel } from 'ai'

export class ModelBusyError extends Error {
  constructor() {
    super('Gemini is busy. Check your cart before trying again in a moment.')
  }
}

// Retry only the current provider request. Restarting the agent could add
// a dish twice if an earlier generation step already called add_to_cart.
async function withCapacityRetry<T>(
  primary: (signal: AbortSignal) => PromiseLike<T>,
  fallback: (signal: AbortSignal) => PromiseLike<T>,
  signal?: AbortSignal,
  timeoutMs = 30_000
): Promise<T> {
  let useBackup = false
  for (let index = 0; index < 3; index++) {
    signal?.throwIfAborted()
    if (index > 0) {
      await wait(500 * 2 ** (index - 1) + Math.random() * 250, undefined, { signal })
    }
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), timeoutMs)
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
    try {
      return await (useBackup ? fallback : primary)(combined)
    } catch (error) {
      signal?.throwIfAborted()
      if (!deadline.signal.aborted &&
          (!APICallError.isInstance(error) || error.statusCode !== 503)) throw error
      // A stalled primary has already had time to recover. Skip its second attempt.
      if (useBackup) break
      useBackup = deadline.signal.aborted || index === 1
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
  const fallback = google(backup || id)

  return wrapLanguageModel({
    model: google(id),
    middleware: {
      specificationVersion: 'v3',
      wrapGenerate: ({ model, params }) =>
        withCapacityRetry(
          abortSignal => model.doGenerate({ ...params, abortSignal }),
          abortSignal => fallback.doGenerate({ ...params, abortSignal }),
          params.abortSignal
        ),
      wrapStream: ({ model, params }) =>
        withCapacityRetry(
          abortSignal => model.doStream({ ...params, abortSignal }),
          abortSignal => fallback.doStream({ ...params, abortSignal }),
          params.abortSignal, 12_000
        )
    }
  })
}
