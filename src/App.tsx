import { lazy, Suspense, useEffect } from 'react';
import { NavLink, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from '@/lib/auth';
import { SettingsProvider } from '@/lib/settings';
import { useServerTimeSync } from '@/lib/server-time';
import { unlockAudio } from '@/lib/sound';
import { Avatar, Spinner, ToastProvider } from '@/ui/common';
import { IconGame, IconHistory, IconLogin, IconLogout, IconSettings } from '@/ui/icons';
import Home from '@/pages/Home';

const Game = lazy(() => import('@/pages/Game'));
const History = lazy(() => import('@/pages/History'));
const Profile = lazy(() => import('@/pages/Profile'));
const Challenge = lazy(() => import('@/pages/Challenge'));
const Analysis = lazy(() => import('@/pages/Analysis'));
const Settings = lazy(() => import('@/pages/Settings'));

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label="TaxChess, home">
      <img className="brand-mark" src="/favicon.svg" alt="" width="30" height="30" />
      <span>Tax<b>Chess</b></span>
    </NavLink>
  );
}

function Topbar() {
  const { profile, session, signIn, signOut, loading } = useAuth();
  return (
    <header className="topbar">
      <Brand />
      <nav className="nav" aria-label="Principale">
        <NavLink to="/" end><IconGame size={18} />Gioca</NavLink>
        <NavLink to="/history"><IconHistory size={18} />Cronologia</NavLink>
        <NavLink to="/settings"><IconSettings size={18} />Impostazioni</NavLink>
      </nav>
      <div className="topbar-end">
        {loading ? null : profile ? (
          <>
            <NavLink to={`/u/${profile.user_id}`} className="user-chip"><Avatar url={profile.avatar_url} name={profile.username} size={30} /><span>{profile.username}</span></NavLink>
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => void signOut()} aria-label="Esci"><IconLogout size={20} /></button>
          </>
        ) : !session ? (
          <button type="button" className="btn btn-violet" onClick={() => void signIn()}><IconLogin size={18} />Accedi con Discord</button>
        ) : null}
      </div>
    </header>
  );
}

function TabBar() {
  const { profile } = useAuth();
  return (
    <nav className="tabbar" aria-label="Navigazione">
      <NavLink to="/" end><IconGame size={22} />Gioca</NavLink>
      <NavLink to="/history"><IconHistory size={22} />Cronologia</NavLink>
      <NavLink to={profile ? `/u/${profile.user_id}` : '/'}><Avatar url={profile?.avatar_url} name={profile?.username ?? '?'} size={22} />Profilo</NavLink>
      <NavLink to="/settings"><IconSettings size={22} />Opzioni</NavLink>
    </nav>
  );
}

function Shell() {
  useServerTimeSync();
  // Audio can only start after a gesture.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  return (
    <div className="shell">
      <Topbar />
      <main>
        <Suspense fallback={<div className="page empty"><Spinner /></div>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/game/:id" element={<Game />} />
            <Route path="/c/:seekId" element={<Challenge />} />
            <Route path="/history" element={<History />} />
            <Route path="/u/:userId" element={<Profile />} />
            <Route path="/analysis/:id" element={<Analysis />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<div className="page empty"><h1 className="page-title">Pagina non trovata</h1></div>} />
          </Routes>
        </Suspense>
      </main>
      <TabBar />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <SettingsProvider>
          <Shell />
        </SettingsProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
