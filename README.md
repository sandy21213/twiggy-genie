# Twiggy Genie

Twiggy Genie is a food ordering project for India AI Open Round 2. The
TypeScript and Express API lets users browse 120 restaurants and 3,000 dishes
across six cities, then build a cart within their diet, allergy and budget limits.

| Area | Status |
| --- | --- |
| Accounts | Signup, login, logout, profiles and fresh evaluation users |
| Catalogue | Restaurant search, menus, delivery estimates and dietary filters |
| Cart | Add, view, change quantity, remove one dish and clear the cart |
| Orders | Prisma models and migration for orders, line items and confirmations. Checkout and the status simulator are pending. |
| MCP and Genie | The remote MCP server, web agent, deployment and end-to-end agent evaluations are pending. |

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
total against the profile budget. Cart writes use serializable transactions.
The [transaction helper](src/transaction.ts) retries Prisma conflict code
`P2034` for up to three attempts in total.

## Checks

`npm run check` checks TypeScript. `npm test` runs the HTTP integration
suite against a separate temporary PostgreSQL instance on port 55432.
These tests do not measure agent task success.

## AI usage log

- 23 Dec 2026 - Codex implemented the initial Prisma schema, catalogue import,
  account and search routes, local demo and initial integration tests. It
  checked dataset edge cases and helped debug npm and Prisma setup.
- 23–25 Dec 2026 - Codex reviewed the code, ran tests and helped diagnose middleware ordering,
  the cart ID used during deletion and the missing clear-cart route.
- 25 Dec 2026 - Codex updated the README.
