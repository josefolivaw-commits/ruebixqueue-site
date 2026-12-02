# High-score API for The First Operator

`scores-worker.js` serves `ruebixqueue.com/api/scores`, which the game calls to
share a top ten between players. Until it is deployed, the game keeps scores on
each device in `localStorage` and nothing is broken — the client treats the API
as optional, times out after 5 seconds, and swallows every error.

## The contract, which the game defines

| | |
|---|---|
| `GET /api/scores` | `{ "scores": [ {n,s,c}, … ] }`, highest first, at most ten |
| `POST /api/scores` | body `{n,s,c}` → the same shape, after storing |

`n` is three characters from the game's own alphabet (`A-Z 0-9 . - *` and space),
`s` is a whole number, `c` is `CH1`–`CH4` or `END`.

The game enables this only on `*.ruebixqueue.com`. Anywhere else — including
localhost — it sets the endpoint to `null` and stays local. To point it
somewhere else while testing, set `window.RBQ_SCORE_API` before the game loads.

## Deploying it

This is a **separate Worker** from the one serving the site. The site is built
from this repo by Workers Builds, configured in the Cloudflare dashboard with
no `wrangler.toml` of its own. Nothing here touches that: a route claims the
one path `/api/scores`, and every other path still goes to the site. That is
deliberate — it means a mistake here cannot take the site down.

Run these from inside `worker/`. They need a Cloudflare login, so they have to
be run by the account's owner.

```sh
npx wrangler login

# 1. the database
npx wrangler d1 create ruebixqueue-scores
#    -> copy the printed database_id into wrangler.toml

# 2. the table
npx wrangler d1 execute ruebixqueue-scores --remote --file=./schema.sql

# 3. optional: a salt for the hashed addresses used in rate limiting
npx wrangler secret put RATE_SALT

# 4. ship it
npx wrangler deploy
```

Then check it answers:

```sh
curl -s https://ruebixqueue.com/api/scores
# {"scores":[]}

curl -s -X POST https://ruebixqueue.com/api/scores \
  -H 'Content-Type: application/json' \
  --data '{"n":"RUE","s":1234,"c":"CH1"}'
# {"scores":[{"n":"RUE","s":1234,"c":"CH1"}]}
```

If `www.ruebixqueue.com` also serves the site, uncomment the second route in
`wrangler.toml` — the game would otherwise call an endpoint that isn't there
and quietly fall back to local scores.

## What this does and does not protect

**It cannot stop cheating.** The game runs in the browser, the browser decides
what score to send, and no amount of server-side checking changes that. Anyone
can `curl` a score. A leaderboard here is for fun, not for competition.

What it does do is refuse to become a dumping ground:

- the record is validated hard — name against the game's own alphabet, score an
  integer from 1 to 999999 (what the six-digit display can show), chapter from a
  fixed set; anything else is a `400`
- bodies over 512 bytes are refused with `413`
- six posts per minute per address, then `429`
- addresses are salted and hashed, never stored — rate limiting needs to tell
  clients apart, not to know who they are
- the table is pruned to 200 rows on every insert, so storage stays flat

If it ever does attract abuse, a Cloudflare Rate Limiting rule on the path is
the next step, and is cheaper than anything the Worker can do.

## Tests

`scores-worker.js` exports `sanitize()` separately so the validation can be
tested without a Worker runtime. The suite that was run before committing
covered validation, routing and methods, ordering, the ten-row limit, oversized
and malformed bodies, rate limiting, pruning, and that no raw addresses are
stored — executed against a real SQLite database standing in for D1, plus an
end-to-end pass with the actual game page driving the endpoint.
