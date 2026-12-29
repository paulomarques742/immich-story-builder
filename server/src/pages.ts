import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { one, type Group, type Story } from './db.ts';
import { env } from './env.ts';
import { langOf, t } from './i18n.ts';
import { COVER, groupCover } from './routes/pwa.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Frontend compilado + etiquetas para a pré-visualização de links (WhatsApp, redes sociais). */
export async function pages(app: FastifyInstance) {
  const indexFile = path.join(env.webDist, 'index.html');
  if (!fs.existsSync(indexFile)) { console.warn(`[web] ${indexFile} does not exist: only the API is available`); return; }
  const index = fs.readFileSync(indexFile, 'utf8').replace('<html lang="en"', `<html lang="${env.lang}"`); // a app usa-a se o browser não pedir inglês nem português
  await app.register(fastifyStatic, {
    root: env.webDist, index: false, wildcard: false,
    setHeaders: (res, p) => { res.header('cache-control', /[\\/]assets[\\/]/.test(p) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'); },
  });

  const html = (req: FastifyRequest, o?: { path: string; title: string; desc: string; app: string; image?: string | null }) => {
    if (!o) return index;
    const base = env.publicUrl || `${req.protocol}://${req.host}`;
    const image = o.image && base + o.image;
    const og = Object.entries({ type: 'website', url: base + o.path, title: o.title, description: o.desc, ...(image ? { image } : {}) });
    // Função em vez de string: um "$&" num título não pode ser lido como padrão de substituição.
    return index.replace('href="/manifest.webmanifest"', () => `href="/api/app/${o.app}/manifest"`).replace('href="/icon-180.png"', () => `href="/api/app/${o.app}/icon/180"`).replace(/<title>.*?<\/title>/, () => [
      `<title>${esc(o.title)} | Memoire</title>`, `<meta name="description" content="${esc(o.desc)}">`,
      ...og.map(([k, v]) => `<meta property="og:${k}" content="${esc(v)}">`), `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    ].join('\n'));
  };

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.method !== 'GET') return reply.code(404).send({ error: t(langOf(req), 'Not found') });
    const p = req.url.split('?')[0]!;
    // Um ficheiro de uma versão antiga tem de falhar, e não receber a página HTML em seu lugar.
    if (p.startsWith('/assets/')) return reply.code(404).header('cache-control', 'no-store').type('text/plain').send('Not found');
    reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache');
    // /g/grupo/story é a story aberta dentro do grupo: fica no âmbito da aplicação do grupo.
    const [, inGroup, slug] = /^(?:\/g\/([a-z0-9][a-z0-9-]*))?(?:\/([a-z0-9][a-z0-9-]*))?\/?$/.exec(p) ?? [];
    if (inGroup && !slug) {
      const g = one<Group>('SELECT * FROM share_groups WHERE slug = ?', inGroup);
      if (g) {
        const last = groupCover(g);
        return reply.send(html(req, { path: `/g/${g.slug}`, app: `g/${g.slug}`, title: g.name, desc: (!g.password_hash && g.description) || t(env.lang, 'Stories shared with {name}', { name: g.name }), image: last?.cover && `/api/public/${last.slug}/assets/${last.cover}/thumb?size=preview` }));
      }
    } else if (slug) {
      const s = one<Story & { cover: string | null }>(`SELECT s.*, ${COVER} AS cover FROM stories s WHERE s.slug = ? AND s.published = 1`, slug);
      // Com password, a pré-visualização mostra só o título.
      if (s) return reply.send(html(req, { path: `/${s.slug}`, app: inGroup ? `g/${inGroup}` : `s/${s.slug}`, title: s.title, desc: s.password_hash ? t(env.lang, 'This story is protected by a password') : s.description || s.title, image: !s.password_hash && s.cover ? `/api/public/${s.slug}/assets/${s.cover}/thumb?size=preview` : null }));
    }
    return reply.send(html(req));
  });
}
