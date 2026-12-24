-- Puzzles: every attempt and every Storm/Streak run. Only the Vercel API writes (service role); the puzzles themselves are static files.

create table if not exists public.chess_puzzle_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  puzzle_id text not null,
  rating integer not null,
  themes text[] not null default '{}',
  solved boolean not null,
  mode text not null check (mode in ('puzzle', 'hard', 'daily', 'review')),
  created_at timestamptz not null default now()
);
create index if not exists chess_puzzle_attempts_user_time on public.chess_puzzle_attempts (user_id, created_at desc);
create index if not exists chess_puzzle_attempts_user_puzzle on public.chess_puzzle_attempts (user_id, puzzle_id);

create table if not exists public.chess_puzzle_runs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('storm', 'streak')),
  score integer not null check (score >= 0),
  created_at timestamptz not null default now()
);
create index if not exists chess_puzzle_runs_board on public.chess_puzzle_runs (mode, created_at desc, score desc);
create index if not exists chess_puzzle_runs_user on public.chess_puzzle_runs (user_id, mode, score desc);

alter table public.chess_puzzle_attempts enable row level security;
alter table public.chess_puzzle_runs enable row level security;

drop policy if exists chess_puzzle_attempts_own on public.chess_puzzle_attempts;
create policy chess_puzzle_attempts_own on public.chess_puzzle_attempts for select to authenticated using (user_id = auth.uid());

drop policy if exists chess_puzzle_runs_read on public.chess_puzzle_runs;
create policy chess_puzzle_runs_read on public.chess_puzzle_runs for select to anon, authenticated using (true);

-- Best run of each player in the period, top 20.
create or replace function public.chess_puzzle_run_board(board text, since timestamptz)
returns table (user_id uuid, username text, avatar_url text, score integer, created_at timestamptz)
language sql stable set search_path = public as $$
  with best as (
    select distinct on (r.user_id) r.user_id, r.score, r.created_at
    from public.chess_puzzle_runs r
    where r.mode = board and r.created_at >= since
    order by r.user_id, r.score desc, r.created_at asc
  )
  select b.user_id, p.username, p.avatar_url, b.score, b.created_at
  from best b join public.chess_profiles p on p.user_id = b.user_id
  order by b.score desc, b.created_at asc
  limit 20;
$$;

revoke execute on function public.chess_puzzle_run_board(text, timestamptz) from public, anon, authenticated;
grant execute on function public.chess_puzzle_run_board(text, timestamptz) to service_role;
