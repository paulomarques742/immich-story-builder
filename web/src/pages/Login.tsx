import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { api, message } from '../lib/api.ts';
import { Btn, Field, LangSwitch } from '../ui.tsx';
import { usePage, useUser } from '../App.tsx';
import { t } from '../lib/i18n.ts';

export default function Login() {
  const { user, setUser } = useUser(), from = useLocation().state?.from ?? '/dashboard';
  const [mode, setMode] = useState<'login' | 'register' | 'pending'>('login'), [f, setF] = useState({ email: '', password: '', name: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  usePage(t('Sign in'), '#0f3326');
  if (user) return <Navigate to={from} replace />;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api('POST', `/auth/${mode}`, f); if (r.pending) setMode('pending'); else setUser(r.user); } catch (x) { setErr(message(x)); }
    setBusy(false);
  };
  const reg = mode === 'register';
  return <main className="gate login"><img src="/icon.svg" alt="" width={72} height={72} />
    {mode === 'pending' ? <form onSubmit={(e) => { e.preventDefault(); setMode('login'); }}><h1>{t('Account created')}</h1><p>{t('The administrator still has to approve it. After that you can sign in.')}</p><Btn type="submit" kind="main" className="wide">{t('Back')}</Btn></form> :
      <form onSubmit={send}><h1>{reg ? t('Create account') : 'Memoire'}</h1>
        {reg && <Field label={t('Name')}><input value={f.name} onChange={set('name')} required autoComplete="name" /></Field>}
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} required autoComplete="username" inputMode="email" /></Field>
        <Field label="Password" hint={reg ? t('At least 8 characters') : undefined}><input type="password" value={f.password} onChange={set('password')} required minLength={reg ? 8 : undefined} autoComplete={reg ? 'new-password' : 'current-password'} /></Field>
        {err && <p className="error" role="alert">{err}</p>}
        <Btn type="submit" kind="main" className="wide" busy={busy}>{reg ? t('Create account') : t('Sign in')}</Btn>
        <Btn kind="plain" onClick={() => { setErr(''); setMode(reg ? 'login' : 'register'); }}>{reg ? t('I already have an account') : t('Create account')}</Btn>
      </form>}
    <LangSwitch />
  </main>;
}
