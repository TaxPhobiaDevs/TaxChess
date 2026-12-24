-- Ratings come from the player's Chess.com account: the site keeps none of its own.
-- Only the Vercel API writes these columns, after checking the code in the Chess.com profile.
alter table public.chess_profiles add column if not exists chesscom_username text;
alter table public.chess_profiles add column if not exists chesscom_checked_at timestamptz;
-- One Chess.com account per player.
create unique index if not exists chess_profiles_chesscom on public.chess_profiles (lower(chesscom_username));

-- The old site ratings go: from now on ratings hold only what Chess.com reports.
update public.chess_profiles set ratings = '{}'::jsonb where chesscom_username is null;
