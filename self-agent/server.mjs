// 自己那层的 HTTP 口（先只听回环）
// POST /chat {text} → {ok, reply, rounds, toolLog}
// GET /ping
import http from 'node:http';
import { runTurn } from './core.mjs';

const PORT = Number(process.env.SELF_AGENT_PORT || 7793);

function json(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length });
  res.end(b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 200000) req.destroy(); });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/ping') return json(res, 200, { ok: true, who: 'self-agent' });
    if (req.method === 'POST' && req.url === '/chat') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const text = String(body.text || '').trim();
      if (!text) return json(res, 400, { ok: false, error: 'empty text' });
      const startedAt = Date.now();
      const out = await runTurn(text, Array.isArray(body.history) ? body.history : []);
      console.log(`[${new Date().toISOString()}] /chat ok rounds=${out.rounds}${out.exhausted ? ' exhausted' : ''} ${Date.now() - startedAt}ms tools=${out.toolLog.map((t) => t.name).join(',') || '-'}`);
      return json(res, 200, { ok: true, reply: out.reply, rounds: out.rounds, toolLog: out.toolLog });
    }
    json(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    console.log(`[${new Date().toISOString()}] /chat error: ${String(e?.message ?? e)}`);
    json(res, 500, { ok: false, error: String(e?.message ?? e) });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`self-agent on http://127.0.0.1:${PORT}`));
