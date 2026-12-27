import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { tool } from 'ai'
import { z } from 'zod'
import { runGenie, streamGenie } from '../src/agent/genie.js'
import { ModelBusyError } from '../src/agent/model.js'
import { createTwiggyClient } from '../src/agent/client.js'

vi.mock('../src/agent/client.js', () => ({ createTwiggyClient: vi.fn() }))

const messages = [{ role: 'user' as const, content: 'Add one upma' }]
const add = vi.fn(async () => ({ total: 228 }))
const fetchMock = vi.fn<typeof fetch>()
const limited = () => Response.json({
  error: { code: 429, message: 'Daily quota exceeded', status: 'RESOURCE_EXHAUSTED' }
}, { status: 429 })
const busy = () => Response.json({
  error: { code: 503, message: 'High demand', status: 'UNAVAILABLE' }
}, { status: 503 })

function chunk(part: object) {
  const event = { candidates: [{
    content: { role: 'model', parts: [part] }, finishReason: 'STOP', index: 0
  }] }
  return new Response('data: ' + JSON.stringify(event) + '\n\n', {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

beforeEach(() => {
  vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', 'gemini-primary')
  vi.stubEnv('GEMINI_FALLBACK_MODEL', 'gemini-backup')
  vi.stubGlobal('fetch', fetchMock)
  const item = tool({ inputSchema: z.object({ dishId: z.string() }), execute: add })
  vi.mocked(createTwiggyClient).mockResolvedValue({
    tools: async () => ({
      add_to_cart: item, search_restaurants: item, get_menu: item,
      view_cart: item, track_order: item
    }),
    close: async () => {}
  } as unknown as Awaited<ReturnType<typeof createTwiggyClient>>)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
  fetchMock.mockReset()
})

it('switches to the backup when opening the stream stalls', async () => {
  vi.useFakeTimers()
  fetchMock.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })).mockResolvedValueOnce(chunk({ text: 'Ready' }))
  const response = streamGenie('test', messages, vi.fn())
  await vi.advanceTimersByTimeAsync(13_000)
  expect((await response).message).toBe('Ready')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-backup')
})

it('switches models after two 503s without repeating an earlier cart change', async () => {
  fetchMock.mockResolvedValueOnce(chunk({
    functionCall: { name: 'add_to_cart', args: { dishId: 'D0009' } }
  })).mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(chunk({ text: 'Added one upma.' }))

  const response = await streamGenie('test', messages, vi.fn())
  expect(response.message).toBe('Added one upma.')
  expect(add).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledTimes(4)
  expect(String(fetchMock.mock.calls[3][0])).toContain('gemini-backup')
}, 15000)

it.each(['stream', 'json'])('limits retries and reports a busy model for %s', async mode => {
  fetchMock.mockImplementation(async () => busy())
  const result = mode === 'stream' ? streamGenie('test', messages, vi.fn()) : runGenie('test', messages)
  await expect(result).rejects.toBeInstanceOf(ModelBusyError)
  expect(fetchMock).toHaveBeenCalledTimes(3)
}, 15000)

it('switches on the first 429 without replaying a cart edit', async () => {
  fetchMock.mockResolvedValueOnce(chunk({
    functionCall: { name: 'add_to_cart', args: { dishId: 'D0009' } }
  })).mockResolvedValueOnce(limited()).mockResolvedValueOnce(chunk({ text: 'Added.' }))
  const response = await streamGenie('test', messages, vi.fn())
  expect(response.message).toBe('Added.')
  expect(add).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledTimes(3)
  expect(String(fetchMock.mock.calls[2][0])).toContain('gemini-backup')
})

it.each(['stream', 'json'])('reports exhausted quota for %s when both models return 429', async mode => {
  fetchMock.mockImplementation(async () => limited())
  const result = mode === 'stream' ? streamGenie('test', messages, vi.fn()) : runGenie('test', messages)
  await expect(result).rejects.toMatchObject({ rateLimited: true })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it.each(['', 'gemini-primary'])('does not retry a limited model with fallback "%s"', async backup => {
  vi.stubEnv('GEMINI_FALLBACK_MODEL', backup)
  fetchMock.mockImplementation(async () => limited())
  await expect(streamGenie('test', messages, vi.fn())).rejects.toMatchObject({ rateLimited: true })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('does not switch models for invalid credentials', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({
    error: { code: 403, message: 'Denied', status: 'PERMISSION_DENIED' }
  }, { status: 403 }))
  await expect(streamGenie('test', messages, vi.fn())).rejects.toMatchObject({ statusCode: 403 })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('stops retrying when the caller disconnects', async () => {
  const controller = new AbortController()
  fetchMock.mockImplementationOnce(async () => {
    controller.abort()
    return busy()
  })
  await streamGenie('test', messages, vi.fn(), controller.signal).catch(error => {
    expect(error.name).toBe('AbortError')
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
