import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { api, message } from '../lib/api.ts';
import { Btn, Field } from '../ui.tsx';
import { usePage, useUser } from '../App.tsx';

export default function Login() {
  const { user, setUser } = useUser(), from = useLocation().state?.from ?? '/dashboard';
  const [mode, setMode] = useState<'login' | 'register' | 'pending'>('login'), [f, setF] = useState({ email: '', password: '', name: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  usePage('Entrar', '#0f3326');
  if (user) return <Navigate to={from} replace />;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api('POST', `/auth/${mode}`, f); if (r.pending) setMode('pending'); else setUser(r.user); } catch (x) { setErr(message(x)); }
    setBusy(false);
  };
  const reg = mode === 'register';
  return <main className="gate login"><img src="/icon.svg" alt="" width={72} height={72} />
    {mode === 'pending' ? <form onSubmit={(e) => { e.preventDefault(); setMode('login'); }}><h1>Conta criada</h1><p>Falta o administrador aprovar. Depois disso já podes entrar.</p><Btn type="submit" kind="main" className="wide">Voltar</Btn></form> :
      <form onSubmit={send}><h1>{reg ? 'Criar conta' : 'Memoire'}</h1>
        {reg && <Field label="Nome"><input value={f.name} onChange={set('name')} required autoComplete="name" /></Field>}
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} required autoComplete="username" inputMode="email" /></Field>
        <Field label="Password" hint={reg ? 'Pelo menos 8 caracteres' : undefined}><input type="password" value={f.password} onChange={set('password')} required minLength={reg ? 8 : undefined} autoComplete={reg ? 'new-password' : 'current-password'} /></Field>
        {err && <p className="error" role="alert">{err}</p>}
        <Btn type="submit" kind="main" className="wide" busy={busy}>{reg ? 'Criar conta' : 'Entrar'}</Btn>
        <Btn kind="plain" onClick={() => { setErr(''); setMode(reg ? 'login' : 'register'); }}>{reg ? 'Já tenho conta' : 'Criar conta'}</Btn>
      </form>}
  </main>;
}
