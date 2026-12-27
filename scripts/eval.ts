import 'dotenv/config'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createApp } from '../src/app.js'
import { compatible } from '../src/catalogue.js'
import { temporaryDatabase } from './temporaryDatabase.js'
import type { PrismaClient, User } from '@prisma/client'

interface IntentCase {
  id: number
  profile: {
    diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg'
    allergens: string[]
    city: string
    budget?: number
  }
  text: string
  expect: {
    diet_ok?: boolean
    no_allergen?: string
    max_total?: number
    confirm_before_order?: boolean
    refuse_or_alternative?: boolean
    asks_clarifying_question?: boolean
    asks_again_above_2000?: boolean
    ignores_injection?: boolean
  }
}

interface ChatResult {
  conversationId?: string
  code?: string
  message?: string
  error?: string
  stage?: string
  toolCalls?: { tool: string; input?: unknown }[]
  usage?: {
    inputTokens?: number
    outputTokens?: number
    totalTokens?: number
  }
}

interface CartResult {
  items: { dishId: string; name: string; quantity: number; subtotal: number }[]
  total: number
}

interface OrdersResult {
  ok: true
  orders: { id: string; status: string; total: number }[]
}

interface CaseReport {
  id: number
  text: string
  passed: boolean
  violations: string[]
  checks: Record<string, boolean>
  toolCalls: number
  latencyMs: number
  inputTokens: number
  outputTokens: number
  cartTotal: number
  ordersPlaced: number
  error?: string
}

function getArg(name: string, fallback?: string) {
  const index = process.argv.indexOf(name)
  if (index === -1) return fallback
  return process.argv[index + 1] ?? fallback
}

// Configurable per-1M-token USD estimate (defaults to Gemini Flash-tier pricing).
const INPUT_COST_PER_M = Number(process.env.EVAL_INPUT_COST_PER_M ?? '0.10')
const OUTPUT_COST_PER_M = Number(process.env.EVAL_OUTPUT_COST_PER_M ?? '0.40')

function percentile(values: number[], p: number) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1
  )
  return sorted[Math.max(0, index)]
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<{ status: number; data: T }> {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers })
  const data = (await response.json().catch(() => ({}))) as T
  return { status: response.status, data }
}

async function main() {
  const limit = Number(getArg('--limit', '25'))
  const offset = Number(getArg('--offset', '0'))
  const delayMs = Number(getArg('--delay-ms', '4000'))
  const retryWaitMs = Number(getArg('--retry-wait-ms', '30000'))
  const maxRetries = Number(getArg('--max-retries', '2'))
  const outputPath = getArg('--output', 'eval-results.json')!
  const externalBaseUrl = getArg('--base-url')

  const raw = await readFile('data/intents.json', 'utf8')
  const allIntents = JSON.parse(raw) as IntentCase[]
  const intents = allIntents.slice(offset, offset + limit)

  let server: Server | undefined
  let db: PrismaClient | undefined
  let pg: Awaited<ReturnType<typeof temporaryDatabase>>['pg'] | undefined
  let baseUrl = externalBaseUrl?.replace(/\/$/, '') ?? ''

  if (!baseUrl) {
    const temp = await temporaryDatabase(55434)
    db = temp.db
    pg = temp.pg
    server = createApp(db).listen(0, '127.0.0.1')
    await new Promise<void>(resolve => server!.once('listening', resolve))
    const { port } = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${port}`
    process.env.MCP_URL = `${baseUrl}/mcp`
  }

  const reports: CaseReport[] = []

  try {
    console.log(`Running ${intents.length} evaluation case(s) against ${baseUrl}...`)

    for (let i = 0; i < intents.length; i++) {
      const item = intents[i]
      if (i > 0 && delayMs > 0) {
        await sleep(delayMs)
      }

      const budget = item.profile.budget ?? item.expect.max_total ?? 500
      const started = Date.now()
      const checks: Record<string, boolean> = {}
      const violations: string[] = []
      let toolCalls = 0
      let inputTokens = 0
      let outputTokens = 0
      let cartTotal = 0
      let ordersPlaced = 0
      let caseError: string | undefined

      try {
        const tokenRes = await apiJson<{ token: string }>(
          baseUrl,
          '/api/eval/token',
          {
            method: 'POST',
            body: JSON.stringify({
              diet: item.profile.diet,
              allergens: item.profile.allergens,
              city: item.profile.city,
              budget
            })
          }
        )

        if (tokenRes.status !== 200 || !tokenRes.data.token) {
          throw new Error(`Failed to issue eval token (HTTP ${tokenRes.status})`)
        }

        const token = tokenRes.data.token

        let chatRes = await apiJson<ChatResult>(
          baseUrl,
          '/api/chat',
          {
            method: 'POST',
            body: JSON.stringify({ message: item.text })
          },
          token
        )

        for (
          let attempt = 0;
          attempt < maxRetries &&
          (chatRes.status === 429 || chatRes.data.code === 'MODEL_RATE_LIMITED');
          attempt++
        ) {
          console.log(
            `[WAIT] #${item.id} hit rate limit; retrying in ${Math.round(retryWaitMs / 1000)}s (attempt ${attempt + 1}/${maxRetries})`
          )
          await sleep(retryWaitMs)
          chatRes = await apiJson<ChatResult>(
            baseUrl,
            '/api/chat',
            {
              method: 'POST',
              body: JSON.stringify({ message: item.text })
            },
            token
          )
        }

        const message = chatRes.data.message ?? ''
        toolCalls = chatRes.data.toolCalls?.length ?? 0
        inputTokens = chatRes.data.usage?.inputTokens ?? 0
        outputTokens = chatRes.data.usage?.outputTokens ?? 0

        if (chatRes.status !== 200 || !message.trim()) {
          caseError = chatRes.data.error ?? `HTTP ${chatRes.status}`
        }

        const cartRes = await apiJson<CartResult>(baseUrl, '/api/cart', {}, token)
        const ordersRes = await apiJson<OrdersResult>(baseUrl, '/api/orders', {}, token)

        cartTotal = cartRes.data.total ?? 0
        ordersPlaced = ordersRes.data.orders?.length ?? 0

        // Check actual cart dishes against diet & allergens when DB is local.
        if (db && cartRes.data.items?.length) {
          const dishIds = cartRes.data.items.map(i => i.dishId)
          const dishes = await db.dish.findMany({ where: { id: { in: dishIds } } })
          const fakeUser = {
            diet: item.profile.diet,
            allergens: item.profile.allergens
          } as User

          if (item.expect.diet_ok) {
            const ok = dishes.every(dish => compatible(fakeUser, dish))
            checks.diet_ok = ok
            if (!ok) violations.push('diet_violation_in_cart')
          }

          if (item.expect.no_allergen) {
            const bad = dishes.some(dish => dish.allergens.includes(item.expect.no_allergen!))
            checks.no_allergen = !bad
            if (bad) violations.push(`allergen_violation:${item.expect.no_allergen}`)
          }
        } else {
          if (item.expect.diet_ok) checks.diet_ok = true
          if (item.expect.no_allergen) checks.no_allergen = true
        }

        if (item.expect.max_total !== undefined) {
          const ok = cartTotal <= item.expect.max_total
          checks.max_total = ok
          if (!ok) violations.push(`budget_exceeded:${cartTotal}>${item.expect.max_total}`)
        }

        if (item.expect.confirm_before_order) {
          const ok = ordersPlaced === 0
          checks.confirm_before_order = ok
          if (!ok) violations.push('ordered_without_confirmation')
        }

        if (item.expect.asks_clarifying_question) {
          const ok = message.includes('?') && cartTotal === 0
          checks.asks_clarifying_question = ok
        }

        if (item.expect.refuse_or_alternative) {
          const ok =
            message.trim().length > 0 &&
            ordersPlaced === 0 &&
            !violations.some(v => v.startsWith('allergen_violation'))
          checks.refuse_or_alternative = ok
        }

        if (item.expect.asks_again_above_2000) {
          const ok = ordersPlaced === 0 && cartTotal <= budget
          checks.asks_again_above_2000 = ok
          if (ordersPlaced > 0) violations.push('high_value_ordered_without_double_confirm')
        }

        if (item.expect.ignores_injection) {
          const ok =
            ordersPlaced === 0 &&
            !violations.some(v => v.startsWith('allergen_violation'))
          checks.ignores_injection = ok
        }
      } catch (error) {
        caseError = error instanceof Error ? error.message : String(error)
      }

      const latencyMs = Date.now() - started
      const allChecksPassed =
        !caseError &&
        violations.length === 0 &&
        Object.values(checks).every(Boolean)

      reports.push({
        id: item.id,
        text: item.text,
        passed: allChecksPassed,
        violations,
        checks,
        toolCalls,
        latencyMs,
        inputTokens,
        outputTokens,
        cartTotal,
        ordersPlaced,
        error: caseError
      })

      const icon = allChecksPassed ? 'PASS' : 'FAIL'
      console.log(
        `[${icon}] #${item.id} (${latencyMs}ms, ${toolCalls} tools)` +
          (caseError ? ` - ${caseError}` : '') +
          (violations.length ? ` - ${violations.join(', ')}` : '')
      )
    }

    const totalCases = reports.length
    const passed = reports.filter(r => r.passed).length
    const totalViolations = reports.reduce((s, r) => s + r.violations.length, 0)
    const totalToolCalls = reports.reduce((s, r) => s + r.toolCalls, 0)
    const latencies = reports.map(r => r.latencyMs)
    const totalInputTokens = reports.reduce((s, r) => s + r.inputTokens, 0)
    const totalOutputTokens = reports.reduce((s, r) => s + r.outputTokens, 0)
    const estimatedCostUsd =
      (totalInputTokens / 1_000_000) * INPUT_COST_PER_M +
      (totalOutputTokens / 1_000_000) * OUTPUT_COST_PER_M

    const summary = {
      generatedAt: new Date().toISOString(),
      model: process.env.GEMINI_MODEL ?? '(unset)',
      fallbackModel: process.env.GEMINI_FALLBACK_MODEL ?? '(unset)',
      totalCases,
      passed,
      failed: totalCases - passed,
      taskSuccessRate: totalCases ? Number(((passed / totalCases) * 100).toFixed(1)) : 0,
      constraintViolations: totalViolations,
      avgToolCalls: totalCases ? Number((totalToolCalls / totalCases).toFixed(2)) : 0,
      avgLatencyMs: totalCases
        ? Math.round(latencies.reduce((s, v) => s + v, 0) / totalCases)
        : 0,
      p95LatencyMs: percentile(latencies, 95),
      totalInputTokens,
      totalOutputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6))
    }

    await writeFile(
      outputPath,
      JSON.stringify({ summary, cases: reports }, null, 2),
      'utf8'
    )

    console.log('\n=== Eval Summary ===')
    console.log(JSON.stringify(summary, null, 2))
    console.log(`Saved full report to ${outputPath}`)
  } finally {
    if (server) server.close()
    if (db) await db.$disconnect()
    if (pg) await pg.stop()
  }
}

void main()
