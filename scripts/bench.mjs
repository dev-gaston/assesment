#!/usr/bin/env node
/**
 * API micro-benchmark against a running instance.
 *   node scripts/bench.mjs http://localhost:8080 [--seed 300]
 * Seeds N documents for Alice (shared with Bob), then measures the hot
 * endpoints with autocannon. Reports req/s and p50/p99 latency.
 */
import autocannon from 'autocannon';

const base = process.argv[2] ?? 'http://localhost:8080';
const seedIdx = process.argv.indexOf('--seed');
const SEED = seedIdx > 0 ? Number(process.argv[seedIdx + 1]) : 300;
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'ajaia-docs' };

async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ email, password: 'password123' }),
  });
  if (!res.ok) throw new Error(`login ${email}: ${res.status}`);
  return res.headers.get('set-cookie').split(';')[0];
}

const para = '<p>' + 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(20) + '</p>';
const body = `<h1>Report</h1>${para.repeat(40)}<ul>${'<li><p>item</p></li>'.repeat(30)}</ul>`; // ~50 KB

const alice = await login('alice@ajaia.dev');
const ids = [];
for (let i = 0; i < SEED; i++) {
  const r = await fetch(`${base}/api/documents`, {
    method: 'POST',
    headers: { ...H, Cookie: alice },
    body: JSON.stringify({ title: `Bench ${i}`, content: body }),
  });
  ids.push((await r.json()).document.id);
}
const target = ids[0];
await fetch(`${base}/api/documents/${target}/collaborators`, {
  method: 'POST',
  headers: { ...H, Cookie: alice },
  body: JSON.stringify({ email: 'bob@ajaia.dev', role: 'editor' }),
});
console.log(`seeded ${SEED} docs of ~${Math.round(body.length / 1024)} KB`);

function run(title, { path = '/', ...opts }) {
  return new Promise((resolve) => {
    // autocannon has no top-level `path` option: it must be part of the URL.
    autocannon({ url: base + path, connections: 20, duration: 8, ...opts }, (err, r) => {
      if (err) throw err;
      const row = {
        endpoint: title,
        'req/s': Math.round(r.requests.average),
        p50_ms: r.latency.p50,
        p99_ms: r.latency.p99,
        errors: r.errors + r.non2xx,
        'KB/resp': Math.round(r.throughput.total / Math.max(1, r.requests.total) / 1024),
      };
      resolve(row);
    });
  });
}

let version = 1;
const results = [];
results.push(
  await run('GET /api/documents (list)', {
    path: '/api/documents',
    headers: { Cookie: alice, 'Accept-Encoding': 'gzip' },
  }),
);
results.push(
  await run('GET /api/documents/:id (50KB)', {
    path: `/api/documents/${target}`,
    headers: { Cookie: alice, 'Accept-Encoding': 'gzip' },
  }),
);
// Sequential-version PATCH: each request reads the current version first, as the client does.
results.push(
  await run('PATCH /api/documents/:id (save)', {
    path: `/api/documents/${ids[1]}`,
    connections: 1,
    requests: [
      {
        method: 'PATCH',
        headers: { ...H, Cookie: alice },
        setupRequest: (req) => ({ ...req, body: JSON.stringify({ content: body, baseVersion: version }) }),
        onResponse: (status, resBody) => {
          if (status === 200) version = JSON.parse(resBody).document.version;
        },
      },
    ],
  }),
);
results.push(await run('GET /api/health', { path: '/api/health' }));
console.table(results);
