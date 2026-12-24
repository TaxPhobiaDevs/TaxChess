import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Board } from '@/chess/Board';
import { useAuth } from '@/lib/auth';
import { useSettings } from '@/lib/settings';
import { useDocumentTitle, useTick } from '@/lib/hooks';
import { serverNow } from '@/lib/server-time';
import { play } from '@/lib/sound';
import { supabase } from '@/lib/supabase';
import { Avatar, Spinner, useToast } from '@/ui/common';
import { IconCopy, IconPlay, IconRestart, IconUsers } from '@/ui/icons';
import { runBand, toPuzzle, type Puzzle } from '@shared/puzzles';
import { COUNTDOWN_MS, currentRace, raceHost, racePhase, racePick, RACE_MS, standings, type Racer } from '@shared/racer';
import { loadBand } from './data';
import { usePuzzle } from './usePuzzle';

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
const CODE = /^[a-z0-9]{6}$/;
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => LETTERS[byte % LETTERS.length]).join('');

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function result(rows: Racer[], me: string) {
  const [first, second] = rows;
  if (rows.length === 1) return `Hai risolto ${first.score} puzzle`;
  if (first.score === 0) return 'Nessuno ha risolto un puzzle';
  if (second && second.score === first.score) return `Pareggio a ${first.score}`;
  return first.key === me ? `Hai vinto con ${first.score}!` : `Ha vinto ${first.name} con ${first.score}`;
}

/** /minigiochi/racer opens a new room; the link with its code is what friends join. */
export default function RacerPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const valid = !!code && CODE.test(code);
  useEffect(() => { if (!valid) navigate(`/minigiochi/racer/${newCode()}`, { replace: true }); }, [valid, navigate]);
  return valid ? <Race key={code} code={code} /> : <div className="page empty"><Spinner /></div>;
}

type Shared = Omit<Racer, 'key'>;

// Presence comes from other browsers: keep only well-formed values, and no start far in the future that would freeze the room.
function toRacer(key: string, meta: Partial<Shared>): Racer {
  const start = meta.start;
  const fair = start && typeof start.seed === 'string' && Number.isFinite(start.at) && start.at < serverNow() + COUNTDOWN_MS * 2;
  return {
    key,
    name: String(meta.name ?? 'Ospite').slice(0, 24),
    score: Math.max(0, Math.min(999, Math.floor(Number(meta.score) || 0))),
    joinedAt: Number(meta.joinedAt) || 0,
    start: fair ? { seed: start.seed.slice(0, 16), at: start.at } : null,
  };
}

// shortcut: scores live only in the room (Supabase presence) and come from each browser; add server-run races if they ever get saved or ranked.
function useRoom(code: string, name: string) {
  const [key] = useState(() => crypto.randomUUID());
  const mine = useRef<Shared>({ name, score: 0, joinedAt: serverNow(), start: null });
  const channel = useRef<RealtimeChannel | null>(null);
  const [racers, setRacers] = useState<Racer[]>([]);
  const [status, setStatus] = useState<'connecting' | 'open' | 'error'>('connecting');

  const share = useCallback((patch: Partial<Shared>) => {
    mine.current = { ...mine.current, ...patch };
    void channel.current?.track(mine.current);
  }, []);

  useEffect(() => {
    const room = supabase.channel(`racer:${code}`, { config: { presence: { key } } });
    room.on('presence', { event: 'sync' }, () => {
      setRacers(Object.entries(room.presenceState<Shared>()).map(([id, metas]) => toRacer(id, metas[0])));
    }).subscribe((state) => {
      if (state === 'SUBSCRIBED') { setStatus('open'); void room.track(mine.current); }
      else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') setStatus('error');
    });
    channel.current = room;
    return () => { channel.current = null; void supabase.removeChannel(room); };
  }, [code, key]);

  // The profile name arrives after login loads.
  useEffect(() => { if (mine.current.name !== name) share({ name }); }, [name, share]);

  return { key, racers, status, share, mine };
}

function Race({ code }: { code: string }) {
  useDocumentTitle('Puzzle Racer · TaxChess');
  const { profile } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const [guest] = useState(() => `Ospite ${100 + Math.floor(Math.random() * 900)}`);
  const room = useRoom(code, profile?.username ?? guest);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const step = useRef(0);

  useTick(200, room.status === 'open');
  const now = serverNow();
  const race = currentRace(room.racers);
  const phase = racePhase(race, now);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const host = raceHost(room.racers);
  const rows = standings(room.racers, race);
  const top = Math.max(1, ...rows.map((row) => row.score));

  const load = useCallback(async (seed: string) => {
    const n = step.current;
    try {
      const band = runBand('storm', n);
      const list = await loadBand(band);
      if (room.mine.current.start?.seed === seed && step.current === n) setPuzzle(toPuzzle(list[racePick(seed, n, list.length).index], band));
    } catch {
      toast('Puzzle non disponibili, riprova.', 'error');
    }
  }, [room.mine, toast]);

  // A new race in the room: join it from the first puzzle with a fresh score.
  const seed = race?.seed;
  useEffect(() => {
    if (!race) return;
    step.current = 0;
    setPuzzle(null);
    if (room.mine.current.start?.seed !== race.seed) room.share({ start: race, score: 0 });
    // Only the seed marks a new race; `race` is a new object at every presence sync.
  }, [seed]);

  useEffect(() => {
    if (phase === 'racing' && seed && !puzzle) void load(seed);
    if (phase === 'over') void play('end', settings);
  }, [phase, seed]);

  const onFinish = useCallback((solved: boolean) => {
    const current = room.mine.current.start?.seed;
    if (!current || phaseRef.current !== 'racing') return;
    if (solved) room.share({ score: room.mine.current.score + 1 });
    step.current += 1;
    window.setTimeout(() => { if (phaseRef.current === 'racing') void load(current); }, solved ? 250 : 600);
  }, [room, load]);

  const game = usePuzzle(phase === 'lobby' || phase === 'countdown' ? null : puzzle, onFinish, 250);

  const start = () => room.share({ start: { seed: newCode(), at: serverNow() + COUNTDOWN_MS }, score: 0 });
  const copy = () => navigator.clipboard.writeText(location.href).then(() => toast('Link della gara copiato')).catch(() => toast(location.href));

  const left = race ? race.at + RACE_MS - now : RACE_MS;
  const winner = rows[0];
  return (
    <div className="table puzzle">
      <section className="board-col" aria-label="Scacchiera">
        <Board chess={game.chess} orientation={game.playerColor} lastMove={game.lastMove} dests={phase === 'racing' ? game.dests : null}
          playerColor={game.playerColor} settings={game.settings} onMove={game.onMove} marks={game.marks} />
      </section>
      <aside className="side">
        <div className="side-head puzzle-head">
          <h1>Puzzle Racer</h1>
          <span className="pill tnum" aria-label={`Codice gara ${code}`}>{code}</span>
        </div>
        <div className="side-body puzzle-body" aria-live="polite">
          {room.status === 'error' ? (
            <p className="guess-text">Gara non disponibile: controlla la connessione e ricarica la pagina.</p>
          ) : room.status === 'connecting' ? <Spinner /> : (
            <>
              {phase === 'lobby' && <p className="puzzle-rules"><IconUsers size={28} />Manda il link agli amici: 90 secondi sugli stessi puzzle, vince chi ne risolve di più.</p>}
              {phase === 'countdown' && <div className="run-clock tnum" role="timer">Si parte tra {Math.ceil((race!.at - now) / 1000)}</div>}
              {phase === 'racing' && (
                <>
                  <div className={`run-clock tnum${left < 15_000 ? ' low' : ''}`} role="timer" aria-label="Tempo rimasto">{clock(left)}</div>
                  <div className="progress" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, left / RACE_MS))})` }} /></div>
                  {puzzle ? <p className="puzzle-state"><span className={`turn-dot ${game.playerColor}`} />Muove {game.playerColor === 'white' ? 'il Bianco' : 'il Nero'}</p> : <Spinner />}
                </>
              )}
              {phase === 'over' && winner && (
                <p className="puzzle-state good">{result(rows, room.key)}</p>
              )}
              <h2 className="list-title">{rows.length === 1 ? 'Sei solo in gara' : `${rows.length} in gara`}</h2>
              <ol className="list racer-list">
                {rows.map((row, index) => (
                  <li key={row.key} className={`row${row.key === room.key ? ' me' : ''}`}>
                    <span className="rank tnum">{index + 1}</span>
                    <Avatar name={row.name} size={32} />
                    <span className="row-main">
                      <strong>{row.name}{row.key === room.key ? ' (tu)' : ''}</strong>
                      <span className="progress" aria-hidden="true"><i style={{ transform: `scaleX(${row.score / top})` }} /></span>
                    </span>
                    <b className="tnum">{row.score}</b>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
        <div className="side-foot">
          {room.status === 'open' && (phase === 'lobby' || phase === 'over') && (host?.key === room.key ? (
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={start}>
              {phase === 'over' ? <><IconRestart size={22} />Nuova gara</> : <><IconPlay size={22} />Via!</>}
            </button>
          ) : host && <p className="muted">Aspetta che {host.name} faccia partire la gara.</p>)}
          <button type="button" className="btn btn-block" onClick={copy}><IconCopy size={20} />Copia il link della gara</button>
        </div>
      </aside>
    </div>
  );
}
