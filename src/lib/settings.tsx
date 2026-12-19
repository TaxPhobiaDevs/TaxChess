import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, type UserSettings } from '@shared/types';
import { useAuth } from './auth';
import { supabase } from './supabase';

const STORAGE_KEY = 'taxchess.settings';

function readLocal(): UserSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsState {
  settings: UserSettings;
  update: (patch: Partial<UserSettings>) => void;
}

const SettingsContext = createContext<SettingsState | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [settings, setSettings] = useState<UserSettings>(readLocal);
  const userId = session?.user.id;

  // Settings follow the account: load them once after login.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase.from('chess_settings').select('data').eq('user_id', userId).maybeSingle().then(({ data }) => {
      if (cancelled || !data) return;
      const merged = { ...DEFAULT_SETTINGS, ...(data.data as Partial<UserSettings>) };
      setSettings(merged);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    });
    return () => { cancelled = true; };
  }, [userId]);

  const update = useCallback((patch: Partial<UserSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (userId) {
        void supabase.from('chess_settings').upsert({ user_id: userId, data: next, updated_at: new Date().toISOString() });
      }
      return next;
    });
  }, [userId]);

  const value = useMemo(() => ({ settings, update }), [settings, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings outside SettingsProvider');
  return value;
}
