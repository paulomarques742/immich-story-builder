// Immich simulado, para testes e desenvolvimento sem tocar na biblioteca real.
//   node test/mock-immich.ts [porta] [pasta de imagens opcional, por exemplo test/drawings]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import sharp from 'sharp';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ids = { asset: (n: number) => uid(1000 + n), album: (n: number) => uid(100 + n), person: (n: number) => uid(10 + n) };

const PLACES: [string, number, number][] = [['Ponta Delgada', 37.74, -25.67], ['Sete Cidades', 37.86, -25.79], ['Maia', 37.83, -25.39], ['Furnas', 37.77, -25.31], ['Nordeste', 37.83, -25.14]];
export type MockAsset = Record<string, any> & { id: string; type: string };

export function createMock(imageDir?: string) {
  const images = imageDir ? fs.readdirSync(imageDir).filter((f) => /\.(svg|jpe?g|png)$/.test(f)).sort().map((f) => path.join(imageDir, f)) : [];
  // Os SVG dizem o seu tamanho; as outras imagens levam medidas de câmara, ao alto de três em três.
  const sizes = images.map((f) => /^<svg[^>]* width="(\d+)" height="(\d+)"/.exec(f.endsWith('.svg') ? fs.readFileSync(f, 'utf8').slice(0, 300) : '')?.slice(1).map((x) => Number(x) * 3));
  const make = (n: number, type = 'IMAGE'): MockAsset => {
    const day = Math.floor(n / 5), [city, lat, lng] = PLACES[day % PLACES.length]!;
    const at = `2026-08-${String(8 + day).padStart(2, '0')}T${String(9 + (n % 5) * 2).padStart(2, '0')}:15:00.000Z`;
    const [w, h] = sizes[n % images.length] ?? (n % 3 === 0 ? [3000, 4000] : [4000, 3000]);
    return {
      id: ids.asset(n), type, fileCreatedAt: at, localDateTime: at, originalFileName: `IMG_${n}.jpg`, isFavorite: n % 9 === 0, duration: type === 'VIDEO' ? '0:00:42.000' : null,
      exifInfo: { exifImageWidth: w, exifImageHeight: h, orientation: '1', latitude: lat + n / 1000, longitude: lng, city, country: 'Portugal' },
      people: n % 2 ? [{ id: ids.person(1), name: 'Rosa' }] : n % 3 ? [{ id: ids.person(2), name: 'Tomás' }] : [],
    };
  };
  const assets: MockAsset[] = Array.from({ length: 24 }, (_, i) => make(i, i === 13 ? 'VIDEO' : 'IMAGE'));
  const loose = [make(40), make(41)];
  const albums = [
    { id: ids.album(1), albumName: 'São Miguel 2026', shared: true, assets, updatedAt: '2026-08-20T00:00:00Z' },
    { id: ids.album(2), albumName: 'Aniversário da Rosa', shared: false, assets: Array.from({ length: 6 }, (_, i) => make(50 + i)), updatedAt: '2026-03-01T00:00:00Z' },
  ];
  const calls: string[] = [], smart: string[] = [], uploads: { size: number; body: Buffer }[] = [];
  const all = () => [...albums.flatMap((a) => a.assets), ...loose];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x'), p = url.pathname.replace(/^\/api/, '');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    calls.push(`${req.method} ${p}`);
    const json = (v: unknown, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.headers['x-api-key'] !== 'mock-key') return json({ message: 'Unauthorized' }, 401);
    const albumOut = ({ assets: list, ...a }: any) => ({ ...a, assetCount: list.length, albumThumbnailAssetId: list[0]?.id ?? null });
    let m: RegExpExecArray | null;
    if (p === '/albums' && req.method === 'GET') return json(albums.map(albumOut));
    if (p === '/albums') { const a = { id: ids.album(90), albumName: JSON.parse(body.toString()).albumName, shared: false, assets: [] as MockAsset[], updatedAt: '2026-12-01T00:00:00Z' }; albums.push(a); return json(albumOut(a), 201); }
    if ((m = /^\/albums\/([^/]+)\/assets$/.exec(p))) return json([]);
    if (p === '/search/metadata') {
      const q = JSON.parse(body.toString());
      const list = q.isNotInAlbum ? loose : q.albumIds ? albums.filter((a) => q.albumIds.includes(a.id)).flatMap((a) => a.assets) : all();
      const hit = list.filter((a) => (!q.type || a.type === q.type) && (!q.personIds || a.people.some((x: any) => q.personIds.includes(x.id))));
      return json({ assets: { items: hit.slice((q.page - 1) * q.size, q.page * q.size), nextPage: null } });
    }
    if (p === '/search/smart') {
      // "dog" são as fotos de 5 em 5; o resto da biblioteca não se parece com nada. Uma foto fora de qualquer story vem à frente.
      const q = JSON.parse(body.toString()); smart.push(q.query);
      if (q.personIds) return json({ assets: { items: all().filter((a) => q.personIds.every((x: string) => a.people.some((y: any) => y.id === x))), nextPage: null } });
      const hit = q.page === 1 && /dog|beach/.test(q.query) ? [...loose, ...all().filter((a) => parseInt(a.id.slice(-12), 10) % 5 === (/dog/.test(q.query) ? 0 : 1)).reverse()] : [];
      return json({ assets: { items: hit, nextPage: null } });
    }
    if (p === '/people') return json({ people: [{ id: ids.person(1), name: 'Rosa' }, { id: ids.person(2), name: 'Tomás' }] });
    if (p === '/assets' && req.method === 'POST') {
      uploads.push({ size: body.length, body });
      const a = make(60 + uploads.length); loose.push(a);
      return json({ id: a.id, status: 'created' }, 201);
    }
    if ((m = /^\/(assets|people)\/([^/]+)(\/.*)?$/.exec(p))) {
      const n = parseInt(m[2]!.slice(-12), 10), a = all().find((x) => x.id === m![2]);
      if (m[1] === 'assets' && !a) return json({ message: 'Not found' }, 404);
      if (!m[3]) return json(a);
      if (m[3] === '/thumbnail') {
        const small = url.searchParams.get('size') === 'thumbnail' || m[1] === 'people', px = small ? 250 : 1440;
        const [w, h] = a ? [a.exifInfo.exifImageWidth, a.exifInfo.exifImageHeight] : [1, 1], scale = px / Math.max(w, h);
        const face = images.find((f) => path.basename(f).startsWith(n === 11 ? 'rosa' : 'tomas'));
        const src = images.length ? sharp(!a && face ? face : images[(n % 1000) % images.length]!) : sharp({ create: { width: 400, height: 300, channels: 3, background: { r: (n * 67) % 256, g: (n * 131) % 256, b: 90 } } });
        const out = await src.resize(Math.round(w * scale), Math.round(h * scale), { fit: 'cover' }).jpeg({ quality: 82 }).toBuffer();
        res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(out);
      }
      if (m[3] === '/video/playback') return json({ message: 'sem transcodificação' }, 500);
      if (m[3] === '/original') {
        const data = Buffer.alloc(1000, n % 250), r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (!r) { res.writeHead(200, { 'content-type': a!.type === 'VIDEO' ? 'video/mp4' : 'image/jpeg', 'accept-ranges': 'bytes', 'content-length': 1000 }); return res.end(data); }
        const s = +r[1]!, e = r[2] ? +r[2] : 999;
        res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': `bytes ${s}-${e}/1000`, 'content-length': e - s + 1 }); return res.end(data.subarray(s, e + 1));
      }
    }
    json({ message: `sem mock para ${p}` }, 404);
  });
  return { server, calls, smart, uploads, albums, make };
}

if (import.meta.main) {
  const port = Number(process.argv[2] || 2283);
  createMock(process.argv[3]).server.listen(port, () => console.log(`Immich simulado em http://localhost:${port} (chave: mock-key)`));
}
