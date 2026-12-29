import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api, ApiError, get, newId, store } from '../lib/api.ts';
import type { Block, Content, Meta, MetaMap, Story } from '../lib/types.ts';
import { blockPhotos } from '../story/model.ts';
import { t } from '../lib/i18n.ts';

type H = { past: Block[][]; now: Block[]; future: Block[][]; key: string; at: number };
type Act = { t: 'set'; blocks: Block[]; key?: string } | { t: 'load'; blocks: Block[] } | { t: 'undo' } | { t: 'redo' };
function reduce(h: H, a: Act): H {
  switch (a.t) {
    case 'load': return { past: [], now: a.blocks, future: [], key: '', at: 0 };
    case 'undo': return h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future], key: '', at: 0 } : h;
    case 'redo': return h.future.length ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1), key: '', at: 0 } : h;
    case 'set': {
      // Escrever seguido no mesmo campo conta como um só passo para desfazer.
      const merge = !!a.key && a.key === h.key && Date.now() - h.at < 1500;
      return { past: merge ? h.past : [...h.past.slice(-99), h.now], now: a.blocks, future: [], key: a.key ?? '', at: Date.now() };
    }
  }
}

export type SaveState = 'saved' | 'saving' | 'offline' | 'conflict';
type Loaded = { story: Story; blocks: Block[]; new_assets: string[]; meta: MetaMap; pending_contributions: number };
const draftKey = (id: string) => `mv_draft_${id}`;

export function useDoc(id: string) {
  const [h, dispatch] = useReducer(reduce, { past: [], now: [], future: [], key: '', at: 0 });
  const [story, setStory] = useState<Story | null>(null), [meta, setMeta] = useState<MetaMap>({}), [fresh, setFresh] = useState<string[]>([]), [contributions, setContributions] = useState(0);
  const [error, setError] = useState<ApiError | null>(null), [state, setState] = useState<SaveState>('saved'), [recovered, setRecovered] = useState(false);
  const rev = useRef<number | null>(0), saved = useRef<Block[]>([]), now = useRef(h.now), running = useRef<Promise<void> | null>(null), timer = useRef(0), stuck = useRef(false), alive = useRef(true);
  now.current = h.now;

  const load = useCallback(async (ignoreDraft = false) => {
    setError(null);
    try {
      const d = await get<Loaded>(`/stories/${id}`);
      if (!alive.current) return;
      let blocks = d.blocks; stuck.current = false; rev.current = d.story.rev; saved.current = d.blocks;
      const draft = store.get(draftKey(id));
      if (ignoreDraft) store.set(draftKey(id), null);
      else if (draft) {
        const x = JSON.parse(draft) as { rev: number; blocks: Block[] };
        // Alterações que não chegaram ao servidor. Se entretanto a story mudou noutro lado, pergunta-se (conflito).
        blocks = x.blocks; rev.current = x.rev; setRecovered(true);
      }
      setStory(d.story); setMeta(d.meta); setFresh(d.new_assets); setContributions(d.pending_contributions); setState('saved');
      now.current = blocks; dispatch({ t: 'load', blocks });
    } catch (e) { setError(e as ApiError); }
  }, [id]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (running.current) { await running.current; return now.current === saved.current || stuck.current ? undefined : flush(); }
    if (now.current === saved.current || stuck.current) return;
    const blocks = now.current;
    setState('saving');
    running.current = (async () => {
      try {
        const r = await api<{ rev: number }>('PUT', `/stories/${id}/blocks`, { rev: rev.current, blocks });
        rev.current = r.rev; saved.current = blocks;
        if (now.current === blocks) { store.set(draftKey(id), null); setState('saved'); }
        else store.set(draftKey(id), JSON.stringify({ rev: r.rev, blocks: now.current }));
      } catch (e) {
        const s = (e as ApiError).status;
        if (s === 409) { stuck.current = true; setState('conflict'); }
        else { setState('offline'); clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 6000); }
      }
    })();
    await running.current; running.current = null;
  }, [id]);

  useEffect(() => {
    if (!story || h.now === saved.current) { if (story && state === 'saving') setState('saved'); return; }
    store.set(draftKey(id), JSON.stringify({ rev: rev.current, blocks: h.now }));
    if (stuck.current) return;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 800);
  }, [h.now, story?.id]);
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'hidden' || navigator.onLine) void flush(); };
    document.addEventListener('visibilitychange', go); addEventListener('online', go);
    return () => { document.removeEventListener('visibilitychange', go); removeEventListener('online', go); void flush(); };
  }, [flush]);

  const set = useCallback((f: Block[] | ((b: Block[]) => Block[]), key?: string) => {
    const blocks = typeof f === 'function' ? f(now.current) : f;
    if (blocks !== now.current) { now.current = blocks; dispatch({ t: 'set', blocks, key }); }
  }, []);
  const patch = useCallback((bid: string, c: Partial<Content>, key?: string) => set((l) => l.map((b) => (b.id === bid ? { ...b, content: { ...b.content, ...c } } : b)), key && `${bid}:${key}`), [set]);
  const needMeta = useCallback(async (ids: string[]) => {
    const want = ids.filter((x) => !(x in meta));
    if (!want.length) return meta;
    const m = await api<Record<string, Meta>>('POST', '/meta', { ids: want }).catch(() => ({}));
    const all = { ...meta, ...m };
    setMeta((o) => ({ ...o, ...m }));
    return all;
  }, [meta]);
  /** Resolve um conflito: fica esta versão ou a do servidor. */
  const resolve = async (mine: boolean) => { if (mine) { stuck.current = false; rev.current = null; saved.current = []; await flush(); } else await load(true); };
  const importAlbums = async (album_ids: string[]) => {
    await flush();
    if (now.current !== saved.current) throw new ApiError(0, t('There are unsaved changes. Try again in a moment.'));
    const r = await api<{ rev: number; blocks: Block[]; meta: MetaMap }>('POST', `/stories/${id}/import-album`, { album_ids });
    rev.current = r.rev; saved.current = r.blocks; setMeta((m) => ({ ...m, ...r.meta })); set(r.blocks);
    setStory(await get<Loaded>(`/stories/${id}`).then((d) => d.story));
  };
  return { story, setStory, blocks: h.now, meta, needMeta, fresh, setFresh, contributions, setContributions, error, state, recovered, load, set, patch, resolve, importAlbums, undo: () => dispatch({ t: 'undo' }), redo: () => dispatch({ t: 'redo' }), canUndo: !!h.past.length, canRedo: !!h.future.length };
}
export type Doc = ReturnType<typeof useDoc>;

export const gridOf = (ids: string[]): Block => ({ id: newId(), type: 'grid', content: { asset_ids: ids, columns: ids.length === 1 ? 1 : ids.length < 5 ? 2 : 3, gap: 'sm', aspect: ids.length < 5 ? 'landscape' : 'square', caption: '' } });

/** Encaixa fotos novas depois do último bloco com fotos do mesmo dia, ou do dia anterior mais próximo. */
export function fitByDate(blocks: Block[], ids: string[], meta: MetaMap): Block[] {
  const day = (id: string) => meta[id]?.at?.slice(0, 10) ?? '';
  const out = [...blocks];
  for (const [d, list] of Map.groupBy([...ids].sort((a, b) => (meta[a]?.at ?? '').localeCompare(meta[b]?.at ?? '')), day)) {
    let at = out.length;
    if (d) {
      let best = '';
      out.forEach((b, i) => { for (const id of blockPhotos(b)) { const x = day(id); if (x && x <= d && x >= best) { best = x; at = i + 1; } } });
      if (!best) { const firstPhoto = out.findIndex((b) => b.type !== 'hero' && blockPhotos(b).some(day)); if (firstPhoto >= 0) at = firstPhoto; }
    }
    const videos = list.filter((id) => meta[id]?.type === 'VIDEO'), photos = list.filter((id) => meta[id]?.type !== 'VIDEO'), add: Block[] = [];
    for (let i = 0; i < photos.length; i += 9) add.push(gridOf(photos.slice(i, i + 9)));
    for (const v of videos) add.push({ id: newId(), type: 'video', content: { asset_id: v, caption: '', autoplay: false, loop: false } });
    out.splice(at, 0, ...add);
  }
  return out;
}
