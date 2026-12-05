# High-score API for The First Operator

`scores-worker.js` serves `ruebixqueue.com/api/scores`, which the game calls to
share a top ten between players. Until it is deployed the game keeps scores on
each device in `localStorage` and nothing is broken — the client treats the API
as optional, times out after 5 seconds, and swallows every error.

## The contract, which the game defines

| | |
|---|---|
| `GET /api/scores` | `{ "scores": [ {n,s,c}, … ] }`, highest first, ten of them |
| `POST /api/scores` | body `{n,s,c}` → the same shape, after storing |

`n` is up to three characters from the game's own alphabet (`A-Z 0-9 . - *` and
space) with at least one letter or digit, `s` is a whole number, and `c` is
`CH1`–`CH9` or `END`. Stored rows also carry `d`, the date; the game ignores it.

The game enables this only on `*.ruebixqueue.com`. Anywhere else — including
localhost — it sets the endpoint to `null` and stays local. To point it
somewhere else while testing, set `window.RBQ_SCORE_API` before the game loads.

## It is deployed

Set up on 5 December 2026 through the Cloudflare dashboard, and verified from
`ruebixqueue.com` itself:

| | |
|---|---|
| Worker | `ruebixqueue-scores` |
| Binding | `SCORES` → KV namespace `90cba9e0f965489686067263006252c3` |
| Route | `ruebixqueue.com/api/scores*` on the `ruebixqueue.com` zone |

Checked live: a valid POST stored and returned the table, a score of 1235 was
refused with `{"error":"score"}` for not being a multiple of ten, a bad chapter
was refused, and GET reflected the stored row. The test row was then cleared,
so the table starts empty.

`www` has no route. If www ever serves the site, add the second route in
`wrangler.toml` or the dashboard — the worker already accepts www as an origin,
but without a route there is no endpoint there to accept anything.

One thing the setup showed: **a GET succeeds even when the binding is missing**,
because the read path swallows errors and returns an empty list. Only a POST
proves the Worker is really wired up. Don't take `{"scores":[]}` as proof.

## Re-deploying it

The id below is already filled in, so `npx wrangler deploy` from this folder
will deploy over the dashboard version.

This is a **separate Worker** from the one serving the site. A route claims the
one path `/api/scores`, and every other path still goes to the site. That is
deliberate: a mistake here cannot take the site down. PR #12 confirmed that a
`wrangler.toml` in this folder doesn't disturb the site's own build.

Run these from inside `worker/`. They need a Cloudflare login, so they have to
be run by the account's owner.

```sh
npx wrangler login

# 1. the store — one KV namespace, holding a single "top" key
npx wrangler kv namespace create SCORES
#    -> copy the printed id into wrangler.toml

# 2. ship it
npx wrangler deploy
```

Then check it answers:

```sh
curl -s https://ruebixqueue.com/api/scores
# {"scores":[]}

curl -s -X POST https://ruebixqueue.com/api/scores \
  -H 'Content-Type: application/json' \
  --data '{"n":"RUE","s":1230,"c":"CH1"}'
# {"scores":[{"n":"RUE","s":1230,"c":"CH1","d":"…"}]}
```

If `www.ruebixqueue.com` also serves the site, uncomment the second route in
`wrangler.toml`. The worker already accepts www as an origin, but without the
route there is no endpoint there to accept anything.

**Removing a bad entry:** edit the `top` key in the KV namespace from the
Cloudflare dashboard. It is a single JSON array.

## What this protects against, and what it can't

**It cannot stop cheating.** The game runs in the browser, the browser decides
what score to send, and no server-side check changes that. A leaderboard here
is for fun, not for competition.

What it does do is refuse junk and floods:

- the name must be 1–3 characters from the game's alphabet and contain at least
  one letter or digit, so `...` is rejected
- the score must be a whole number, above zero, at most 2,000,000, **and a
  multiple of ten** — every point value the game awards is a multiple of ten
  (0, 50, 100, 200, 300, 400, 500, 1500, 5000, 10000), so this costs nothing and
  turns away invented numbers
- the chapter must be `CH1`–`CH9` or `END`
- bodies over 200 bytes are refused
- a browser on another site is refused by the `Origin` check
- one post per minute per address
- the stored list is capped at 100, so the key stays small

### Known limits, none of them urgent at this traffic

- **A simultaneous pair of submissions can lose one.** The whole table lives in
  one KV key, so a post reads it, appends, and writes it back; two posts landing
  together can overwrite each other. The loss is one score, never corruption.
- **KV is eventually consistent**, so a `GET` moments after a `POST` can return
  the older list. The player doesn't see this, because the `POST` response
  carries the updated table and the game uses it.
- **KV allows about one write per second to the same key**, which is far above
  anything this will see.
- The rate-limit key is `rl:<address>`, so a visitor's address sits in KV for
  sixty seconds. Hashing it would avoid that if it ever matters.
- The `Origin` check only refuses a *wrong* origin. A request with no `Origin`
  header at all — `curl`, say — still passes.

If abuse ever appears, a Cloudflare Rate Limiting rule on the path is the next
step and is cheaper than anything the Worker can do.

## Tests

Run against an in-memory KV shim with working TTL, plus an end-to-end pass with
the real game page driving the endpoint. 38 checks, all passing: routing and
methods, name handling, the score rules including the multiple-of-ten filter and
the ceiling, every chapter label the live game can send (`CH1`–`CH6`, `END`),
oversized and malformed bodies, the origin check, the rate limit and its expiry,
ordering, the ten-row response, the hundred-row cap, and that the response shape
survives the game's own filter.
