import { lazy, Suspense, useEffect } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from '@/lib/auth';
import { configured } from '@/lib/supabase';
import { SettingsProvider, useSettings } from '@/lib/settings';
import { useServerTimeSync } from '@/lib/server-time';
import { unlockAudio } from '@/lib/sound';
import { Avatar, Spinner, ToastProvider } from '@/ui/common';
import { Scene } from '@/ui/Sprite';
import { IconGame, IconHistory, IconLogin, IconLogout, IconReview, IconSettings, IconVolume, IconVolumeOff } from '@/ui/icons';
import Home from '@/pages/Home';

const Game = lazy(() => import('@/pages/Game'));
const History = lazy(() => import('@/pages/History'));
const Profile = lazy(() => import('@/pages/Profile'));
const Challenge = lazy(() => import('@/pages/Challenge'));
const Analysis = lazy(() => import('@/pages/Analysis'));
const Settings = lazy(() => import('@/pages/Settings'));
const Review = lazy(() => import('@/pages/Review'));

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label="TaxChess, home">
      <img className="brand-mark" src="/favicon.svg" alt="" width="36" height="36" />
      <span>Tax<b>Chess</b></span>
    </NavLink>
  );
}

/** Turns every sound of the site on or off, from any page. */
function SoundButton({ compact = false }: { compact?: boolean }) {
  const { settings, update } = useSettings();
  const Icon = settings.sound ? IconVolume : IconVolumeOff;
  return (
    <button type="button" className={compact ? 'btn btn-icon' : 'btn'} aria-label={settings.sound ? 'Disattiva i suoni' : 'Attiva i suoni'} title={settings.sound ? 'Disattiva i suoni' : 'Attiva i suoni'}
      onClick={() => { update({ sound: !settings.sound }); unlockAudio(); }}>
      <Icon size={20} />{!compact && (settings.sound ? 'Suoni attivi' : 'Suoni spenti')}
    </button>
  );
}

function Sidebar() {
  const { profile, session, signIn, signOut, loading } = useAuth();
  return (
    <aside className="sidebar">
      <Brand />
      <nav className="nav" aria-label="Principale">
        <NavLink to="/" end><IconGame size={24} />Gioca</NavLink>
        <NavLink to="/history"><IconHistory size={24} />Cronologia</NavLink>
        <NavLink to="/review"><IconReview size={24} />Game Review</NavLink>
        <NavLink to="/settings"><IconSettings size={24} />Impostazioni</NavLink>
      </nav>
      <div className="sidebar-end">
        <SoundButton />
        {loading ? null : profile ? (
          <>
            <NavLink to={`/u/${profile.user_id}`} className="user-chip"><Avatar url={profile.avatar_url} name={profile.username} size={32} /><span>{profile.username}</span></NavLink>
            <button type="button" className="btn" onClick={() => void signOut()}><IconLogout size={20} />Esci</button>
          </>
        ) : !session ? (
          <button type="button" className="btn btn-primary" onClick={() => void signIn()}><IconLogin size={20} />Accedi</button>
        ) : null}
      </div>
    </aside>
  );
}

function MobileBar() {
  const { profile, session, signIn, loading } = useAuth();
  return (
    <header className="mobilebar">
      <Brand />
      <div className="mobilebar-end">
        <SoundButton compact />
        {!loading && !session && <button type="button" className="btn btn-primary" onClick={() => void signIn()}>Accedi</button>}
        {profile && <Avatar url={profile.avatar_url} name={profile.username} size={32} />}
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
      <NavLink to="/review"><IconReview size={22} />Review</NavLink>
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
      <Sidebar />
      <div className="main">
      <MobileBar />
      <main>
        <Suspense fallback={<div className="page empty"><Spinner /></div>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/game/:id" element={<Game />} />
            <Route path="/c/:seekId" element={<Challenge />} />
            <Route path="/history" element={<History />} />
            <Route path="/u/:userId" element={<Profile />} />
            <Route path="/analysis/:id" element={<Analysis />} />
            <Route path="/review" element={<Review />} />
            <Route path="/review/:id" element={<Analysis imported />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<div className="page empty"><Scene name="lost" /><h1 className="page-title">Pagina non trovata</h1><p>Qui non c'è nessuna scacchiera.</p><Link className="btn btn-primary" to="/">Torna a giocare</Link></div>} />
          </Routes>
        </Suspense>
      </main>
      </div>
      <TabBar />
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="page empty">
      <Scene name="lost" />
      <h1 className="page-title">Sito non configurato</h1>
      <p>Mancano VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY. Aggiungile alle variabili d'ambiente e rifai il deploy.</p>
    </div>
  );
}

export default function App() {
  if (!configured) return <NotConfigured />;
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
