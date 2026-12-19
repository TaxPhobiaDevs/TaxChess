import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { GameWithPlayers } from '@shared/types';
import type { Color } from '@shared/clock';
import { scoreFor } from '@shared/game-rules';
import { IconCrown, IconFlag, IconRestart, IconBrain, IconHome, IconClose, IconTarget } from '@/ui/icons';
import { TERMINATION_LABEL } from './format';

function useCountUp(target: number, duration = 1100, delay = 450) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setValue(target); return; }
    let frame = 0;
    const timer = window.setTimeout(() => {
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, delay);
    return () => { window.clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [target, duration, delay]);
  return value;
}

const COLORS = ['#ffd43b', '#8f45ff', '#b78bff', '#f3eee4', '#5fd38d'];

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 44 }, (_, i) => ({
    x: `${(i * 97) % 100}%`, c: COLORS[i % COLORS.length], d: `${1.8 + ((i * 37) % 14) / 10}s`, delay: `${((i * 53) % 9) / 10}s`,
    dx: `${((i * 29) % 90) - 45}px`, r: `${((i * 71) % 720) - 360}deg`,
  })), []);
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => <i key={i} style={{ '--x': p.x, '--c': p.c, '--d': p.d, '--delay': p.delay, '--dx': p.dx, '--r': p.r } as React.CSSProperties} />)}
    </div>
  );
}

interface Props {
  game: GameWithPlayers;
  myColor: Color | null;
  onClose: () => void;
  onRematch: () => void;
  rematchState: 'idle' | 'waiting' | 'offered';
  busy: boolean;
}

export function EndCard({ game, myColor, onClose, onRematch, rematchState, busy }: Props) {
  const aborted = game.status === 'aborted' || !game.result;
  const score = !aborted && myColor ? scoreFor(game.result!, myColor) : null;
  const tone = aborted ? 'draw' : score === 1 ? 'win' : score === 0 ? 'loss' : 'draw';
  const delta = (myColor === 'white' ? game.white_delta : myColor === 'black' ? game.black_delta : null) ?? 0;
  const animatedDelta = useCountUp(Math.abs(delta));
  const reason = TERMINATION_LABEL[game.termination ?? ''] ?? '';

  let title: string;
  if (aborted) title = 'Partita annullata';
  else if (!myColor) title = game.result === '1/2-1/2' ? 'Patta' : game.result === '1-0' ? 'Vince il Bianco' : 'Vince il Nero';
  else title = score === 1 ? 'Hai vinto!' : score === 0 ? 'Hai perso' : 'Patta';

  return (
    <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`end-card ${tone}`} role="dialog" aria-modal="true" aria-labelledby="end-title">
        {tone === 'win' && <Confetti />}
        <button type="button" className="btn btn-ghost btn-icon" style={{ position: 'absolute', right: 10, top: 10 }} onClick={onClose} aria-label="Chiudi"><IconClose size={20} /></button>
        <div className="end-medal">{tone === 'win' ? <IconCrown size={44} /> : tone === 'loss' ? <IconFlag size={40} /> : <IconTarget size={40} />}</div>
        <h2 id="end-title">{title}</h2>
        <p>{aborted ? 'Nessun punteggio assegnato.' : reason ? `${game.result} ${reason}` : game.result}</p>
        {game.rated && !aborted && myColor && (
          <div className={`end-delta tnum ${delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'muted'}`}>
            {delta > 0 ? '+' : delta < 0 ? '-' : '±'}{animatedDelta}
          </div>
        )}
        <div className="end-actions">
          {myColor && !aborted && (
            <button type="button" className="btn btn-primary btn-lg" onClick={onRematch} disabled={busy || rematchState === 'waiting'}>
              <IconRestart size={20} />{rematchState === 'waiting' ? 'In attesa dell\'avversario…' : rematchState === 'offered' ? 'Accetta la rivincita' : 'Rivincita'}
            </button>
          )}
          {!aborted && <Link className="btn" to={`/analysis/${game.id}`}><IconBrain size={20} />Analizza</Link>}
          <Link className="btn" to="/"><IconHome size={20} />Nuova partita</Link>
        </div>
      </div>
    </div>
  );
}
