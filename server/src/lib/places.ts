// Lugares de um mapa a partir das fotos. Usado pelo servidor (viewer público) e pelo editor, para darem o mesmo resultado.
export type Spot = { at: string | null; lat: number | null; lng: number | null; city: string | null };
export type Detail = 'exact' | 'area' | 'town';
export type Place = { lat: number; lng: number; n: number; label?: string; photos: string[]; from?: string; to?: string };
export type Places = { places: Place[]; route: number[]; located: number; guessed: number };
type Where = { lat: number; lng: number; city: string | null; guess: boolean };

// Distância mínima entre lugares, em metros, e casas decimais com que as coordenadas saem.
const DETAIL: Record<Detail, { apart: number; digits: number }> = { exact: { apart: 120, digits: 4 }, area: { apart: 1500, digits: 2 }, town: { apart: 9000, digits: 2 } };
const NEAR = 3 * 3_600_000;
const time = (at: string | null) => (at ? Date.parse(`${at.slice(0, 19)}Z`) : NaN);
const has = (s?: Spot): s is Spot & { lat: number; lng: number } => !!s && s.lat != null && s.lng != null && !(s.lat === 0 && s.lng === 0);
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const turn = Math.abs(a.lng - b.lng), r = Math.PI / 180;
  return 6_371_000 * r * Math.hypot(a.lat - b.lat, Math.min(turn, 360 - turn) * Math.cos(((a.lat + b.lat) / 2) * r));
};

/** Onde foi tirada cada foto. As que não têm GPS (as das máquinas fotográficas) ficam no lugar da foto mais próxima no tempo, até 3 horas. */
export function locate(ids: Iterable<string>, meta: Record<string, Spot>): Map<string, Where> {
  const out = new Map<string, Where>(), known: { t: number; w: Where }[] = [], rest: { id: string; t: number }[] = [];
  for (const id of new Set(ids)) {
    const s = meta[id], t = time(s?.at ?? null);
    if (has(s)) { const w = { lat: s.lat, lng: s.lng, city: s.city, guess: false }; out.set(id, w); if (!Number.isNaN(t)) known.push({ t, w }); }
    else if (!Number.isNaN(t)) rest.push({ id, t });
  }
  known.sort((a, b) => a.t - b.t);
  for (const { id, t } of rest) {
    let lo = 0, hi = known.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (known[mid]!.t < t) lo = mid + 1; else hi = mid; }
    const a = known[lo - 1], b = known[lo], k = a && (!b || t - a.t <= b.t - t) ? a : b;
    if (k && Math.abs(k.t - t) <= NEAR) out.set(id, { ...k.w, guess: true });
  }
  return out;
}

/** Junta as fotos em lugares separados entre si, a começar pelos que têm mais fotos. `route` é a ordem das visitas. */
export function placesOf(ids: Iterable<string>, meta: Record<string, Spot>, detail: Detail = 'area', shown?: Set<string>): Places {
  const { apart, digits } = DETAIL[detail], where = locate(ids, meta), round = (n: number) => +n.toFixed(digits);
  type Cell = { lat: number; lng: number; n: number; ids: string[]; seen: string[] };
  const cells = new Map<string, Cell>();
  for (const [id, w] of where) {
    const lat = round(w.lat), lng = round(w.lng), k = `${lat},${lng}`;
    let c = cells.get(k); if (!c) cells.set(k, c = { lat, lng, n: 0, ids: [], seen: [] });
    c.n++; c.ids.push(id); if (!w.guess) c.seen.push(id);
  }
  const groups: Cell[] = [];
  for (const c of [...cells.values()].sort((a, b) => b.n - a.n || a.lat - b.lat || a.lng - b.lng)) {
    let best: Cell | null = null, d = apart;
    for (const g of groups) { const x = metres(g, c); if (x < d) { d = x; best = g; } }
    if (best) { best.n += c.n; best.ids.push(...c.ids); best.seen.push(...c.seen); } else groups.push({ ...c, ids: [...c.ids], seen: [...c.seen] });
  }
  const at = (id: string) => meta[id]?.at ?? '', byTime = (a: string, b: string) => at(a).localeCompare(at(b));
  const list = groups.map((g) => {
    const cities = new Map<string, number>(), days = g.ids.map((id) => at(id).slice(0, 10)).filter(Boolean).sort();
    for (const id of g.seen) { const c = meta[id]!.city; if (c) cities.set(c, (cities.get(c) ?? 0) + 1); }
    g.seen.sort(byTime);
    const place: Place = { lat: g.lat, lng: g.lng, n: g.n, photos: g.ids.filter((id) => !shown || shown.has(id)).sort(byTime) };
    const label = [...cities].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (label) place.label = label; if (days.length) { place.from = days[0]!; place.to = days.at(-1)!; }
    return { place, seen: g.seen };
  }).sort((a, b) => (a.place.from ?? '9').localeCompare(b.place.from ?? '9') || byTime(a.seen[0]!, b.seen[0]!));
  const route: number[] = [];
  for (const { i } of list.flatMap((g, i) => g.seen.filter(at).map((id) => ({ i, t: at(id) }))).sort((a, b) => a.t.localeCompare(b.t))) if (route.at(-1) !== i) route.push(i);
  const guessed = [...where.values()].filter((w) => w.guess).length;
  return { places: list.map((g) => g.place), route, located: where.size - guessed, guessed };
}

type MapContent = { mode?: string; source?: string; detail?: string; asset_ids?: string[]; resolved_markers?: { lat: number | null; lng: number | null; label?: string }[] };
/** Lugares de um bloco de mapa. Sem escolha explícita de fotos contam todas as da story, também as que chegarem depois. */
export function mapPlaces(c: MapContent, storyIds: string[], meta: Record<string, Spot>): Places {
  const detail = c.detail && Object.hasOwn(DETAIL, c.detail) ? (c.detail as Detail) : 'area';
  const p = placesOf(c.source === 'chosen' ? c.asset_ids ?? [] : storyIds, meta, detail, new Set(storyIds));
  if (p.places.length || c.source) return p;
  // Mapas da versão anterior cujas fotos já não têm localização: ficam os pontos guardados.
  const old: Record<string, Spot> = {};
  (c.resolved_markers ?? []).forEach((m, i) => { old[i] = { at: null, lat: m.lat, lng: m.lng, city: m.label || null }; });
  return placesOf(Object.keys(old), old, detail, new Set());
}

/** Lugares a enquadrar ao abrir o mapa: deixa de fora umas poucas fotos (até 5%) a mais de 300 km das outras, como as tiradas em casa antes da viagem. */
export function framed(places: Place[]): Place[] {
  const total = places.reduce((s, p) => s + p.n, 0);
  let best = places, small = Infinity;
  for (const c of places) {
    const near = places.map((p) => ({ p, d: metres(c, p) })).sort((a, b) => a.d - b.d), all = near.at(-1)!.d;
    let sum = 0, i = 0;
    while (sum < total * 0.95) sum += near[i++]!.p.n;
    const d = near[i - 1]!.d;
    if (i < near.length && d < small && d * 3 < all && near[i]!.d > 300_000) { small = d; best = near.slice(0, i).map((x) => x.p); }
  }
  return best;
}

/** Junta pontos que ficariam em cima uns dos outros no ecrã. Devolve grupos de índices, o ponto com mais fotos primeiro. */
export function mergeNear(points: { x: number; y: number; n: number }[], gap: number): number[][] {
  const out: number[][] = [];
  for (const i of points.map((_, k) => k).sort((a, b) => points[b]!.n - points[a]!.n || a - b)) {
    const p = points[i]!;
    let best: number[] | null = null, d = gap;
    for (const g of out) { const q = points[g[0]!]!, x = Math.hypot(p.x - q.x, p.y - q.y); if (x < d) { d = x; best = g; } }
    if (best) best.push(i); else out.push([i]);
  }
  return out;
}
