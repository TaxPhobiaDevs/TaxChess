-- TaxChess: tables live in the same Supabase project as TaxCloud and share auth.users (Discord login).
-- All writes go through the Vercel API with the service role; clients only read (and manage their own settings).

create table if not exists public.chess_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  discord_id text not null unique,
  username text not null,
  avatar_url text,
  ratings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.chess_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.chess_games (
  id uuid primary key default gen_random_uuid(),
  white_id uuid not null references public.chess_profiles(user_id),
  black_id uuid not null references public.chess_profiles(user_id),
  category text not null check (category in ('bullet', 'blitz', 'rapid', 'classical')),
  base_seconds integer not null check (base_seconds between 15 and 10800),
  inc_seconds integer not null check (inc_seconds between 0 and 180),
  rated boolean not null default false,
  status text not null default 'active' check (status in ('active', 'finished', 'aborted')),
  result text check (result in ('1-0', '0-1', '1/2-1/2')),
  termination text,
  uci text[] not null default '{}',
  san text[] not null default '{}',
  -- Milliseconds left for the player who just moved, after each move.
  clocks integer[] not null default '{}',
  ply integer generated always as (cardinality(uci)) stored,
  fen text not null,
  white_ms integer not null,
  black_ms integer not null,
  turn_started_at timestamptz,
  draw_offer_by text check (draw_offer_by in ('white', 'black')),
  white_rating integer,
  black_rating integer,
  white_delta integer,
  black_delta integer,
  rematch_by uuid references public.chess_profiles(user_id),
  rematch_game_id uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists chess_games_white_idx on public.chess_games (white_id, created_at desc);
create index if not exists chess_games_black_idx on public.chess_games (black_id, created_at desc);
create index if not exists chess_games_status_idx on public.chess_games (status, created_at desc);

create table if not exists public.chess_seeks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.chess_profiles(user_id) on delete cascade,
  category text not null check (category in ('bullet', 'blitz', 'rapid', 'classical')),
  base_seconds integer not null check (base_seconds between 15 and 10800),
  inc_seconds integer not null check (inc_seconds between 0 and 180),
  rated boolean not null default false,
  color text not null default 'random' check (color in ('white', 'black', 'random')),
  -- Private seeks are challenges shared by link and never listed in the lobby.
  is_private boolean not null default false,
  rating integer,
  game_id uuid references public.chess_games(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes')
);
create index if not exists chess_seeks_open_idx on public.chess_seeks (created_at desc) where game_id is null;

alter table public.chess_profiles enable row level security;
alter table public.chess_settings enable row level security;
alter table public.chess_games enable row level security;
alter table public.chess_seeks enable row level security;

drop policy if exists chess_profiles_read on public.chess_profiles;
create policy chess_profiles_read on public.chess_profiles for select to anon, authenticated using (true);

drop policy if exists chess_games_read on public.chess_games;
create policy chess_games_read on public.chess_games for select to anon, authenticated using (true);

drop policy if exists chess_seeks_read on public.chess_seeks;
create policy chess_seeks_read on public.chess_seeks for select to anon, authenticated using (not is_private or user_id = auth.uid());

drop policy if exists chess_settings_own on public.chess_settings;
create policy chess_settings_own on public.chess_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
begin
  alter publication supabase_realtime add table public.chess_games;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.chess_seeks;
exception when duplicate_object then null;
end $$;
