import { useEffect } from 'react';
import { api } from './api';

let offset = 0;

/** Server clock minus client clock, in ms. Measured with a round trip so the game clocks agree with the server. */
export function serverNow(): number {
  return Date.now() + offset;
}

export async function syncServerTime(): Promise<void> {
  try {
    const started = performance.now();
    const { now } = await api<{ now: number }>('time', { auth: false });
    const rtt = performance.now() - started;
    // A wrong answer (no API in local dev) would turn every clock into NaN.
    if (Number.isFinite(now)) offset = now + rtt / 2 - Date.now();
  } catch {
    // Keep the previous offset; the next sync will retry.
  }
}

export function useServerTimeSync() {
  useEffect(() => {
    void syncServerTime();
    const id = window.setInterval(() => void syncServerTime(), 5 * 60_000);
    return () => window.clearInterval(id);
  }, []);
}
