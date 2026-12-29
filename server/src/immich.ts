import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { FastifyReply, FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { env } from './env.ts';
import { t } from './i18n.ts';

export type Asset = {
  id: string; type: 'IMAGE' | 'VIDEO' | string; fileCreatedAt?: string; localDateTime?: string; duration?: string;
  isFavorite?: boolean; width?: number; height?: number; originalFileName?: string;
  exifInfo?: Record<string, any>; people?: { id: string; name?: string; isHidden?: boolean }[]; tags?: any[];
};
export type Album = { id: string; albumName: string; shared?: boolean; assetCount?: number; updatedAt?: string; albumThumbnailAssetId?: string | null; assets?: Asset[] };

export class ImmichError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

// Os ids vêm do URL do cliente: só aceitamos UUIDs, para nunca construir outro caminho da API.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);

async function call(p: string, init: RequestInit & { timeout?: number } = {}) {
  const { timeout = 30_000, ...rest } = init;
  const signals = [rest.signal, timeout ? AbortSignal.timeout(timeout) : null].filter((s): s is AbortSignal => !!s);
  let res: Response;
  try {
    res = await fetch(`${env.immichUrl}/api${p}`, {
      ...rest, signal: AbortSignal.any(signals), headers: { 'x-api-key': env.immichKey, ...(rest.headers as object) },
    });
  } catch (err: any) {
    if (rest.signal?.aborted) throw err;
    throw new ImmichError(502, `Immich inacessível: ${err.cause?.code || err.message}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new ImmichError(res.status, `Immich ${res.status} em ${p.split('?')[0]}: ${body.slice(0, 200)}`);
  }
  return res;
}
const json = async <T>(p: string, init?: RequestInit) => (await call(p, init)).json() as Promise<T>;
const post = <T>(p: string, body: unknown, method = 'POST') =>
  json<T>(p, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

export const immich = {
  // Filtra-se aqui: o parâmetro do Immich mudou de nome entre versões (shared, isShared) e o antigo é ignorado sem erro.
  albums: async (shared?: boolean) => { const list = await json<Album[]>('/albums'); return shared ? list.filter((a) => a.shared) : list; },
  asset: (id: string) => json<Asset>(`/assets/${id}`),

  async search(body: Record<string, unknown>, max = Infinity): Promise<Asset[]> {
    const out: Asset[] = [];
    for (let page = 1; out.length < max; page++) {
      const size = Math.min(1000, max);
      const { assets } = await post<{ assets: { items: Asset[]; nextPage?: string | null } }>('/search/metadata', { size, page, ...body });
      out.push(...(assets?.items || []));
      if (!assets?.items?.length || assets.items.length < size) break;
    }
    return out;
  },

  /** Ids das fotos da biblioteca mais parecidas com o texto, da melhor para a pior. */
  async similar(query: string, pages: number, personIds?: string[]): Promise<string[]> {
    const parts = await Promise.all(Array.from({ length: pages }, (_, i) => post<{ assets: { items: Asset[] } }>('/search/smart', { query, size: 1000, page: i + 1, personIds })));
    return parts.flatMap((p) => (p.assets?.items || []).map((a) => a.id));
  },

  async albumAssets(albumId: string): Promise<Asset[]> {
    let items: Asset[];
    try {
      items = await immich.search({ albumIds: [albumId], withExif: true, withPeople: true });
    } catch (err) {
      console.warn('[immich] album search failed, using the album endpoint:', (err as Error).message);
      items = (await json<Album>(`/albums/${albumId}`)).assets || [];
    }
    return items.filter((a) => a.type === 'IMAGE' || a.type === 'VIDEO');
  },

  async albumsAssets(ids: string[]) {
    const seen = new Map<string, Asset>();
    for (const id of ids) for (const a of await immich.albumAssets(id)) if (!seen.has(a.id)) seen.set(a.id, a);
    return [...seen.values()].sort((a, b) => (a.fileCreatedAt || '').localeCompare(b.fileCreatedAt || ''));
  },

  async people() {
    const { people } = await json<{ people: { id: string; name: string; isHidden?: boolean }[] }>('/people?size=500&withHidden=false');
    return (people || []).filter((p) => !p.isHidden);
  },

  async thumbBase64(assetId: string) {
    return (await fsp.readFile(await cachedImage(assetId, 'preview'))).toString('base64');
  },

  /** Envia um ficheiro em disco para o Immich sem o carregar em memória. */
  async upload(file: string, meta: { name: string; mime: string; createdAt: string; deviceAssetId: string }) {
    const form = new FormData();
    form.append('assetData', await fs.openAsBlob(file, { type: meta.mime }), meta.name);
    form.append('deviceAssetId', meta.deviceAssetId);
    form.append('deviceId', 'memoire-contribution');
    form.append('fileCreatedAt', meta.createdAt);
    form.append('fileModifiedAt', meta.createdAt);
    const { id } = await json<{ id: string }>('/assets', { method: 'POST', body: form, timeout: 600_000 } as RequestInit);
    if (!id) throw new ImmichError(502, 'Immich did not return the file id');
    return id;
  },

  async addToContribAlbum(assetId: string) {
    const existing = (await immich.albums()).find((a) => a.albumName === env.contribAlbum);
    const album = existing ?? await post<Album>('/albums', { albumName: env.contribAlbum, description: t(env.lang, 'Photos sent by guests through Memoire') });
    await post(`/albums/${album.id}/assets`, { ids: [assetId] }, 'PUT');
  },
};

// ── Cache de imagens em disco ─────────────────────────────────────

export type Size = 'thumbnail' | 'medium' | 'preview' | 'person';
export const SIZES: Size[] = ['thumbnail', 'medium', 'preview'];
const cacheDir = path.join(env.dataDir, 'cache');
fs.mkdirSync(cacheDir, { recursive: true });
const inflight = new Map<string, Promise<string>>();

/** Caminho em disco da imagem pedida; vai ao Immich só na primeira vez. Pedidos simultâneos partilham o mesmo download. */
export async function cachedImage(id: string, size: Size): Promise<string> {
  if (!isId(id)) throw new ImmichError(400, 'invalid id');
  const file = path.join(cacheDir, id.slice(0, 2), `${id}-${size}`);
  try {
    const st = await fsp.stat(file);
    // A data de modificação serve de "último uso" para a limpeza; basta actualizar uma vez por dia.
    if (Date.now() - st.mtimeMs > 86_400_000) fsp.utimes(file, new Date(), new Date()).catch(() => {});
    return file;
  } catch { /* ainda não está em cache */ }

  let job = inflight.get(file);
  if (!job) {
    job = (async () => {
      let data: Buffer;
      if (size === 'medium') {
        data = await sharp(await cachedImage(id, 'preview')).rotate().resize({ width: 800, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      } else {
        const url = size === 'person' ? `/people/${id}/thumbnail` : `/assets/${id}/thumbnail?size=${size}`;
        data = Buffer.from(await (await call(url)).arrayBuffer());
      }
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, file);
      return file;
    })().finally(() => inflight.delete(file));
    inflight.set(file, job);
  }
  return job;
}

export async function pruneCache() {
  const files: { f: string; size: number; at: number }[] = [];
  for (const d of await fsp.readdir(cacheDir, { withFileTypes: true, recursive: true })) {
    if (!d.isFile()) continue;
    const f = path.join(d.parentPath, d.name);
    const st = await fsp.stat(f).catch(() => null);
    if (st) files.push({ f, size: st.size, at: st.mtimeMs });
  }
  let total = files.reduce((s, x) => s + x.size, 0);
  if (total <= env.cacheMaxBytes) return;
  files.sort((a, b) => a.at - b.at);
  for (const x of files) {
    if (total <= env.cacheMaxBytes * 0.9) break;
    await fsp.rm(x.f, { force: true });
    total -= x.size;
  }
}

function sniff(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'image/avif';
  return 'application/octet-stream';
}

export async function sendImage(req: FastifyRequest, reply: FastifyReply, id: string, size: Size, cache: string) {
  const etag = `"${id}-${size}"`;
  reply.header('cache-control', cache).header('etag', etag).header('vary', 'cookie');
  const buf = req.headers['if-none-match'] === etag ? null : await fsp.readFile(await cachedImage(id, size));
  return buf ? reply.type(sniff(buf)).send(buf) : reply.code(304).send();
}

// ── Vídeo e originais: passagem directa, com suporte de Range ─────

export async function sendStream(req: FastifyRequest, reply: FastifyReply, id: string, kind: 'video' | 'original', download = false) {
  if (!isId(id)) throw new ImmichError(400, 'invalid id');
  const abort = new AbortController();
  reply.raw.on('close', () => abort.abort());
  const headers: Record<string, string> = req.headers.range ? { range: req.headers.range } : {};
  const get = (p: string) => call(`/assets/${id}/${p}`, { headers, signal: abort.signal, timeout: 0 });

  let res: Response;
  try {
    // Sem transcodificação no Immich, /video/playback falha: o ficheiro original serve na maioria dos casos.
    res = kind === 'video' ? await get('video/playback').catch((e) => { if (abort.signal.aborted) throw e; return get('original'); }) : await get('original');
  } catch (err) {
    if (abort.signal.aborted) return reply;
    throw err;
  }

  reply.code(res.status).header('cache-control', 'private, max-age=3600');
  for (const h of ['content-type', 'content-range', 'accept-ranges', 'content-length', 'last-modified']) {
    const v = res.headers.get(h);
    if (v) reply.header(h, v);
  }
  if (download) reply.header('content-disposition', res.headers.get('content-disposition')?.replace(/^inline/i, 'attachment') || 'attachment');
  if (!res.body) return reply.send();
  const stream = Readable.fromWeb(res.body as ReadableStream);
  stream.on('error', () => reply.raw.destroy());
  return reply.send(stream);
}
