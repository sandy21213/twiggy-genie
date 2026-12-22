# twiggy-genie
Twiggy Genie: AI food ordering over MCP and Genie web agent.

The first milestone covers accounts, evaluation tokens and browsing menus.
Cart, checkout, MCP, chat and the agent evaluations are still pending.

## Run locally

With Node 24 and npm 11, run `npm ci` and then `npm run demo`.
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

D0010 is vegetarian lemon rice, but contains peanuts. It should be missing
from this menu. Each evaluation token creates a fresh account and lasts 24 hours.

For a persistent PostgreSQL database, copy `.env.example` to `.env`.
Set DATABASE_URL to the application connection and DIRECT_URL to the direct
migration connection. Run `npm run db:deploy`, `npm run db:seed`, then
`npm run dev`. Repeated imports skip existing IDs.

## API notes

- POST /api/signup accepts email, password and a nested profile. Add address
  and optionally lat and lng to the example profile. POST /api/login accepts
  email and password. Both return a bearer token.
- GET /api/profile returns the current account. PUT /api/profile replaces
  its delivery preferences with the full profile object.
- Restaurant and menu filters include cuisine, veg, maxPrice, minRating,
  maxEta and minSpice. Only open restaurants in the user's city are available.
  The profile budget caps the price of each suggested dish.
- ETA adds prep time to straight-line travel at an assumed 25 km/h.
  Without coordinates we use the average restaurant location in the city.
  Street addresses are stored without geocoding.

## Checks

`npm run check` checks TypeScript. `npm test` runs the HTTP integration
suite against a separate temporary PostgreSQL instance on port 55432.
These tests do not measure agent task success.

## AI usage log

- 23 Dec 2026 - Codex implemented the Prisma schema, catalogue import,
  account and search routes, local demo and integration tests. It checked
  the supplied dataset for allergy and prompt injection cases, debugged
  npm installation and Prisma generation, ran the checks and wrote these notes.
