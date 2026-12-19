-- Shared game analyses: one per game, always the most precise anyone has made.
-- Written only by the Vercel API with the service role; everyone can read them.

create table if not exists public.chess_analyses (
  game_id uuid primary key references public.chess_games(id) on delete cascade,
  user_id uuid references public.chess_profiles(user_id) on delete set null,
  engine text not null check (engine in ('lite', 'full')),
  version integer not null,
  depth integer not null check (depth between 10 and 24),
  -- analysisStrength() in shared/analysis.ts: a new analysis replaces the stored one only when it is higher.
  strength integer not null,
  results jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.chess_analyses enable row level security;

drop policy if exists chess_analyses_read on public.chess_analyses;
create policy chess_analyses_read on public.chess_analyses for select to anon, authenticated using (true);
