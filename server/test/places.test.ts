import assert from 'node:assert/strict';
import { test } from 'node:test';
import { framed, locate, mapPlaces, mergeNear, placesOf, type Spot } from '../src/lib/places.ts';

const at = (d: number, h: number, m = 0) => `2026-08-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
const spot = (t: string | null, lat: number | null = null, lng: number | null = null, city: string | null = null): Spot => ({ at: t, lat, lng, city });
const km = (n: number) => n / 111.2;

test('fotos próximas dão um só lugar e lugares afastados ficam separados', () => {
  const meta: Record<string, Spot> = {};
  for (let i = 0; i < 40; i++) meta[`a${i}`] = spot(at(1, 10, i), 41.1579 + km(0.02 * (i % 10)), -8.6291, 'Porto');
  for (let i = 0; i < 5; i++) meta[`b${i}`] = spot(at(2, 10, i), 41.55, -8.42 + i / 10_000, 'Braga');
  meta.z = spot(at(3, 9), 41.158, -8.629, 'Porto');
  const p = placesOf(Object.keys(meta), meta);
  assert.deepEqual(p.places.map((x) => [x.label, x.n]), [['Porto', 41], ['Braga', 5]]);
  assert.deepEqual(p.route, [0, 1, 0], 'o percurso volta ao Porto');
  assert.equal(p.places[0]!.lat, 41.16, 'por zona, a coordenada sai arredondada');
  assert.deepEqual([p.places[0]!.from, p.places[0]!.to], ['2026-08-01', '2026-08-03']);
});

test('lugares nunca ficam mais perto do que o pormenor escolhido', () => {
  const meta: Record<string, Spot> = {};
  for (let i = 0; i < 400; i++) meta[i] = spot(at(1 + (i % 20), i % 24), 38.7 + km((i * 37) % 60), -9.1 + km((i * 53) % 60), null);
  for (const [detail, min] of [['exact', 0.12], ['area', 1.5], ['town', 9]] as const) {
    const { places } = placesOf(Object.keys(meta), meta, detail);
    assert.equal(places.reduce((s, x) => s + x.n, 0), 400, 'nenhuma foto se perde');
    places.forEach((a, i) => places.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111.2 >= min * 0.98)));
  }
});

test('foto sem GPS conta no lugar da mais próxima no tempo, até 3 horas', () => {
  const meta = { a: spot(at(1, 10), 41, -8, 'A'), b: spot(at(1, 14), 42, -8, 'B'), perto: spot(at(1, 13)), longe: spot(at(1, 18)), semData: spot(null), zero: spot(at(1, 10), 0, 0) };
  const w = locate(Object.keys(meta), meta);
  assert.equal(w.get('perto')!.city, 'B'); assert.equal(w.has('longe'), false); assert.equal(w.has('semData'), false); assert.equal(w.get('zero')!.city, 'A', '0,0 não é um lugar');
  const p = placesOf(Object.keys(meta), meta);
  assert.deepEqual([p.located, p.guessed, p.places.length], [2, 2, 2]);
  assert.deepEqual(p.places[1]!.photos, ['perto', 'b'], 'por ordem de hora, com as que não têm GPS');
});

test('mapa: antigo passa a usar todas as fotos; só as escolhidas quando assim foi pedido', () => {
  const meta = { a: spot(at(1, 10), 41, -8, 'A'), b: spot(at(2, 10), 42, -8, 'B'), c: spot(at(3, 10), 43, -8, 'C') };
  const old = { mode: 'auto', resolved_markers: [{ lat: 41, lng: -8 }] };
  assert.equal(mapPlaces(old, ['a', 'b'], meta).places.length, 2);
  assert.deepEqual(mapPlaces(old, ['x'], meta).places, [{ lat: 41, lng: -8, n: 1, photos: [] }], 'sem fotos localizadas ficam os pontos guardados');
  const c = mapPlaces({ mode: 'auto', source: 'chosen', asset_ids: ['a', 'c'] }, ['a', 'b'], meta);
  assert.deepEqual(c.places.map((x) => [x.label, x.photos]), [['A', ['a']], ['C', []]], 'uma foto fora da story não é mostrada');
});

test('pinos que se tapariam no ecrã juntam-se', () => {
  assert.deepEqual(mergeNear([{ x: 0, y: 0, n: 1 }, { x: 10, y: 0, n: 5 }, { x: 200, y: 0, n: 2 }], 46), [[1, 0], [2]]);
});

test('enquadramento: poucas fotos muito longe não encolhem o mapa', () => {
  const at = (lat: number, lng: number, n: number) => ({ lat, lng, n, photos: [] }), asia = [at(1.35, 103.8, 300), at(3.15, 101.7, 500), at(13.75, 100.5, 580)], braga = at(41.55, -8.42, 12);
  assert.deepEqual(framed([...asia, braga]).map((p) => p.n).sort((a, b) => a - b), [300, 500, 580]);
  assert.equal(framed([...asia, { ...braga, n: 200 }]).length, 4, 'se forem muitas, entram');
  assert.equal(framed([at(42.23, -8.72, 185), at(42.43, -8.64, 5)]).length, 2, 'um lugar ali perto nunca fica de fora');
  assert.equal(framed(asia).length, 3); assert.equal(framed([braga]).length, 1); assert.equal(framed([]).length, 0);
});
