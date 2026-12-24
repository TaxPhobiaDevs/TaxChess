import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@shared/types';
import { api } from './api';
import { supabase } from './supabase';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const loadProfile = useCallback(async (active: Session | null) => {
    if (!active) { setProfile(null); return; }
    try {
      const { profile: next } = await api<{ profile: Profile }>('me');
      setProfile(next);
    } catch {
      // A failed refresh keeps the same player's profile, so a network blip does not log them out of saving.
      setProfile((previous) => (previous?.user_id === active.user.id ? previous : null));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (!cancelled) setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      // Defer: calling Supabase from inside this callback can deadlock the auth lock.
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(() => void loadProfile(next), 0);
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, [loadProfile]);

  const value = useMemo<AuthState>(() => ({
    loading, session, profile,
    signIn: async () => {
      await supabase.auth.signInWithOAuth({
        provider: 'discord',
        options: { redirectTo: window.location.href, scopes: 'identify' },
      });
    },
    signOut: async () => { await supabase.auth.signOut(); },
    refreshProfile: () => loadProfile(session),
  }), [loading, session, profile, loadProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}
