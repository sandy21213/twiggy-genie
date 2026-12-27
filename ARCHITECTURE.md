# Twiggy Genie Architecture

This document explains how **Twiggy Genie** is structured, why safety guarantees live in backend code, and the key technical trade-offs made for India AI Open Round 2.

## System overview

```mermaid
flowchart LR
  User["Browser (React + Vite on Vercel)"] -->|"/api/* (rewritten via vercel.json)"| API["Express API (Render)"]
  MCPClient["External MCP Client (Inspector / Claude / Cursor)"] -->|"Streamable HTTP /mcp (Bearer token)"| MCP["Twiggy MCP Server"]
  API --> MCP
  API --> Genie["Genie Agent (Vercel AI SDK + Gemini)"]
  Genie -->|"MCP tools (same user token)"| MCP
  API --> DB[("PostgreSQL (Neon)")]
  MCP --> DB
  Sim["Order Simulator (5s interval)"] --> DB
```

| Layer | Location | Responsibility |
| --- | --- | --- |
| Frontend | `web/src/` | Auth, profile editing, streaming chat with tool trace, interactive cart, live order tracking, order history |
| Commerce API | `src/app.ts`, `src/auth.ts`, `src/catalogue.ts`, `src/cart.ts`, `src/orders.ts` | Per-user auth, filtered catalogue, ETA calculation, cart writes, checkout confirmations, order lifecycle |
| Order simulator | `src/simulator.ts` | Advances orders every 5s: `PLACED` → `ACCEPTED` (15s) → `PREPARING` (30s) → `OUT_FOR_DELIVERY` (60s) → `DELIVERED` (90s) |
| MCP server | `src/mcp/` | Exposes all 8 typed tools over Streamable HTTP at `/mcp` using the same bearer token as REST |
| Genie agent | `src/agent/` | Multi-turn memory, live profile injection, SSE streaming, bounded retries/fallback, checkout state machine |
| Evaluation runner | `scripts/eval.ts` | Runs `data/intents.json` end to end against fresh evaluation accounts and outputs `eval-results.json` |

## Authentication and per-user isolation

- Passwords are hashed before storage; session tokens are stored only as hashes (`Session.tokenHash`) with a 24-hour expiration.
- Every protected `/api/*` and `/mcp` route authenticates the bearer token and resolves `res.locals.user` from PostgreSQL.
- Queries for carts, conversations, confirmations, and orders **always** scope by `userId: user.id`. Clients never pass a `userId` parameter.
- `POST /api/eval/token` creates an isolated fresh user with the supplied profile (`diet`, `allergens`, `city`, `budget`) for automated testing and MCP inspection.

## Data model highlights (`prisma/schema.prisma`)

- `User` has many `Session`, `Order`, `OrderConfirmation`, and `Conversation` records, and at most one `Cart`.
- `Cart` stores a monotonically increasing `version` integer so previews and frontend refreshes can detect stale state.
- `Order` is indexed on `[userId, placedAt]` (fast newest-first order history) and `[status, placedAt]` (fast simulator sweeps).
- `OrderConfirmation` snapshots the cart items, total, delivery details, `cartVersion`, expiration (5 min), `requiresExtraConfirmation` (`total > ₹2,000`), `extraConfirmedAt`, and `consumedAt`.
- `Conversation` stores checkout state (`confirmationStage`, `pendingConfirmationId`, `approvalChallengeId`) alongside `Message` rows (up to 20 recent messages loaded per turn).

## Key technical decisions & trade-offs

### 1. Guardrails live in code, not only the prompt
Prompts guide behavior, but LLMs are probabilistic and can be misled by ambiguous requests or prompt injections. Every critical rule is enforced deterministically in backend code:
- **Diet & allergen filtering:** `compatible(user, dish)` in `src/catalogue.ts` gates `search_restaurants`, `get_menu`, `addToCart`, `updateQuantity`, and `prepareCheckout`.
- **Budget enforcement:** Catalogue queries cap dish price at `user.budget`; cart writes and checkout reject totals above `user.budget`.
- **Closed-restaurant & city checks:** Enforced in both `addToCart` and `prepareCheckout`.
- **Single-use confirmation ID:** `place_order` cannot succeed without an unexpired, unconsumed `OrderConfirmation` matching the current `cartId`, `cartVersion`, `total`, and snapshot.
- **High-value double confirmation (> ₹2,000):** Requires a separate `extraConfirmedAt` step recorded via a fresh `approvalChallengeId` before `place_order` can execute.
- **Prompt injection defense:** Free-text restaurant descriptions are stripped from MCP tool results (`src/catalogue.ts`), and Genie cannot directly invoke `place_order` (`src/agent/genie.ts` exposes only 5 of the 8 tools to the LLM; checkout is orchestrated by `src/agent/checkout.ts`).

### 2. How Genie decides to ask vs. act
- **Clarify before mutating:** Ambiguous prompts (`"something nice"`, `"make it two"` on an empty cart) trigger a single concise clarifying question without adding items.
- **Explicit dish requests:** When a user unambiguously names a dish, Genie verifies availability and constraints via MCP tools and updates the cart.
- **Live profile authority:** On every `/api/chat` request, `buildGenieSystemPrompt(user)` injects the user's current PostgreSQL profile (`city`, `diet`, `allergens`, `budget`) so profile updates override older conversation context or stale cart items.
- **Checkout separation:** Typing `checkout` (or clicking confirm/decline) routes directly through `src/agent/checkout.ts` rather than letting the LLM decide whether an order was placed.

### 3. Concurrency and race-condition safety
- Cart updates and checkout run inside `SERIALIZABLE` transactions (`src/transaction.ts`) with up to 5 retries for Prisma error codes `P2034` / `P2028`, jittered backoff, and 10s timeouts.
- Simultaneous checkout attempts with the same `confirmationId` atomically claim `consumedAt: null`, ensuring only one order is ever created.

### 4. Gemini availability and retry budget
- `src/agent/model.ts` disables duplicate AI SDK retries (`maxRetries: 0`) and manages its own budget:
  - **HTTP 429 (quota/rate limit):** Immediately switches to `GEMINI_FALLBACK_MODEL` without waiting.
  - **HTTP 503 / timeouts:** Retries briefly, then switches to fallback (12s stream-open timeout, 30s non-stream timeout).
  - Never replays an earlier tool call or restarts a partially delivered stream.

### 5. Streaming (SSE) vs. Polling
- **Chat uses SSE** (`POST /api/chat` with `Accept: text/event-stream`) for low-latency token streaming and live tool-call indicators (`tool-start`, `tool-finish`, `cart-refresh`).
- **Order tracking uses 5-second polling** (`GET /api/orders/:orderId`) matching the simulator interval (`src/simulator.ts`), automatically calling `clearInterval` once the order reaches `DELIVERED` or `CANCELLED`. This avoids holding extra open connections per tab.

### 6. Evaluation results and known limitations
Running `npm run eval` against the first 25 intents in `data/intents.json` (`eval-results.json`, 27 Dec 2026) achieved:
- **96% task success (24/25)** with **0 constraint violations**
- **2.76** average tool calls, **11,434 ms** average latency (**42,356 ms** p95), **$0.017899** estimated total cost
- **Single failure & verified fix (Case #22, `"chicken biryani for two"`):** The cart was updated (`cartTotal: 343`) and no unconfirmed order was placed (`ordersPlaced: 0`), but the LLM emitted empty final text (hitting `stopWhen: stepCountIs(6)`), causing HTTP 502. Fixed in `src/agent/genie.ts` by raising the limit to `stepCountIs(8)` and adding a plain-text tool-free summarization fallback. Re-running Case #22 passed (`eval-case22.json`, 11,664 ms, 5 tool calls, 0 violations).

## Deployment topology

- **Database:** Hosted PostgreSQL on Neon (`DATABASE_URL` pooled, `DIRECT_URL` direct for migrations).
- **Backend + MCP + Simulator:** Long-running Node service on Render (`https://twiggy-genie-1tft.onrender.com`), keeping the 5s `setInterval` simulator and SSE/MCP streams reliable.
- **Frontend:** React/Vite build hosted on Vercel with `web/vercel.json` rewriting `/api/:path*` to the Render backend.
