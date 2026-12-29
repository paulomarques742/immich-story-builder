import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { framed, mergeNear, type Place } from '../../../server/src/lib/places.ts';
import { count, locale, t } from '../lib/i18n.ts';

// Um só fornecedor de mapas, sem chave; os estilos são filtros de cor em CSS (.skin-*).
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const GAP = 46; // distância mínima entre pinos, em píxeis

type Props = {
  places: Place[]; route?: number[] | null; skin?: string; routeColor?: string; center?: [number, number]; zoom?: number; closest?: number; still?: boolean; label?: string;
  onView?: (center: [number, number], zoom: number) => void; onPin?: (lat: number, lng: number) => void;
  onPlace?: (p: PlaceView) => void;
};
/** O que se abre ao tocar num pino. `zoom` só existe quando o pino junta vários lugares. */
export type PlaceView = { title: string; dates: string; photos: string[]; zoom?: () => void };
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dates = (g: Place[]) => { const a = g.map((p) => p.from).filter(Boolean).sort()[0], b = g.map((p) => p.to).filter(Boolean).sort().at(-1); return !a ? '' : a === b ? day(a) : t('{from} to {to}', { from: day(a), to: day(b!) }); };

export default function MapView({ places, route, skin = 'standard', routeColor, center, zoom, closest = 14, still, label, onView, onPin, onPlace }: Props) {
  const box = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null), layer = useRef<L.LayerGroup>(null), quiet = useRef(true), moved = useRef(false), fit = useRef(() => {}), cb = useRef({ onView, onPin, onPlace });
  cb.current = { onView, onPin, onPlace };
  const touch = matchMedia('(pointer: coarse)').matches, editing = !!(onView || onPin);
  const [awake, setAwake] = useState(!touch || editing);
  const wake = () => { const m = map.current!; if (!still) { m.dragging.enable(); m.touchZoom.enable(); setAwake(true); } };
  const at = JSON.stringify([places, route, center, zoom, closest]);

  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: !still && !touch, scrollWheelZoom: editing, dragging: !still && (!touch || editing), touchZoom: !still && editing, doubleClickZoom: !still, keyboard: !still, boxZoom: false, tapHold: false, attributionControl: true });
    m.attributionControl.setPrefix(false);
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(m);
    map.current = m; layer.current = L.layerGroup().addTo(m);
    // Só conta como escolha de vista o que a pessoa mexe; mudar o tamanho da janela volta a enquadrar os pontos.
    m.on('dragstart zoomstart', () => { if (!quiet.current) moved.current = true; });
    m.on('moveend', () => { if (!quiet.current && moved.current) { const c = m.getCenter(); cb.current.onView?.([+c.lat.toFixed(5), +c.lng.toFixed(5)], m.getZoom()); } });
    m.on('click', (e) => cb.current.onPin?.(+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)));
    const ro = new ResizeObserver(() => { m.invalidateSize({ pan: false }); if (!moved.current) fit.current(); });
    ro.observe(box.current!);
    return () => { ro.disconnect(); m.remove(); };
  }, []);

  useEffect(() => {
    const m = map.current!, g = layer.current!, pts = places.map((p) => L.latLng(p.lat, p.lng));
    let settle = 0;
    fit.current = () => {
      quiet.current = true; clearTimeout(settle);
      if (center) m.setView(center, zoom ?? 12, { animate: false });
      else if (pts.length > 1) m.fitBounds(L.latLngBounds(framed(places).map((p) => [p.lat, p.lng])), { paddingTopLeft: [36, 36], paddingBottomRight: [36, m.dragging.enabled() || still ? 36 : 84], maxZoom: closest, animate: false });
      else m.setView(pts[0] ?? [39.5, -8.2], pts.length ? zoom ?? 12 : 6, { animate: false });
      settle = window.setTimeout(() => { quiet.current = false; }, 300);
    };
    moved.current = false; fit.current();

    // Os pontos próximos juntam-se num só pino; ao aproximar o mapa, separam-se.
    const draw = () => {
      g.clearLayers();
      const px = pts.map((p) => m.project(p, m.getZoom())), groups = mergeNear(px.map((p, i) => ({ x: p.x, y: p.y, n: places[i]!.n })), still ? 28 : GAP), of: number[] = [];
      groups.forEach((l, i) => l.forEach((x) => { of[x] = i; }));
      const steps = (route ?? []).map((i) => of[i]!).filter((x, i, l) => x !== l[i - 1]).map((i) => pts[groups[i]![0]!]!);
      if (steps.length > 1) L.polyline(steps, { color: routeColor || 'var(--accent)', weight: still ? 5 : 4, opacity: 0.9, lineJoin: 'round', interactive: false }).addTo(g);

      const view = m.getPixelBounds(), taken: [number, number, number, number][] = [], names = new Set<string>();
      const size = (l: number[]) => { const n = l.reduce((s, i) => s + places[i]!.n, 0); return n < 2 ? 22 : Math.round((still ? 18 : 28) + 6 * Math.log10(n)); };
      for (const l of groups) { const p = px[l[0]!]!, r = size(l) / 2; taken.push([p.x - r, p.y - r, p.x + r, p.y + r]); }
      groups.forEach((l) => {
        const own = l.map((i) => places[i]!), first = own[0]!, n = own.reduce((s, p) => s + p.n, 0), px0 = px[l[0]!]!, d = size(l), name = first.label ?? '';
        const icon = L.divIcon({ className: `pin ${n > 1 ? 'many' : ''}`, iconSize: [d, d], html: n > 1 && !still ? String(n) : '' });
        const text = [name, n > 1 ? count(n, 'photo') : ''].filter(Boolean).join(', ');
        const photos = own.flatMap((p) => p.photos), opens = !!cb.current.onPlace && photos.length > 0;
        const pin = L.marker(pts[l[0]!]!, { icon, draggable: !!cb.current.onPin, interactive: opens || !still, keyboard: opens || !still, title: text, riseOnHover: true }).addTo(g);
        pin.on('dragend', () => { const x = pin.getLatLng(); cb.current.onPin?.(+x.lat.toFixed(6), +x.lng.toFixed(6)); });
        if (!cb.current.onPin) pin.on('click keydown', (e) => {
          // Sem preventDefault, a mesma tecla carregava logo no botão de fechar da janela que se abre.
          if (e.type === 'keydown') { const k = (e as L.LeafletKeyboardEvent).originalEvent; if (k.key !== 'Enter') return; k.preventDefault(); }
          const zoom = l.length > 1 && !still && m.getZoom() < 17 ? () => { wake(); m.fitBounds(L.latLngBounds(l.map((i) => pts[i]!)), { padding: [50, 50], maxZoom: 18 }); } : undefined;
          if (opens) cb.current.onPlace!({ title: name || t('Photos from this place'), dates: dates(own), photos, zoom }); else zoom?.();
        });
        // Nomes só onde cabem, sem tapar pinos nem outros nomes.
        if (!name || names.has(name)) return;
        const w = name.length * 8 + 22, sides = (['right', 'left'] as const).map((dir) => [dir, dir === 'right' ? px0.x + d / 2 + 4 : px0.x - d / 2 - 4 - w] as const);
        for (const [dir, x] of sides) {
          const r: [number, number, number, number] = [x, px0.y - 14, x + w, px0.y + 14];
          if (r[0] < view.min!.x || r[2] > view.max!.x || taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) continue;
          taken.push(r); names.add(name);
          pin.bindTooltip(document.createTextNode(name) as unknown as HTMLElement, { permanent: true, direction: dir, offset: [dir === 'right' ? d / 2 + 2 : -d / 2 - 2, 0], className: 'pin-label' });
          break;
        }
      });
    };
    draw(); m.on('zoomend', draw);
    return () => { clearTimeout(settle); m.off('zoomend', draw); };
  }, [at, routeColor]);

  return <div className={`map skin-${skin}`} role="group" aria-label={label || t('Map')}>
    <div className="map-box" ref={box} />
    {!awake && !still && <button type="button" className="map-wake" onClick={wake}><span>{t('Tap to move the map')}</span></button>}
  </div>;
}
