import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { HttpError } from './access.ts';
import { db } from './db.ts';
import { checkEnv, env } from './env.ts';
import { langOf, t, type Vars } from './i18n.ts';
import { ImmichError, pruneCache } from './immich.ts';
import { warmMeta } from './meta.ts';
import { pages } from './pages.ts';
import { pushOnce } from './push.ts';
import auth from './routes/auth.ts';
import contributions, { cleanUploads } from './routes/contributions.ts';
import library from './routes/library.ts';
import manage from './routes/manage.ts';
import publicRoutes from './routes/public.ts';
import pwa from './routes/pwa.ts';
import search from './routes/search.ts';
import stories from './routes/stories.ts';
import { syncOnce } from './sync.ts';

checkEnv();

const app = Fastify({
  bodyLimit: 8 * 1024 * 1024,
  // Só confia em cabeçalhos de proxy vindos da rede privada (cloudflared, nginx no mesmo servidor).
  trustProxy: ['loopback', 'linklocal', 'uniquelocal'],
  routerOptions: { ignoreTrailingSlash: true },
});

app.setErrorHandler((err: any, req, reply) => {
  if (reply.raw.headersSent) return reply.raw.destroy();
  const say = (msg: string, vars?: Vars) => t(langOf(req), msg, vars);
  if (err instanceof HttpError) return reply.code(err.status).send({ error: say(err.message, err.vars) });
  if (err instanceof ImmichError) {
    console.error('[immich]', req.url.split('?')[0], err.message);
    // Um 401 do Immich é um problema de configuração, não da sessão de quem está a usar a app.
    return reply.code(err.status === 404 || err.status === 400 ? err.status : 502).header('cache-control', 'no-store').send({ error: say('Immich didn’t respond as expected') });
  }
  if (err.statusCode === 429) return reply.code(429).send({ error: say('Too many requests. Wait a few minutes and try again.') });
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: say('Invalid request') });
  console.error('[error]', req.method, req.url.split('?')[0], err);
  return reply.code(500).send({ error: say('Unexpected server error') });
});

app.addHook('onRequest', async (_req, reply) => {
  reply.headers({
    'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN',
    'content-security-policy': "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
  });
});

await app.register(cookie);
await app.register(rateLimit, { global: false });
app.get('/healthz', async () => { db.prepare('SELECT 1').get(); return { ok: true }; });
await app.register(async (api: FastifyInstance) => {
  for (const r of [auth, stories, publicRoutes, search, pwa, manage, contributions]) await api.register(r);
  await api.register(library, { prefix: '/immich' });
}, { prefix: '/api' });
await pages(app);

await app.listen({ port: env.port, host: '0.0.0.0' });
console.log(`Memoire is running on port ${env.port}`);

const every = (ms: number, name: string, fn: () => Promise<unknown>) => {
  let busy = false;
  const tick = () => { if (busy) return; busy = true; fn().catch((e) => console.error(`[${name}]`, e.message)).finally(() => { busy = false; }); };
  setTimeout(tick, Math.min(ms, 10_000)).unref();
  setInterval(tick, ms).unref();
};
every(env.syncMinutes * 60_000, 'sync', syncOnce);
every(60_000, 'push', pushOnce);
every(3_600_000, 'metadata', warmMeta);
every(3_600_000, 'cleanup', async () => { await cleanUploads(); await pruneCache(); });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    setTimeout(() => process.exit(0), 5000).unref();
    app.close().finally(() => { db.close(); process.exit(0); });
  });
}
