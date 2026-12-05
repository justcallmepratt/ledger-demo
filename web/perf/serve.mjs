#!/usr/bin/env node
// Starts the production Next.js server and the mock API edge in front of it, for perf runs.
//
//   node perf/serve.mjs [--port 4300]
//
// next start listens on port+2 (127.0.0.1 only); perf/mock-server.mjs listens on --port, answers
// /api/v1/* with deterministic data and proxies the rest to Next.js with compression. The line
// "mock-server: http://..." is printed once both are ready (Lighthouse CI waits for it).
// Run `pnpm build` first.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = process.argv.slice(2);
const i = args.indexOf('--port');
const PORT = Number(i >= 0 ? args[i + 1] : (process.env.PERF_PORT ?? 4300));
const NEXT_PORT = PORT + 2;

if (!existsSync('.next/BUILD_ID')) {
  console.error('serve: no production build in .next; run "pnpm build" first');
  process.exit(1);
}

const children = [];
const stop = () => {
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
};
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, stop);

const next = spawn(
  'pnpm',
  ['exec', 'next', 'start', '--port', String(NEXT_PORT), '--hostname', '127.0.0.1'],
  {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, NODE_ENV: 'production' },
  },
);
children.push(next);
next.on('exit', (code) => {
  console.error(`serve: next start exited (${code})`);
  process.exit(1);
});

const deadline = Date.now() + 60_000;
for (;;) {
  try {
    const res = await fetch(`http://127.0.0.1:${NEXT_PORT}/`);
    if (res.status < 500) break;
  } catch {
    // not up yet
  }
  if (Date.now() > deadline) {
    console.error('serve: next start did not answer within 60 s');
    stop();
  }
  await new Promise((r) => setTimeout(r, 250));
}

const edge = spawn(
  'node',
  ['perf/mock-server.mjs', '--port', String(PORT), '--upstream', `http://127.0.0.1:${NEXT_PORT}`],
  {
    stdio: 'inherit',
  },
);
children.push(edge);
edge.on('exit', (code) => {
  console.error(`serve: mock-server exited (${code})`);
  for (const c of children) c.kill('SIGTERM');
  process.exit(1);
});
