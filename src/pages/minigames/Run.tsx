import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Board } from '@/chess/Board';
import { useAuth } from '@/lib/auth';
import { useSettings } from '@/lib/settings';
import { useDocumentTitle, useTick } from '@/lib/hooks';
import { play } from '@/lib/sound';
import { Spinner, useToast } from '@/ui/common';
import { IconBlitz, IconCup, IconPlay, IconRestart, IconStopwatch } from '@/ui/icons';
import { bandOf, MAX_SCORE, runBand, startStorm, stormAnswer, STORM_MS, type Puzzle, type RunMode, type StormState } from '@shared/puzzles';
import { fetchMine, loadBand, markSeen, pickPuzzle, saveRun } from './data';
import { usePuzzle } from './usePuzzle';

const INFO: Record<RunMode, { title: string; rules: string }> = {
  storm: { title: 'Puzzle Storm', rules: '3 minuti. Ogni errore toglie 10 secondi, ogni 5 risolti di fila ne aggiunge 5.' },
  streak: { title: 'Puzzle Streak', rules: 'Puzzle sempre più difficili, senza tempo. Al primo errore la serie finisce.' },
};

type Phase = 'ready' | 'running' | 'over';

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export default function Run({ mode }: { mode: RunMode }) {
  const { title, rules } = INFO[mode];
  useDocumentTitle(`${title} · TaxChess`);
  const { profile } = useAuth();
  const toast = useToast();
  const { settings } = useSettings();
  const [phase, setPhase] = useState<Phase>('ready');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [storm, setStorm] = useState<StormState>(() => startStorm(Date.now()));
  const [record, setRecord] = useState<number | null>(null);
  const [newRecord, setNewRecord] = useState(false);
  const used = useRef(new Set<string>());
  const step = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const scoreRef = useRef(0);
  scoreRef.current = storm.score;
  const finishRef = useRef<(score: number) => void>(() => undefined);

  // The first puzzles download while the rules are read, so Start begins at once.
  useEffect(() => { loadBand(bandOf(runBand(mode, 0))).catch(() => undefined); }, [mode]);

  useEffect(() => {
    if (!profile) return;
    fetchMine().then((mine) => setRecord(mine.records[mode])).catch(() => undefined);
  }, [profile, mode]);

  const load = useCallback(async () => {
    try {
      const next = await pickPuzzle(runBand(mode, step.current) + Math.floor(Math.random() * 100), used.current);
      used.current.add(next.id);
      if (phaseRef.current === 'running') setPuzzle(next);
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : 'Puzzle non disponibili.', 'error');
      // The run ends here, but its score still counts.
      if (phaseRef.current === 'running') finishRef.current(scoreRef.current);
    }
  }, [mode, toast]);

  const start = () => {
    used.current = new Set();
    step.current = 0;
    setStorm(startStorm(Date.now()));
    setNewRecord(false);
    setPuzzle(null);
    phaseRef.current = 'running';
    setPhase('running');
    void load();
  };

  const finish = useCallback((score: number) => {
    if (phaseRef.current !== 'running') return;
    phaseRef.current = 'over';
    setPhase('over');
    void play('end', settings);
    if (!profile || score === 0) return;
    const capped = Math.min(score, MAX_SCORE[mode]);
    if (record === null || capped > record) { setNewRecord(true); setRecord(capped); }
    saveRun(mode, capped).catch((failure: Error) => toast(`Punteggio non salvato: ${failure.message}`, 'error'));
  }, [profile, mode, record, toast, settings]);
  finishRef.current = finish;

  const onFinish = useCallback((solved: boolean) => {
    if (!puzzle || phaseRef.current !== 'running') return;
    markSeen(puzzle.id);
    step.current += 1;
    if (mode === 'streak') {
      if (!solved) { finish(step.current - 1); return; }
      setStorm((state) => ({ ...state, score: state.score + 1 }));
    } else {
      setStorm((state) => stormAnswer(state, solved));
    }
    window.setTimeout(() => { if (phaseRef.current === 'running') void load(); }, solved ? 250 : 700);
  }, [puzzle, mode, finish, load]);

  const game = usePuzzle(phase === 'ready' ? null : puzzle, onFinish, mode === 'storm' ? 250 : 450);

  // Storm clock: ends the run when time is up.
  useTick(200, phase === 'running' && mode === 'storm');
  const left = storm.endsAt - Date.now();
  useEffect(() => {
    if (phase === 'running' && mode === 'storm' && left <= 0) finish(storm.score);
  }, [phase, mode, left, storm.score, finish]);

  const Icon = mode === 'storm' ? IconStopwatch : IconBlitz;
  return (
    <div className="table puzzle">
      <section className="board-col" aria-label="Scacchiera">
        <Board chess={game.chess} orientation={game.playerColor} lastMove={game.lastMove} dests={phase === 'running' ? game.dests : null}
          playerColor={game.playerColor} settings={game.settings} onMove={game.onMove} marks={game.marks} />
      </section>
      <aside className="side">
        <div className="side-head puzzle-head">
          <h1>{title}</h1>
          {record !== null && <span className="pill tnum"><IconCup size={16} />Record {record}</span>}
        </div>
        <div className="side-body puzzle-body" aria-live="polite">
          {phase === 'ready' && <p className="puzzle-rules"><Icon size={28} />{rules}</p>}
          {phase !== 'ready' && (
            <div className="run-score">
              <span className="run-number tnum">{storm.score}</span>
              <span className="muted">{storm.score === 1 ? 'risolto' : 'risolti'}</span>
            </div>
          )}
          {phase === 'running' && mode === 'storm' && (
            <>
              <div className={`run-clock tnum${left < 20_000 ? ' low' : ''}`} role="timer" aria-label="Tempo rimasto">{clock(left)}</div>
              <div className="progress" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, left / STORM_MS))})` }} /></div>
              <p className="muted tnum">Combo {storm.combo} · errori {storm.errors}</p>
            </>
          )}
          {phase === 'running' && (puzzle ? (
            <p className="puzzle-state"><span className={`turn-dot ${game.playerColor}`} />Muove {game.playerColor === 'white' ? 'il Bianco' : 'il Nero'}</p>
          ) : <Spinner />)}
          {phase === 'over' && (
            <p className="puzzle-state good">{newRecord ? 'Nuovo record!' : 'Fine della partita'}
              {mode === 'storm' && <span className="muted tnum"> · combo migliore {storm.best}</span>}
            </p>
          )}
          {!profile && phase !== 'running' && <p className="muted">Accedi per salvare i record ed entrare in classifica.</p>}
        </div>
        <div className="side-foot">
          {phase === 'running' ? (
            mode === 'streak' && <button type="button" className="btn btn-block" onClick={() => finish(storm.score)}>Termina qui</button>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={start}>
                {phase === 'over' ? <><IconRestart size={22} />Gioca ancora</> : <><IconPlay size={22} />Inizia</>}
              </button>
              <Link className="btn btn-block" to="/minigiochi/classifiche">Classifiche</Link>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
