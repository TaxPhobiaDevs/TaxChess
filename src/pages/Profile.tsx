import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { scoreFor } from '@shared/game-rules';
import { displayRating } from '@shared/glicko';
import { CATEGORY_LABEL, type Category } from '@shared/time-controls';
import type { PublicProfile } from '@shared/types';
import { useDocumentTitle } from '@/lib/hooks';
import { supabase } from '@/lib/supabase';
import { Avatar, Spinner } from '@/ui/common';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { Scene } from '@/ui/Sprite';
import { GameList } from './GameList';

const CATEGORIES: Category[] = ['bullet', 'blitz', 'rapid', 'classical'];

export default function Profile() {
  const { userId = '' } = useParams();
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(undefined);
  const [record, setRecord] = useState({ win: 0, draw: 0, loss: 0 });
  useDocumentTitle(profile ? `${profile.username} · TaxChess` : 'Profilo · TaxChess');

  useEffect(() => {
    let cancelled = false;
    setProfile(undefined);
    (async () => {
      const [profileResult, gamesResult] = await Promise.all([
        supabase.from('chess_profiles').select('user_id,username,avatar_url,ratings,chesscom_username').eq('user_id', userId).maybeSingle(),
        supabase.from('chess_games').select('white_id,result').or(`white_id.eq.${userId},black_id.eq.${userId}`).eq('status', 'finished').order('created_at', { ascending: false }).limit(1000),
      ]);
      if (cancelled) return;
      setProfile((profileResult.data as PublicProfile | null) ?? null);
      const next = { win: 0, draw: 0, loss: 0 };
      for (const game of (gamesResult.data ?? []) as Array<{ white_id: string; result: '1-0' | '0-1' | '1/2-1/2' | null }>) {
        if (!game.result) continue;
        const score = scoreFor(game.result, game.white_id === userId ? 'white' : 'black');
        if (score === 1) next.win += 1; else if (score === 0) next.loss += 1; else next.draw += 1;
      }
      setRecord(next);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  if (profile === undefined) return <div className="page empty"><Spinner /></div>;
  if (profile === null) return <div className="page empty"><Scene name="lost" /><h1 className="page-title">Giocatore non trovato</h1></div>;
  const games = record.win + record.draw + record.loss;
  return (
    <div className="page">
      <div className="page-head profile-head">
        <Avatar url={profile.avatar_url} name={profile.username} size={72} />
        <div><h1 className="page-title">{profile.username}</h1><p className="muted">{games} partite · {record.win} V · {record.draw} P · {record.loss} S</p></div>
      </div>
      {profile.chesscom_username ? (
        <div className="ratings">
          {CATEGORIES.filter((category) => category !== 'classical').map((category) => {
            const rating = profile.ratings[category];
            const shown = rating && displayRating(rating);
            return (
              <div className="rating" key={category}>
                <span><CategoryIcon category={category} size={18} />{CATEGORY_LABEL[category]}</span>
                <strong className="tnum">{shown ? `${shown.value}${shown.provisional ? '?' : ''}` : '–'}</strong>
                <span>{rating ? `${rating.games} partite` : 'mai giocato'}</span>
              </div>
            );
          })}
        </div>
      ) : <p className="muted">Elo: nessun account Chess.com collegato.</p>}
      <GameList userId={userId} />
    </div>
  );
}
