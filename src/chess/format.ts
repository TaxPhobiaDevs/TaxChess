export function formatClock(ms: number): string {
  const total = Math.max(0, ms);
  if (total < 20_000) {
    const tenths = Math.floor(total / 100);
    return `${Math.floor(tenths / 10)}.${tenths % 10}`;
  }
  const seconds = Math.ceil(total / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export const TERMINATION_LABEL: Record<string, string> = {
  checkmate: 'per scacco matto',
  resignation: 'per abbandono',
  timeout: 'per tempo scaduto',
  stalemate: 'per stallo',
  insufficient: 'per materiale insufficiente',
  repetition: 'per triplice ripetizione',
  'fifty-moves': 'per la regola delle 50 mosse',
  agreement: 'per accordo',
  aborted: 'partita annullata',
};

export function timeAgo(iso: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'adesso';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min fa`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h fa`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} g fa`;
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}
