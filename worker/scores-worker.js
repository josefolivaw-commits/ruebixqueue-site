// The First Operator 8-bit — shared high scores for ruebixqueue.com
// Cloudflare Worker (module syntax). Needs one KV namespace bound as SCORES.
// Route it to: ruebixqueue.com/api/scores*  (and www.ruebixqueue.com/api/scores* if the site uses www)
//
// GET  /api/scores  -> { scores: [ {n:"JOE", s:12340, c:"CH2"}, ... ] }   (top 10)
// POST /api/scores  body {n, s, c} -> same shape, after adding the score
//
// Note: any browser game can be sent a made-up score by someone determined. This keeps out
// junk and floods (format checks, a score ceiling, one post per minute per visitor, same-site only).
// You can delete a bad entry by editing the "top" key in the KV namespace in the Cloudflare dashboard.

const KEEP = 100;          // scores stored
const SHOW = 10;           // scores returned
const MAX_SCORE = 2000000; // nobody gets near this legitimately
const ALLOWED = /^https?:\/\/(www\.)?ruebixqueue\.com$/i;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

async function readTop(env) {
  try { const v = await env.SCORES.get('top', 'json'); return Array.isArray(v) ? v : []; }
  catch (e) { return []; }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/scores')) return new Response('Not found', { status: 404 });

    if (request.method === 'GET') {
      const top = await readTop(env);
      return json({ scores: top.slice(0, SHOW) });
    }

    if (request.method === 'POST') {
      const origin = request.headers.get('Origin');
      if (origin && !ALLOWED.test(origin)) return json({ error: 'origin' }, 403);

      const raw = await request.text();
      if (raw.length > 200) return json({ error: 'too long' }, 413);
      let body; try { body = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }

      const n = String(body.n || '').toUpperCase().slice(0, 3);
      const s = Number(body.s);
      const c = String(body.c || '');
      if (!/^[A-Z0-9.\-* ]{1,3}$/.test(n) || !/[A-Z0-9]/.test(n)) return json({ error: 'name' }, 400);
      if (!Number.isInteger(s) || s <= 0 || s > MAX_SCORE || s % 10 !== 0) return json({ error: 'score' }, 400);
      if (!/^(CH[1-9]|END)$/.test(c)) return json({ error: 'chapter' }, 400);

      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const rlKey = 'rl:' + ip;
      if (await env.SCORES.get(rlKey)) return json({ error: 'slow down' }, 429);
      await env.SCORES.put(rlKey, '1', { expirationTtl: 60 });

      const top = await readTop(env);
      top.push({ n, s, c, d: new Date().toISOString().slice(0, 10) });
      top.sort((a, b) => b.s - a.s);
      const kept = top.slice(0, KEEP);
      await env.SCORES.put('top', JSON.stringify(kept));
      return json({ scores: kept.slice(0, SHOW) });
    }

    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST' } });
  }
};
