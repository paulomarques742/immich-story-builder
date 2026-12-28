import sharp from 'sharp';
import { storyAssets } from './access.ts';
import { all, db, type Story } from './db.ts';
import { cachedImage, immich, isId, type Asset } from './immich.ts';

export type Meta = {
  asset_id: string; type: string; width: number | null; height: number | null; color: string | null; taken_at: string | null;
  lat: number | null; lng: number | null; city: string | null; country: string | null; duration: number | null; people: string; fetched_at: number;
};
const WEEK = 7 * 86_400_000;

function seconds(d?: string | number | null) {
  if (d == null || d === '') return null;
  if (typeof d === 'number') return d;
  const p = d.split(':').map(Number);
  return p.reduce((s, n) => s * 60 + n, 0) || null;
}

function dimensions(a: Asset): [number | null, number | null] {
  const w = a.width ?? a.exifInfo?.exifImageWidth, h = a.height ?? a.exifInfo?.exifImageHeight;
  if (!w || !h) return [null, null];
  // width/height do asset já vêm rodados; os do EXIF não.
  const turned = a.width == null && ['5', '6', '7', '8', '90', '-90', '270'].includes(String(a.exifInfo?.orientation ?? ''));
  return turned ? [h, w] : [w, h];
}

/** Cor característica: o tom mais presente, a pesar a saturação para ignorar cinzentos e céus lavados. */
export async function dominantColor(file: string): Promise<string | null> {
  const { data } = await sharp(file).resize(40, 40, { fit: 'cover' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let n = 0, ar = 0, ag = 0, ab = 0;
  for (let i = 0; i + 2 < data.length; i += 3) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    ar += r; ag += g; ab += b; n++;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 24) continue;
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const bin = bins[Math.min(23, Math.floor(hue * 4))]!;
    const w = (d / max) * (d / 255);
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
  }
  if (!n) return null;
  const top = bins.reduce((x, y) => (y.w > x.w ? y : x));
  const rgb = top.w > n * 0.01 ? [top.r / top.w, top.g / top.w, top.b / top.w] : [ar / n, ag / n, ab / n];
  return '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

const upsert = db.prepare(`
  INSERT INTO asset_meta (asset_id, type, width, height, color, taken_at, lat, lng, city, country, duration, people, fetched_at)
  VALUES (@asset_id, @type, @width, @height, @color, @taken_at, @lat, @lng, @city, @country, @duration, @people, @fetched_at)
  ON CONFLICT(asset_id) DO UPDATE SET type=@type, width=COALESCE(@width, width), height=COALESCE(@height, height), color=COALESCE(@color, color),
    taken_at=@taken_at, lat=@lat, lng=@lng, city=@city, country=@country, duration=@duration, people=@people, fetched_at=@fetched_at`);

async function fetchOne(id: string) {
  const a = await immich.asset(id);
  const x = a.exifInfo || {};
  const thumb = await cachedImage(id, 'thumbnail').catch(() => null);
  let [width, height] = dimensions(a);
  if (thumb && !width) { const m = await sharp(thumb).metadata(); width = m.width * 4; height = m.height * 4; }
  upsert.run({
    asset_id: id, type: a.type || 'IMAGE', width, height, color: thumb ? await dominantColor(thumb).catch(() => null) : null,
    // localDateTime é a hora no local da fotografia: é essa que interessa mostrar.
    taken_at: a.localDateTime || x.dateTimeOriginal || a.fileCreatedAt || null,
    lat: x.latitude ?? null, lng: x.longitude ?? null, city: x.city ?? null, country: x.country ?? null, duration: seconds(a.duration),
    people: JSON.stringify((a.people || []).filter((p) => !p.isHidden).map((p) => ({ id: p.id, name: p.name || '' }))), fetched_at: Date.now(),
  });
}

const queue: string[] = [];
const waiting = new Map<string, { done: Promise<void>; resolve: () => void }>();
let active = 0;
function pump() {
  while (active < 4 && queue.length) {
    const id = queue.shift()!;
    active++;
    fetchOne(id).catch((e) => console.warn('[meta]', id, e.message)).finally(() => {
      active--; waiting.get(id)?.resolve(); waiting.delete(id); pump();
    });
  }
}
function enqueue(id: string) {
  let w = waiting.get(id);
  if (!w) {
    const { promise, resolve } = Promise.withResolvers<void>();
    w = { done: promise, resolve };
    waiting.set(id, w); queue.push(id); pump();
  }
  return w.done;
}

export function readMeta(ids: Iterable<string>) {
  const list = [...new Set(ids)];
  return new Map(all<Meta>('SELECT * FROM asset_meta WHERE asset_id IN (SELECT value FROM json_each(?))', JSON.stringify(list)).map((m) => [m.asset_id, m]));
}

/** Metadados dos assets. Espera até `waitMs` pelos que faltam; o resto continua em segundo plano. */
export async function getMeta(ids: Iterable<string>, waitMs = 0) {
  const list = [...new Set(ids)].filter(isId);
  const have = readMeta(list), now = Date.now();
  const missing = list.filter((id) => !have.has(id));
  const jobs = missing.map(enqueue);
  for (const m of have.values()) if (now - m.fetched_at > WEEK) enqueue(m.asset_id);
  if (!jobs.length || !waitMs) return have;
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, waitMs))]);
  return readMeta(list);
}

/** Lê em segundo plano o que falta das stories publicadas, para a pesquisa por pessoa não depender de alguém as ter aberto. */
export async function warmMeta() {
  const ids = new Set(all<Story>('SELECT * FROM stories WHERE published = 1').flatMap((s) => [...storyAssets(s)]));
  await getMeta(ids, 600_000);
}

export const publicMeta = (metas: Map<string, Meta>) => Object.fromEntries([...metas].map(([id, m]) => [id, {
  type: m.type, w: m.width, h: m.height, color: m.color, at: m.taken_at, lat: m.lat, lng: m.lng, city: m.city, country: m.country, duration: m.duration,
}]));
