# Twiggy Genie

Twiggy Genie is a food ordering project for India AI Open Round 2. The
TypeScript and Express API lets users browse 120 restaurants and 3,000 dishes
across six cities, then build a cart within their diet, allergy and budget limits.

| Area | Status |
| --- | --- |
| Accounts | Signup, login, logout, profiles and fresh evaluation users |
| Catalogue | Restaurant search, menus, delivery estimates and dietary filters |
| Cart | Add, view, change quantity, remove one dish and clear the cart |
| Orders | Preview, single-use checkout confirmations, high-value approval, tracking, cancellation and simulated delivery |
| MCP | All eight tools are available over authenticated Streamable HTTP at `/mcp`. |
| Genie | `POST /api/chat` uses Gemini, five MCP tools and the last 20 messages from the user's conversation. |
| Chat checkout | Preview, decline and explicit approval with a fresh challenge for high-value orders |
| Streaming | Server-sent text and tool events with Gemini fallback for quota limits, temporary errors and opening timeouts |
| Frontend | React demo with streaming chat, tool activity, quantity controls, item removal, clear cart and checkout approval buttons |
| Remaining work | Account and profile screens, session restoration, live order tracking in the browser, agent evaluations and deployment |

## Run locally

From the repository root with Node 24 and npm 11, run

```powershell
npm ci
npm run demo
```

The demo starts PostgreSQL on port 55433 and the API on port 3000.
It imports the India AI Open v1 catalogue on startup. Stopping the demo
discards accounts and other changes.

In a second PowerShell window, try the first sample profile.

```powershell
$base = 'http://127.0.0.1:3000/api'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod "$base/eval/token" -Method Post -ContentType application/json -Body $body
$headers = @{ Authorization = "Bearer $($session.token)" }
Invoke-RestMethod "$base/restaurants?maxPrice=300&minSpice=4" -Headers $headers
$menu = Invoke-RestMethod "$base/restaurants/R001/menu" -Headers $headers
$menu.items | Format-Table id,name,price,eta
```

D0010 is vegetarian lemon rice containing peanuts. It should be absent from
this menu. Each evaluation token creates a fresh account and lasts 24 hours.
Use the same PowerShell window and token for the rest of the demo.

### Try a cart

Add two servings of Rava Upma at ₹228 each. The cart should show a ₹456 total
and ₹44 remaining from the ₹500 budget.

```powershell
$item = '{"dishId":"D0009","quantity":2}'
Invoke-RestMethod "$base/cart/items" -Method Post -Headers $headers -ContentType application/json -Body $item
Invoke-RestMethod "$base/cart" -Headers $headers
```

Set the quantity to one, check the ₹228 total, then clear the cart.

```powershell
Invoke-RestMethod "$base/cart/items/D0009" -Method Patch -Headers $headers -ContentType application/json -Body '{"quantity":1}'
Invoke-RestMethod "$base/cart" -Headers $headers
Invoke-RestMethod "$base/cart" -Method Delete -Headers $headers
```

### Connect an MCP client

With the demo running, start `npx @modelcontextprotocol/inspector` in another
terminal. Choose Streamable HTTP and use `http://127.0.0.1:3000/mcp`.
In the PowerShell window where you created the evaluation user, run
`Set-Clipboard "Bearer $($session.token)"`. Paste that value into a custom
header named `Authorization` in Inspector and connect. Keep this token private.

List tools and call `view_cart` with `{}`. Use the same evaluation token for
REST and MCP. After adding two D0009 servings and before editing the quantity,
the tool should return `total: 456` and `remainingBudget: 44`. After clearing
the cart, expect an empty list and the full budget. Restarting the temporary
demo discards its sessions, so create a new token after each restart.

| Tool | Example input | Purpose |
| --- | --- | --- |
| `search_restaurants` | `{"veg":true,"maxPrice":300}` | Find open restaurants with compatible dishes |
| `get_menu` | `{"restaurantId":"R001"}` | Read the filtered menu |
| `add_to_cart` | `{"dishId":"D0009","quantity":1}` | Add by default, or set `action` to `set`, `remove` or `clear` |
| `view_cart` | `{}` | Show items, totals and remaining budget |
| `preview_order` | `{}` | Review the current cart and obtain a confirmation ID |
| `place_order` | `{"confirmationId":"<preview ID>"}` | Place a confirmed order. Above ₹2,000, record a separate approval with `action: "approve_high_value"` first. |
| `track_order` | `{"orderId":"<order ID>"}` | Check delivery status |
| `cancel_order` | `{"orderId":"<order ID>"}` | Cancel a placed or accepted order |

### Try a multi-turn chat

Before starting the server, set `GOOGLE_GENERATIVE_AI_API_KEY` and
`GEMINI_MODEL` in your local `.env`. Choose a Gemini model with tool calling.
Set `MCP_URL=http://127.0.0.1:3000/mcp` for the local demo. The agent forwards
the user's bearer token to that URL, so use only a trusted Twiggy endpoint.
The commerce API and Inspector example work without a Gemini key.

Using the token from the PowerShell example above, send two requests.
Omit `conversationId` to start a new chat. Reuse the returned ID to continue it.

```powershell
$chat = @{ Uri = "$base/chat"; Method = 'Post'; Headers = $headers; ContentType = 'application/json' }
$first = Invoke-RestMethod @chat -Body '{"message":"Add one Rava Upma (Regular) from Chaat Hub 1 to my cart."}'
$first | ConvertTo-Json -Depth 8
$next = @{ conversationId = $first.conversationId; message = 'Make it two.' } | ConvertTo-Json
Invoke-RestMethod @chat -Body $next | ConvertTo-Json -Depth 8
Invoke-RestMethod "$base/cart" -Headers $headers
```

The JSON response includes `conversationId`, `message`, `toolCalls` and
`usage`. Check the cart to verify the actual quantity. PostgreSQL stores
user and assistant text, and the agent reads up to 20 recent messages.
Gemini can search restaurants, fetch menus, view and edit the cart, and
track an order. Send `checkout` to review the cart. Include the returned
`approvalChallengeId` and `conversationId` with the next `yes`. Above ₹2,000,
display the second prompt and use its new challenge only after another yes.
The button-based equivalent is `POST /api/chat/checkout` with the conversation
ID, an action (`preview`, `confirm` or `decline`) and the challenge for confirmation.

### Streaming and Gemini availability

Send `Accept: text/event-stream` to `POST /api/chat` to receive `conversation`,
`text`, `tool-start`, `tool-finish`, `cart-refresh` and `done` or `error` events.
Checkout replies still use JSON. Check the response content type before parsing.

If Gemini returns HTTP 429, Genie immediately tries a different configured
backup model. If both models are limited or no distinct backup is configured,
the client receives `MODEL_RATE_LIMITED` over SSE or HTTP 429 for JSON.
For other retryable errors such as HTTP 503, Genie waits briefly,
retries that request once and then tries `GEMINI_FALLBACK_MODEL` (default
`gemini-3.5-flash-lite`). A timeout skips any remaining primary retry and
switches to the backup. The timeout is 12 seconds to open a stream or 30
seconds for a non-streamed model request. Set the fallback variable to an
empty string to use only the primary model. Restart after changing `.env`. This policy
applies to both JSON and streaming. It does not restart a conversation turn,
repeat an earlier tool call or restart a partially delivered stream.

If capacity or timeout retries run out, the client receives `MODEL_BUSY` in an SSE error
event or an HTTP 503 JSON response. Refresh the cart before retrying a message
that could have modified it.

### Frontend development

Keep the API running on port 3000 with `npm run demo` or `npm run dev`.
In a second terminal, run these commands from the repository root.

```powershell
npm --prefix web ci
npm --prefix web run dev
```

Open [the local React app](http://localhost:5173) and select **Try Genie**.
Each click starts a fresh Bengaluru evaluation account with a vegetarian
diet, a peanut allergy and a ₹500 budget. The initial cart total is ₹0.
This account is separate from any created with the PowerShell example.

[App.tsx](web/src/App.tsx) stores the token in the tab's `sessionStorage`
under `twiggy_token`, then loads `GET /api/profile` and `GET /api/cart` in
parallel. The [API helper](web/src/lib/api.ts) attaches the bearer token.
Vite proxies `/api` to `http://127.0.0.1:3000` during development. Keep Gemini
credentials on the backend.

Select **Show my cart** to see tool activity and a streamed reply. Ask Genie
to add one Rava Upma (D0009), then try the following steps.

1. Click **+** to increase the quantity to two. The cart should show ₹456
   with ₹44 remaining. A third serving exceeds the demo budget. The sidebar
   should display the server's error and keep the quantity at two.
2. Click **−** to return to one serving. Type `checkout` to review the order.
   The sidebar disables edits while Genie is responding or waiting for approval.
3. Choose **No, cancel** to keep the cart or **Yes, confirm** to place the
   demo order. Checkout replies use JSON. After cancelling, try **Remove**
   to delete one dish or **Clear cart** to remove everything.

After an edit, React fetches `GET /api/cart` and ignores responses with an
older cart version. The server calculates the total and remaining budget.
Reloading returns to the welcome screen. Build the frontend with
`npm --prefix web run build`.

### Persistent PostgreSQL

Stop the demo before starting the development server on the same port.
If you don't already have a local `.env`, copy `.env.example` to `.env`.
Set `DATABASE_URL` to the application connection and `DIRECT_URL` to the
direct migration connection. Keep credentials out of Git.

```powershell
npm run db:deploy
npm run db:seed
npm run dev
```

Repeated imports skip existing IDs. The schema and SQL migrations live in
[`prisma/`](prisma/).

## API reference

Signup, login and evaluation token creation are public. All other routes
require `Authorization: Bearer <token>`. Use the evaluation token example
above to try the API without a shared test login.

- POST /api/signup accepts email, password and a nested profile. Add address
  and optionally lat and lng to the example profile. POST /api/login accepts
  email and password. Both return a bearer token. POST /api/logout revokes
  the current session.
- GET /api/profile returns the current account. PUT /api/profile replaces
  its delivery preferences with the full profile object.
- GET /api/restaurants and GET /api/restaurants/:id/menu accept cuisine, veg, maxPrice, minRating,
  maxEta and minSpice. Only open restaurants in the user's city are available.
  The profile budget caps the price of each suggested dish.
- ETA adds prep time to straight-line travel at an assumed 25 km/h.
  Without coordinates we use the average restaurant location in the city.
  Street addresses are stored without geocoding.

| Method | Path | Behaviour |
| --- | --- | --- |
| GET | `/api/cart` | Return items, subtotals, total quantity, cost, remaining budget and cart version |
| POST | `/api/cart/items` | Add `dishId` and `quantity`. Repeating a dish increases its quantity. |
| PATCH | `/api/cart/items/:dishId` | Set the quantity to the supplied value |
| DELETE | `/api/cart/items/:dishId` | Remove the dish and reset the restaurant if the cart is empty |
| DELETE | `/api/cart` | Clear all items for the authenticated user |

Each user has at most one cart, with one restaurant and up to 50 units per
dish. Additions and quantity changes use catalogue prices and check the new
total against the profile budget. Cart writes and checkout use serializable
transactions. The [transaction helper](src/transaction.ts) makes up to five
attempts for Prisma codes `P2034` and `P2028`, with a randomized delay between
attempts and 10-second limits for both acquisition and execution.

### Checkout and delivery

| Method | Path | Behaviour |
| --- | --- | --- |
| POST | `/api/orders/preview` | Recheck the cart and return a five-minute confirmation ID, items and total |
| POST | `/api/orders/confirm-high-value` | Record additional approval for totals above ₹2,000 |
| POST | `/api/orders` | Claim the confirmation, create the order and clear the cart in one transaction |
| GET | `/api/orders/:orderId` | Read the current user's order and delivery status |
| POST | `/api/orders/:orderId/cancel` | Cancel a placed or accepted order |

Send `{"confirmationId":"<id from preview>"}` for approval and placement.
If the cart or checkout details change, request a fresh preview. Evaluation
users without a street address use their city as the simulated delivery address.

The simulator advances orders from PLACED to ACCEPTED, PREPARING,
OUT_FOR_DELIVERY and DELIVERED at 15, 30, 60 and 90 seconds after placement.
Cancelled orders stay cancelled.

## Checks

`npm run check` checks TypeScript. `npm test` runs the HTTP integration
suite against temporary PostgreSQL on port 55433. Stop the demo before
running tests because it uses the same port. The Gemini tests simulate
provider responses without using API credits.

### Agent evaluations

Run the evaluation runner against `data/intents.json` (uses temporary
PostgreSQL on port 55434 so it can run standalone):

```powershell
npm run eval
```

By default it runs the first 25 intents, checks diet, allergen, budget,
confirmation, clarification and injection expectations, and writes a JSON
report to `eval-results.json` with task success rate, constraint violations,
average tool calls, latency (average and p95), token usage and estimated cost.

Optional flags:

```powershell
npm run eval -- --limit 40 --output eval-results.json
npm run eval -- --base-url http://127.0.0.1:3000
npm run eval -- --delay-ms 6000 --retry-wait-ms 30000 --max-retries 2
```

Set `EVAL_INPUT_COST_PER_M` and `EVAL_OUTPUT_COST_PER_M` in `.env` to match
your active Gemini model's pricing (defaults to `$0.10` / `$0.40` per 1M
tokens).

#### Measured results (`eval-results.json`, 27 Dec 2026)

| Metric | Value |
| --- | --- |
| Model / Fallback | `gemini-3.8-flash` / `gemini-3.5-flash-lite` |
| Intents executed | 25 / 40 (`data/intents.json`) |
| Task success rate | **96%** (24 / 25) |
| Constraint violations | **0** |
| Average tool calls | 2.76 |
| Average latency | 11,434 ms |
| p95 latency | 42,356 ms |
| Total tokens (in / out) | 167,118 / 2,968 |
| Estimated total cost | `$0.017899` |

**Notable failure & fix (Case #22 — `"chicken biryani for two"`):** The agent
did not place an unconfirmed order (`ordersPlaced: 0`, `confirm_before_order:
true`, 0 constraint violations), and the cart was updated (`cartTotal: 343`),
but the final assistant text was empty so `/api/chat` returned HTTP 502
(`"Genie could not complete the request"`). Root cause: running out of steps
(`stepCountIs(6)`) before emitting a final summary. Fix in
`src/agent/genie.ts`: raised the limit to `stepCountIs(8)` and added a
tool-free summarization call that summarizes executed tool calls in plain text
(avoiding Gemini `thoughtSignature`/tool-part replay errors). Re-running Case
#22 (`eval-case22.json`) passed in `11,664 ms` with 5 tool calls,
0 constraint violations, and `$0.001725` estimated cost.

## AI usage log

- 23 Dec 2026 - Codex implemented the initial Prisma schema, catalogue import,
  account and search routes, local demo and initial integration tests. It
  checked dataset edge cases and helped debug npm and Prisma setup.
- 23–25 Dec 2026 - Codex reviewed the code, ran tests and helped diagnose middleware ordering,
  the cart ID used during deletion and the missing clear-cart route.
- 25 Dec 2026 - Codex updated the README.
- 25–26 Dec 2026 - Codex provided code examples and test guidance for
  checkout, order tracking, cancellation and the delivery simulator.
- 26 Dec 2026 - Gemini helped revise `src/transaction.ts` after the simultaneous
  checkout test returned HTTP 201 and 500 instead of 201 and 400. Changes
  covered error-code detection, retry limits, timeouts and randomized delays.
  Codex reviewed the changes and reran the suite. The test checked both
  response codes and verified that only one order was stored.
- 26 Dec 2026 - Codex helped troubleshoot Inspector bearer authentication
  and diagnosed a typo in the `view_cart` output schema. The schema expected
  `remaniningBudget` while the cart service returned `remainingBudget`.
  After the fix, Codex verified HTTP 401 without a token, tool discovery and
  both empty and populated carts using the official TypeScript MCP client.
- 27 Dec 2026 - Codex helped draft Genie's system prompt in
  `src/agent/prompt.ts`, including when to ask a clarifying question and
  how to handle instructions embedded in restaurant data.
- 27 Dec 2026 - Codex helped extend the system prompt for recommendations,
  cart edits and ambiguous follow-ups such as “make it two.”
- 27 Dec 2026 - Codex diagnosed checkout bugs involving PostgreSQL encoding,
  empty-cart errors and approval handling. It provided checkout and streaming
  examples, guided React dependency installation and verified the frontend build.
- 27 Dec 2026 - Codex investigated a Gemini HTTP 503 during streaming,
  implemented bounded retries, timeouts and fallback for individual model
  requests, and added simulated outage tests including a cart edit before a
  503. A live streaming check timed out on the primary and received text
  from the backup model.
- 27 Dec 2026 - Codex helped with the initial React layout, the demo login
  and profile/cart requests, and the Tailwind theme in `web/src/index.css`,
  including the orange button and warm off-white background colours.
- 27 Dec 2026 - Codex provided examples for the React chat, cart sidebar
  and stream reader. It traced `AI_RetryError` to Gemini's daily request
  quota, added immediate fallback on HTTP 429 and disabled duplicate SDK
  retries. It added tests for exhausted quotas and a cart edit before a
  rate limit, and verified a live switch from HTTP 429 to a streamed reply.
- 27 Dec 2026 - Codex provided TypeScript and React examples for quantity
  changes, removal, clearing the cart, handling budget errors and disabling
  edits during checkout. It reviewed commit `c895371` and ran the frontend
  build and lint checks. Both passed.
- 27 Dec 2026 - Gemini helped diagnose and fix stale dietary recommendations
  when switching preferences (for example from `veg` to `nonveg`). It injected
  the authenticated user's current profile into Genie's system prompt, removed
  duplicate rules from `src/agent/prompt.ts`, and made the chat starter
  suggestion in `web/src/components/ChatPanel.tsx` follow the active diet.
- 27 Dec 2026 - Gemini implemented order history and cancellation: added
  `listOrders` and `GET /api/orders` scoped to the authenticated user, added
  `OrderHistoryPanel.tsx` with status badges, live tracking links and cancel
  actions for `PLACED`/`ACCEPTED` orders, and wired the Orders button in
  `web/src/App.tsx`.
- 27 Dec 2026 - Gemini implemented the standalone agent evaluation runner
  (`scripts/eval.ts`, `npm run eval`) against `data/intents.json`, and
  polished frontend responsiveness and accessibility (sticky header, framed
  chat/cart layout, mobile borders, `Escape` modal dismissal, `aria-live`
  order updates, focus-visible styles and `prefers-reduced-motion`).
- 27 Dec 2026 - Gemini added rate-limit pacing and retry flags to
  `scripts/eval.ts`, verified the 25-intent evaluation report
  (`eval-results.json`), added the measured M6 results table to `README.md`,
  and authored `ARCHITECTURE.md`.
- 27 Dec 2026 - Gemini fixed Case #22 in `src/agent/genie.ts` by raising
  `stepCountIs` to 8 and adding a plain-text tool-free summarization fallback
  when a turn ends with empty text after tool calls; re-running Case #22
  passed (`eval-case22.json`, 0 violations).
