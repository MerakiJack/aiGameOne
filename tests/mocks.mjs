// Stand-ins for the two outside services the serverless functions talk to, so their real code
// paths can be tested without a network or a key:
//   mockRedis()      a Redis REST server (the Upstash / Vercel KV wire format)
//   mockAnthropic()  the Messages API, non-streaming and streaming, replying with canned JSON
import http from 'node:http';

const listen = (server) => new Promise(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));
const readBody = (req) => new Promise(r => { let t = ''; req.on('data', c => { t += c; }); req.on('end', () => r(t)); });

export async function mockRedis() {
  const kv = new Map(), z = new Map(), log = [];
  const run = (cmd) => {
    const [op, key, ...a] = cmd.map(String); log.push(cmd.join(' '));
    switch (op.toUpperCase()) {
      case 'GET': return kv.has(key) ? kv.get(key) : null;
      case 'SET': kv.set(key, a[0]); return 'OK';
      case 'INCRBY': { const v = (+kv.get(key) || 0) + +a[0]; kv.set(key, String(v)); return v; }
      case 'INCRBYFLOAT': { const v = (+kv.get(key) || 0) + +a[0]; kv.set(key, String(v)); return String(v); }
      case 'EXPIRE': return 1;
      case 'ZADD': { const gt = a[0] === 'GT', score = +a[gt ? 1 : 0], member = a[gt ? 2 : 1], m = z.get(key) || new Map(); z.set(key, m); if (!gt || !(m.get(member) >= score)) m.set(member, score); return 1; }
      case 'ZRANGE': { const m = [...(z.get(key) || new Map())].sort((p, q) => q[1] - p[1]).slice(+a[0], +a[1] + 1); return m.flatMap(([k, v]) => [k, String(v)]); }
      case 'ZREMRANGEBYRANK': return 0;
      default: throw new Error('mock redis: unsupported ' + op);
    }
  };
  const server = http.createServer(async (req, res) => {
    const body = JSON.parse(await readBody(req) || '[]');
    if (req.headers.authorization !== 'Bearer test-token') { res.writeHead(401); return res.end('{"error":"unauthorized"}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    try { res.end(JSON.stringify(req.url.endsWith('/pipeline') ? body.map(c => ({ result: run(c) })) : { result: run(body) })); }
    catch (e) { res.end(JSON.stringify({ error: String(e) })); }
  });
  return { url: await listen(server), kv, z, log, close: () => server.close() };
}

// `reply(request)` returns the text the "model" writes (or { text, stop_reason, model })
export async function mockAnthropic(reply) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const body = JSON.parse(await readBody(req) || '{}');
    calls.push({ url: req.url, beta: req.headers['anthropic-beta'], body });
    let r = reply(body); if (typeof r === 'string') r = { text: r };
    const model = r.model || body.model, usage = { input_tokens: 900, output_tokens: 60 };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model, content: [{ type: 'text', text: r.text }], stop_reason: r.stop_reason || 'end_turn', stop_sequence: null, usage }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 0 } } });
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    for (let i = 0; i < r.text.length; i += 7) { ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: r.text.slice(i, i + 7) } }); await new Promise(z => setTimeout(z, 2)); }
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: r.stop_reason || 'end_turn', stop_sequence: null }, usage: { output_tokens: 60 } });
    ev('message_stop', {});
    res.end();
  });
  return { url: await listen(server), calls, close: () => server.close() };
}

// call a serverless function directly; returns { status, json, text, headers }
export async function call(handler, { method = 'GET', query = {}, body, headers = {} } = {}) {
  const out = { status: 200, headers: {}, text: '' };
  const res = {
    headersSent: false,
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, status(c) { out.status = c; return res; },
    writeHead(c, h = {}) { out.status = c; for (const k in h) out.headers[k.toLowerCase()] = h[k]; res.headersSent = true; },
    write(t) { out.text += t; }, json(o) { out.json = o; out.text += JSON.stringify(o); res.done(); return res; }, end(t) { if (t) out.text += t; res.done(); },
  };
  const finished = new Promise(r => { res.done = r; });
  const qs = new URLSearchParams(query).toString();
  await handler({ method, url: '/api/x' + (qs ? '?' + qs : ''), query, body, headers: { 'x-forwarded-for': '10.0.0.1', ...headers }, socket: {} }, res);
  await finished;
  return out;
}
