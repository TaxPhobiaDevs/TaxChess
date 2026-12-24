import { CATEGORY_LABEL, type Category } from '@shared/time-controls';
import { displayRating } from '@shared/glicko';
import type { PublicProfile } from '@shared/types';
import { Avatar } from '@/ui/common';
import { formatClock } from './format';

const ROLE_LETTER: Record<string, string> = { q: 'Q', r: 'R', b: 'B', n: 'N', p: 'P' };

interface Props {
  profile: PublicProfile;
  category: Category;
  /** Rating the player had when the game started (kept stable during the game). */
  rating: number | null;
  remaining: number;
  running: boolean;
  pieceSet: string;
  /** Colour of the pieces this player has captured. */
  capturedColor: 'w' | 'b';
  captured: string[];
  advantage: number;
  playing: boolean;
}

export function PlayerStrip({ profile, category, rating, remaining, running, pieceSet, capturedColor, captured, advantage, playing }: Props) {
  const live = profile.ratings[category];
  const shown = rating ?? (live ? displayRating(live).value : null);
  const urgent = playing && remaining < 10_000;
  return (
    <div className="strip">
      <Avatar url={profile.avatar_url} name={profile.username} size={40} />
      <div className="strip-info">
        <div className="strip-name"><span>{profile.username}</span>{shown !== null && <span className="muted tnum" title={`Elo Chess.com ${CATEGORY_LABEL[category]}`}>{shown}</span>}</div>
        <div className="captured" aria-label={advantage > 0 ? `Vantaggio materiale +${advantage}` : undefined}>
          {captured.length > 0 && (
            <span className="captured-tray">
              {['p', 'n', 'b', 'r', 'q'].filter((role) => captured.includes(role)).map((role) => (
                <span key={role} className="captured-group">
                  {captured.filter((item) => item === role).map((_, index) => <img key={index} src={`/pieces/${pieceSet}/${capturedColor}${ROLE_LETTER[role]}.svg`} alt="" />)}
                </span>
              ))}
            </span>
          )}
          {advantage > 0 && <b>+{advantage}</b>}
        </div>
      </div>
      <div className={`clock ${running ? 'running' : ''} ${running && urgent ? 'low' : ''} ${!running && remaining < 20_000 ? 'idle-low' : ''}`} role="timer" aria-label={`Tempo di ${profile.username}`}>
        {formatClock(remaining)}
      </div>
    </div>
  );
}
