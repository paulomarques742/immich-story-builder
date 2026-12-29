import { useCallback, useEffect, useRef, useState } from 'react';
import { lang, locale, t } from './i18n.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* modo privado ou sem espaço */ } },
};

const newId = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (+c / 4)))).toString(16));
export { newId };
// Identifica este browser nos gostos, sem conta (mesma chave da versão anterior).
let visitorId = store.get('mv_fingerprint');
if (!visitorId) { visitorId = newId(); store.set('mv_fingerprint', visitorId); }

export async function api<T = any>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const bin = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method, credentials: 'same-origin', body: body === undefined ? undefined : bin ? body : JSON.stringify(body), ...init,
      headers: { 'x-visitor': visitorId!, 'x-lang': lang, ...(body === undefined ? {} : { 'content-type': bin ? 'application/octet-stream' : 'application/json' }) },
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, t('No connection to the server'));
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || t('The request couldn’t be completed'));
  return data as T;
}
export const get = <T = any>(url: string, init?: RequestInit) => api<T>('GET', url, undefined, init);
export const message = (e: unknown) => (e instanceof Error ? e.message : t('Something went wrong'));

/** Lê dados ao montar; `reload` volta a pedir sem apagar o que está no ecrã. */
export function useLoad<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    if (!url) return;
    try { const d = await get<T>(url); if (n === seq.current) { setData(d); setError(null); } }
    catch (e) { if (n === seq.current) setError(e as ApiError); }
  }, [url]);
  useEffect(() => { setData(null); setError(null); void reload(); return () => { seq.current++; }; }, [reload]);
  return { data, setData, error, reload, loading: !data && !error };
}

export type Size = 'thumbnail' | 'medium' | 'preview';
export type Media = { thumb: (id: string, size?: Size) => string; video: (id: string) => string; original: (id: string) => string };
export const libraryMedia: Media = {
  thumb: (id, size = 'thumbnail') => `/api/immich/assets/${id}/thumb?size=${size}`,
  video: (id) => `/api/immich/assets/${id}/video`,
  original: (id) => `/api/immich/assets/${id}/original`,
};
export const publicMedia = (slug: string): Media => ({
  thumb: (id, size = 'thumbnail') => `/api/public/${slug}/assets/${id}/thumb?size=${size}`,
  video: (id) => `/api/public/${slug}/assets/${id}/video`,
  original: (id) => `/api/public/${slug}/assets/${id}/original?download=1`,
});

// As datas da base de dados vêm em UTC sem indicação de fuso.
export const dbDate = (s: string) => new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
export function ago(s: string) {
  const d = dbDate(s), min = Math.round((Date.now() - +d) / 60_000);
  if (min < 1) return t('just now');
  if (min < 60) return t('{n} min ago', { n: min });
  if (min < 1440) return t('{n} h ago', { n: Math.round(min / 60) });
  if (min < 10_080) { const n = Math.round(min / 1440); return n === 1 ? t('yesterday') : t('{n} days ago', { n }); }
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}
export const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-/, '');
export async function share(title: string, url: string): Promise<'shared' | 'copied' | 'failed'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'shared'; }
  }
  return copy(url);
}
export async function copy(text: string): Promise<'copied' | 'failed'> {
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { /* sem HTTPS a área de transferência não existe */ }
  const t = Object.assign(document.createElement('textarea'), { value: text });
  t.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') ?? document.body).append(t); t.select();
  const ok = document.execCommand('copy'); t.remove();
  return ok ? 'copied' : 'failed';
}
