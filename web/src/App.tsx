import { createContext, lazy, Suspense, use, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, ScrollRestoration, useLocation, useRouteError } from 'react-router';
import { get } from './lib/api.ts';
import type { User } from './lib/types.ts';
import { Empty, Failed, Loading, Notices } from './ui.tsx';
import { t } from './lib/i18n.ts';

/** Título e cor da página (barra do browser no telemóvel e zona de "elástico" do scroll). */
export function usePage(title: string, color: string) {
  useEffect(() => { document.title = title === 'Memoire' ? title : `${title} | Memoire`; }, [title]);
  useEffect(() => {
    document.body.style.background = color;
    document.querySelector('meta[name=theme-color]')!.setAttribute('content', color);
    return () => { document.body.style.background = ''; };
  }, [color]);
}

type Auth = { user: User | null | undefined; setUser: (u: User | null) => void };
const AuthContext = createContext<Auth>(null!);
export const useUser = () => {
  const a = use(AuthContext);
  useEffect(() => { if (a.user === undefined) get('/auth/me').then((r) => a.setUser(r.user)).catch(() => a.setUser(null)); }, [a.user]);
  return a;
};
function Private({ children }: { children: ReactNode }) {
  const { user } = useUser(), loc = useLocation();
  if (user === undefined) return <Loading />;
  return user ? children : <Navigate to="/login" replace state={{ from: loc.pathname }} />;
}

const Viewer = lazy(() => import('./pages/Viewer.tsx')), Group = lazy(() => import('./pages/Group.tsx')), Login = lazy(() => import('./pages/Login.tsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.tsx')), Editor = lazy(() => import('./editor/Editor.tsx')), Social = lazy(() => import('./pages/Social.tsx'));

function Root() {
  const [user, setUser] = useState<User | null>();
  const set = useCallback((u: User | null) => setUser(u), []);
  return <AuthContext value={{ user, setUser: set }}><Suspense fallback={<Loading />}><Outlet /></Suspense><ScrollRestoration getKey={(l) => l.pathname} /><Notices /></AuthContext>;
}
function Crash() {
  const e = useRouteError();
  console.error(e);
  // Depois de uma actualização, os ficheiros antigos deixam de existir: recarregar resolve.
  return <Failed text={t('This page didn’t open')} retry={() => location.reload()} />;
}
const router = createBrowserRouter([{ element: <Root />, errorElement: <Crash />, children: [
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  { path: '/login', element: <Login /> },
  { path: '/dashboard/:tab?', element: <Private><Dashboard /></Private> },
  { path: '/social', element: <Private><Social /></Private> },
  { path: '/editor/:id', element: <Private><Editor /></Private> },
  { path: '/g/:slug', element: <Group /> },
  { path: '/g/:group/:slug', element: <Viewer /> },
  { path: '/:slug', element: <Viewer /> },
  { path: '*', element: <Empty title={t('Page not found')}><Link className="btn main" to="/">{t('Go to the start')}</Link></Empty> },
] }]);
export const App = () => <RouterProvider router={router} />;
