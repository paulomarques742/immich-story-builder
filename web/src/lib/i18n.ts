import { createElement, Fragment, type ReactNode } from 'react';
import { pt } from './pt.ts';

export type Lang = 'en' | 'pt';
export type Key = keyof typeof pt;
const KEY = 'mv_lang';

/** A língua escolhida à mão; senão a do browser; senão a do servidor (DEFAULT_LANG), que vem em <html lang>. */
function detect(): Lang {
  const ok = (x: string | null | undefined) => (/^(en|pt)\b/i.exec(x ?? '')?.[1]!.toLowerCase() as Lang | undefined);
  let mine: string | null = null;
  try { mine = localStorage.getItem(KEY); } catch { /* modo privado */ }
  return ok(mine) ?? (navigator.languages ?? [navigator.language]).map(ok).find(Boolean) ?? ok(document.documentElement.lang) ?? 'en';
}
export const lang = detect();
export const locale = lang === 'pt' ? 'pt-PT' : 'en-GB';
document.documentElement.lang = lang;

/** Muda a língua. Recarrega a página, porque há textos fixados quando os módulos são lidos. */
export function setLang(l: Lang) {
  if (l === lang) return;
  try { localStorage.setItem(KEY, l); } catch { /* fica a do browser */ }
  location.reload();
}

type Vars = Record<string, string | number>;
const text = (key: Key) => (lang === 'pt' ? pt[key] : key.replace(/\|.*$/, ''));
export const t = (key: Key, vars?: Vars): string => (vars ? text(key).replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : text(key));
/** Como `t`, com elementos no lugar das variáveis. */
export const rich = (key: Key, vars: Record<string, ReactNode>): ReactNode =>
  createElement(Fragment, null, ...text(key).split(/\{(\w+)\}/).map((x, i) => (i % 2 ? vars[x] : x)));

const NOUNS = {
  photo: ['photo', 'photos', 'foto', 'fotos'], comment: ['comment', 'comments', 'comentário', 'comentários'], like: ['like', 'likes', 'gosto', 'gostos'],
  story: ['story', 'stories', 'story', 'stories'], file: ['file', 'files', 'ficheiro', 'ficheiros'], album: ['album', 'albums', 'álbum', 'álbuns'], place: ['place', 'places', 'lugar', 'lugares'],
  newPhoto: ['new photo', 'new photos', 'foto nova', 'fotos novas'], review: ['upload to review', 'uploads to review', 'envio por rever', 'envios por rever'],
  placed: ['photo placed by date', 'photos placed by date', 'foto encaixada pela data', 'fotos encaixadas pela data'],
} as const;
export const count = (n: number, noun: keyof typeof NOUNS) => `${n} ${NOUNS[noun][(lang === 'pt' ? 2 : 0) + (n === 1 ? 0 : 1)]}`;
