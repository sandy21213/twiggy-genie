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
| Remaining work | Explicit confirmation in chat, streaming, web UI with live cart, end-to-end agent evaluations and deployment. |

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
track an order. Preview, placement and cancellation are available through
REST and MCP. The chat confirmation flow is still pending.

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
suite against a separate temporary PostgreSQL instance on port 55432.
On 26 Dec 2026 all 48 integration tests passed, including the simultaneous
checkout test. Agent task success, latency and cost still need separate evaluation.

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
- **27 Dec 2026** — Codex helped to extend the system prompt in `src/agent/prompt.ts` with rules for distinguishing food recommendations from add-to-cart requests, interpreting follow-ups like "make it two," and having the agent ask for clarification when a request is ambiguous.