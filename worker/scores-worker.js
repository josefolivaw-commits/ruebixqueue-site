/**
 * scores-worker.js — the high-score API for The First Operator.
 *
 * The game calls /api/scores on its own origin (see the "high scores"
 * block in game/index.html):
 *
 *   GET  /api/scores            -> { "scores": [ {n,s,c}, ... ] }   top 10
 *   POST /api/scores  {n,s,c}   -> { "scores": [ {n,s,c}, ... ] }   after storing
 *
 *   n  three characters from the game's own alphabet (A-Z 0-9 . - * space)
 *   s  score, a whole number
 *   c  where the run ended: CH1..CH4, or END for a finished game
 *
 * The game treats the API as optional: it keeps a local top ten in
 * localStorage, gives up after 5 seconds, and swallows every error. So
 * this being down, or absent, costs the player nothing.
 *
 * THIS IS AN UNAUTHENTICATED WRITE ENDPOINT. Anyone who can reach the
 * page can post a score, and nothing here can prove a score was really
 * earned — the game is the client and the client cannot be trusted.
 * What this does instead is refuse to become a dumping ground: it
 * validates hard, caps the score at what the game can actually display,
 * rate-limits per address, and keeps the table small.
 *
 * Deploy notes are in worker/README.md.
 */

const TOP = 10;            // how many the game shows
const KEEP = 200;          // how many rows we retain at all
const MAX_SCORE = 999999;  // the game's score display is six digits
const RATE_WINDOW = 60;    // seconds
const RATE_MAX = 6;        // posts per window per address
const MAX_BODY = 512;      // bytes; a valid body is well under 100

const NAME_OK = /^[A-Z0-9.\-* ]{3}$/;
const CHAPTERS = new Set(['CH1', 'CH2', 'CH3', 'CH4', 'END']);

/** Coerce an untrusted record into a storable one, or explain why not. */
export function sanitize(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'expected a JSON object' };
  }

  // The game pads to three with spaces; anything else is someone else's client.
  const name = String(raw.n == null ? '' : raw.n).toUpperCase().slice(0, 3).padEnd(3, ' ');
  if (!NAME_OK.test(name)) return { error: 'n must be three characters from A-Z 0-9 . - * space' };

  const score = Number(raw.s);
  if (!Number.isFinite(score)) return { error: 's must be a number' };
  const s = Math.floor(score);
  if (s <= 0 || s > MAX_SCORE) return { error: 's must be between 1 and ' + MAX_SCORE };

  const chapter = String(raw.c == null ? '' : raw.c).toUpperCase();
  if (!CHAPTERS.has(chapter)) return { error: 'c must be one of CH1, CH2, CH3, CH4, END' };

  return { record: { n: name, s, c: chapter } };
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function clientKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  // Hashed and salted: a leaderboard has no business storing addresses.
  const salt = (env && env.RATE_SALT) || 'the-first-operator';
  const bytes = new TextEncoder().encode(ip + '|' + salt);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function topScores(env) {
  const { results } = await env.DB
    .prepare('SELECT name AS n, score AS s, chapter AS c FROM scores ORDER BY score DESC, created_at ASC LIMIT ?')
    .bind(TOP)
    .all();
  return (results || []).map((r) => ({ n: r.n, s: r.s, c: r.c }));
}

async function handlePost(request, env) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BODY) return json({ error: 'body too large' }, 413);

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'body too large' }, 413);

  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return json({ error: 'body must be JSON' }, 400);
  }

  const { record, error } = sanitize(raw);
  if (error) return json({ error }, 400);

  const who = await clientKey(request, env);
  const now = Math.floor(Date.now() / 1000);

  const recent = await env.DB
    .prepare('SELECT COUNT(*) AS n FROM scores WHERE ip_hash = ? AND created_at > ?')
    .bind(who, now - RATE_WINDOW)
    .first();
  if (recent && Number(recent.n) >= RATE_MAX) {
    return json({ error: 'too many submissions, try again shortly' }, 429);
  }

  await env.DB.batch([
    env.DB.prepare('INSERT INTO scores (name, score, chapter, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(record.n, record.s, record.c, who, now),
    // Keep the table bounded. The game only ever reads the top ten.
    env.DB.prepare(
      'DELETE FROM scores WHERE id NOT IN (SELECT id FROM scores ORDER BY score DESC, created_at ASC LIMIT ?)'
    ).bind(KEEP),
  ]);

  return json({ scores: await topScores(env) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/scores') {
      return json({ error: 'not found' }, 404);
    }

    try {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return json({ scores: await topScores(env) });
      }
      if (request.method === 'POST') {
        return await handlePost(request, env);
      }
      return new Response(JSON.stringify({ error: 'method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json; charset=utf-8', Allow: 'GET, POST' },
      });
    } catch (e) {
      // Never leak internals to the page; the game ignores the body anyway.
      console.error('scores:', e && e.stack ? e.stack : String(e));
      return json({ error: 'server error' }, 500);
    }
  },
};
