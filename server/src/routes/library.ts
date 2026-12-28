import type { FastifyInstance } from 'fastify';
import { requireUser } from '../access.ts';
import { immich, sendImage, sendStream, SIZES, type Asset, type Size } from '../immich.ts';

const slim = (a: Asset) => ({ id: a.id, type: a.type, at: a.localDateTime || a.fileCreatedAt || null, favorite: !!a.isFavorite, duration: a.duration || null });
type Id = { Params: { id: string } };

// Biblioteca do Immich para quem cria stories
export default async function (app: FastifyInstance) {
  app.addHook('onRequest', async (req) => { requireUser(req); });

  app.get<{ Querystring: { shared?: string } }>('/albums', async (req) => (await immich.albums(req.query.shared === 'true'))
    .map((a) => ({ id: a.id, name: a.albumName, count: a.assetCount ?? 0, cover: a.albumThumbnailAssetId || null, updated: a.updatedAt || '' }))
    .sort((a, b) => b.updated.localeCompare(a.updated)));
  app.get<Id>('/albums/:id/assets', async (req) => (await immich.albumAssets(req.params.id)).map(slim));
  app.get<{ Querystring: { type?: string } }>('/loose', async (req) =>
    (await immich.search({ isNotInAlbum: true, ...(req.query.type ? { type: req.query.type } : {}) }, 200)).map(slim));
  app.get('/people', async () => (await immich.people()).map((p) => ({ id: p.id, name: p.name })));
  app.get<Id>('/people/:id/assets', async (req) => (await immich.search({ personIds: [req.params.id] }, 500)).map(slim));
  app.get<Id>('/people/:id/thumb', (req, reply) => sendImage(req, reply, req.params.id, 'person', 'private, max-age=604800'));

  app.get<Id & { Querystring: { size?: string } }>('/assets/:id/thumb', (req, reply) =>
    sendImage(req, reply, req.params.id, SIZES.includes(req.query.size as Size) ? req.query.size as Size : 'thumbnail', 'private, max-age=604800'));
  app.get<Id>('/assets/:id/video', (req, reply) => sendStream(req, reply, req.params.id, 'video'));
  app.get<Id>('/assets/:id/original', (req, reply) => sendStream(req, reply, req.params.id, 'original'));
}
