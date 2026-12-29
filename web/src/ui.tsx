import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { lang, setLang, t } from './lib/i18n.ts';

const PATHS: Record<string, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />, next: <path d="M9 5l7 7-7 7" />, close: <path d="M6 6l12 12M18 6L6 18" />, plus: <path d="M12 5v14M5 12h14" />, check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  heart: <path d="M12 20S4 15 4 9.500A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.500C20 15 12 20 12 20z" />, chat: <path d="M4 5h16v11H11l-5 4v-4H4z" />,
  people: <><circle cx="9" cy="8" r="3.500" /><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500" /></>,
  share: <path d="M12 15V4M8 7.500L12 4l4 3.500M5 12v8h14v-8" />, download: <path d="M12 4v11M8 11.500L12 15l4-3.500M5 16v4h14v-4" />,
  list: <path d="M4 6h16M4 12h16M4 18h10" />, eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" /><circle cx="12" cy="12" r="3" /></>,
  hero: <><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M9 17h6" /></>, photo: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 16l5-5 4 4 2-2 5 4" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1.500" /><rect x="13" y="4" width="7" height="7" rx="1.500" /><rect x="4" y="13" width="7" height="7" rx="1.500" /><rect x="13" y="13" width="7" height="7" rx="1.500" /></>,
  text: <path d="M5 7V5h14v2M12 5v14M9 19h6" />, quote: <path d="M5 17c3-1 4-3 4-6V7H4v5h5M14 17c3-1 4-3 4-6V7h-5v5h5" />, map: <><path d="M12 21s7-6.500 7-11.500a7 7 0 0 0-14 0C5 14.500 12 21 12 21z" /><circle cx="12" cy="9.500" r="2.500" /></>,
  video: <path d="M8 5l11 7-11 7z" />, divider: <><path d="M4 12h3M17 12h3" /><path d="M10 12h4" /></>, spacer: <path d="M12 7v10M9 9.500L12 6.500l3 3M9 14.500l3 3 3-3M5 3h14M5 21h14" />, height: <path d="M12 4v16M8.500 7.500L12 4l3.500 3.500M8.500 16.500L12 20l3.500-3.500" />,
  trash: <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" />, copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>, undo: <path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />, redo: <path d="M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.500" />, palette: <><path d="M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2-.6-1.500.3-2.500 1.500-2.500h2A4 4 0 0 0 21 12.500C21 7 17 3 12 3z" /><path d="M7.500 12h.01M10 8h.01M15 8.500h.01" strokeWidth="3" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>, album: <><rect x="4" y="7" width="16" height="13" rx="2" /><path d="M6.500 4h11" /></>, gear: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  inbox: <path d="M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5" />, bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4" />, align: <path d="M4 6h16M7 12h10M5 18h14" />, search: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.500-4.500" /></>, out: <path d="M14 5H5v14h9M11 12h9M17 8.500l3.500 3.500-3.500 3.500" />, left: <path d="M19 12H5M10 7l-5 5 5 5" />, right: <path d="M5 12h14M14 7l5 5-5 5" />,
};
export function Icon({ name, size = 22, fill }: { name: string; size?: number; fill?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; kind?: 'main' | 'soft' | 'plain' | 'danger'; label?: string; badge?: number; busy?: boolean };
/** Botão. Só com ícone precisa de `label`. */
export function Btn({ icon, kind = 'soft', label, badge, busy, children, className = '', ...p }: BtnProps) {
  return (
    <button type="button" aria-label={children ? undefined : label} title={children ? undefined : label} className={`btn ${kind} ${children ? '' : 'round'} ${className}`} {...p} disabled={p.disabled || busy}>
      {busy ? <span className="spin" /> : icon && <Icon name={icon} />}{children}{!!badge && <span className="badge">{badge > 99 ? '99+' : badge}</span>}
    </button>
  );
}

/** Painel sobre a página: sobe de baixo no telemóvel, ao centro em ecrãs largos. */
export function Sheet({ title, onClose, children, foot, full, head }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; full?: boolean; head?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), start = useRef<number | null>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    document.documentElement.classList.add('locked');
    return () => { d.close(); if (!document.querySelector('dialog[open]')) document.documentElement.classList.remove('locked'); };
  }, []);
  const drag = (y: number) => { ref.current!.style.transform = y > 0 ? `translateY(${y}px)` : ''; };
  return (
    <dialog ref={ref} className={`sheet ${full ? 'full' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); if (e.target === ref.current) onClose(); }}
      onPointerDown={(e) => { if (e.target === ref.current) { const r = ref.current.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) onClose(); } }}>
      <header onPointerDown={(e) => { if ((e.target as Element).closest('button, input') || e.pointerType === 'mouse') return; start.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (start.current !== null) drag(e.clientY - start.current); }}
        onPointerUp={(e) => { if (start.current === null) return; const y = e.clientY - start.current; start.current = null; if (y > 90) onClose(); else drag(0); }} onPointerCancel={() => { start.current = null; drag(0); }}>
        <h2 id={id}>{title}</h2><Btn icon="close" label={t('Close')} kind="plain" onClick={onClose} />
      </header>
      {head}
      <div className="sheet-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <label className="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>;
}
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const name = useId();
  return <fieldset className="choice"><legend>{label}</legend><div>{options.map(([v, text]) => <label key={v}><input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} /><span>{text}</span></label>)}</div></fieldset>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h2>{title}</h2>{children}</div>;
export const Loading = () => <div className="loading"><span className="spin" /><span className="sr">{t('Loading')}</span></div>;
export const Failed = ({ text, retry }: { text: string; retry?: () => void }) => <Empty title={text}>{retry && <Btn kind="main" onClick={retry}>{t('Try again')}</Btn>}</Empty>;

// ── Avisos e confirmações ─────────────────────────────────────────
type Ask = { title: string; text?: string; action: string; danger?: boolean; done: (ok: boolean) => void };
let pushToast: (t: string) => void = () => {}, pushAsk: (a: Ask) => void = () => {};
export const toast = (t: string) => pushToast(t);
export const confirm = (o: Omit<Ask, 'done'>) => new Promise<boolean>((done) => pushAsk({ ...o, done }));

export function Notices() {
  const [msg, setMsg] = useState<{ t: string; n: number } | null>(null), [ask, setAsk] = useState<Ask | null>(null), pop = useRef<HTMLDivElement>(null);
  useEffect(() => { pushToast = (t) => setMsg((m) => ({ t, n: (m?.n ?? 0) + 1 })); pushAsk = setAsk; }, []);
  useEffect(() => {
    if (!msg) return;
    // popover: fica por cima de qualquer painel aberto
    const p = pop.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    try { p?.hidePopover?.(); p?.showPopover?.(); } catch { /* sem suporte: fica no fluxo normal */ }
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);
  const answer = (ok: boolean) => { ask?.done(ok); setAsk(null); };
  return <>
    {msg && <div className="toast" role="status" ref={pop} popover="manual">{msg.t}</div>}
    {ask && <Sheet title={ask.title} onClose={() => answer(false)} foot={<><Btn onClick={() => answer(false)}>{t('Cancel')}</Btn><Btn kind={ask.danger ? 'danger' : 'main'} onClick={() => answer(true)}>{ask.action}</Btn></>}>{ask.text && <p>{ask.text}</p>}</Sheet>}
  </>;
}

/** Passa para a outra língua. O nome aparece nessa língua, para quem não percebe a actual. */
export const LangSwitch = () => { const to = lang === 'pt' ? 'en' : 'pt'; return <button type="button" className="lang" lang={to} onClick={() => setLang(to)}>{to === 'pt' ? 'Português' : 'English'}</button>; };
