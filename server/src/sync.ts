import { randomUUID } from 'node:crypto';
import { storyAssets } from './access.ts';
import { appendBlocks, remember } from './content.ts';
import { all, one, parseJson, run, type Story } from './db.ts';
import { immich, type Asset } from './immich.ts';

const versions = new Map<string, string>(); // última versão vista de cada álbum, para só pedir os que mudaram

export async function syncOnce() {
  const stories = all<Story>("SELECT * FROM stories WHERE sync_mode != 'manual' AND json_array_length(immich_album_ids) > 0");
  if (!stories.length) return;
  const albums = new Map((await immich.albums()).concat(await immich.albums(true)).map((a) => [a.id, `${a.updatedAt}/${a.assetCount}`]));
  const loaded = new Map<string, Promise<Asset[]>>();

  for (const s of stories) {
    try {
      const fresh = new Map<string, Asset>();
      for (const albumId of parseJson<string[]>(s.immich_album_ids, [])) {
        const v = albums.get(albumId), key = `${s.id}/${albumId}`;
        if (v && versions.get(key) === v) continue;
        if (!loaded.has(albumId)) loaded.set(albumId, immich.albumAssets(albumId));
        const assets = await loaded.get(albumId)!;
        const known = new Set(all<{ asset_id: string }>('SELECT asset_id FROM story_assets WHERE story_id = ?', s.id).map((r) => r.asset_id));
        // Primeira passagem por este álbum: serve só de ponto de partida, não é "tudo novo".
        const first = !one('SELECT 1 FROM story_assets WHERE story_id = ? AND album_id = ?', s.id, albumId);
        const used = storyAssets(s);
        if (!first) for (const a of assets) if (!known.has(a.id) && !used.has(a.id)) fresh.set(a.id, a);
        remember(s.id, albumId, assets.map((a) => a.id));
        if (v) versions.set(key, v);
      }
      if (!fresh.size) continue;
      const list = [...fresh.values()].sort((a, b) => (a.fileCreatedAt || '').localeCompare(b.fileCreatedAt || ''));
      console.log(`[sync] "${s.title}": ${list.length} foto(s) nova(s)`);
      if (s.sync_mode === 'auto') {
        const photos = list.filter((a) => a.type !== 'VIDEO').map((a) => a.id);
        appendBlocks(s.id, [
          ...(photos.length ? [{ type: 'grid', content: { asset_ids: photos, columns: photos.length === 1 ? 1 : 3, gap: 'sm', aspect: 'square' } }] : []),
          ...list.filter((a) => a.type === 'VIDEO').map((a) => ({ type: 'video', content: { asset_id: a.id, caption: '' } })),
        ]);
      } else {
        run('INSERT INTO sync_notifications (id, story_id, new_asset_ids) VALUES (?, ?, ?)', randomUUID(), s.id, JSON.stringify(list.map((a) => a.id)));
      }
    } catch (err) {
      console.error(`[sync] "${s.title}":`, (err as Error).message);
    }
  }
}
