-- My Santa — Drop-in PostgreSQL / Supabase Migration Schema
-- Apply in Supabase SQL Editor or via migrations when deploying with Supabase/Postgres.
-- Note: Direct client reads to `assignments` and token hashes are locked down via RLS;
-- perform draw generation and private assignment reads via FastAPI service role or RPC.

create extension if not exists pgcrypto;

create table if not exists public.rooms (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    name text not null check (char_length(name) between 1 and 60),
    host_name text not null check (char_length(host_name) between 1 and 36),
    host_token_hash text not null,
    host_avatar_color text not null,
    target_count integer not null default 8 check (target_count between 2 and 100),
    status text not null default 'lobby' check (status in ('lobby', 'drawn', 'completed')),
    round_number integer not null default 1,
    total_participants integer not null default 0,
    created_at timestamptz not null default now(),
    locked_at timestamptz,
    drawn_at timestamptz,
    completed_at timestamptz,
    finale_revealed_at timestamptz
);

create table if not exists public.participants (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null references public.rooms(id) on delete cascade,
    display_name text not null check (char_length(display_name) between 1 and 36),
    display_name_norm text not null,
    avatar_color text not null,
    chit_style jsonb,
    token_hash text not null unique,
    recovery_pin_hash text,
    guess_giver_id uuid,
    is_host boolean not null default false,
    is_ready boolean not null default false,
    joined_at timestamptz not null default now(),
    unique (room_id, display_name_norm)
);

create table if not exists public.exclusions (
    room_id uuid not null references public.rooms(id) on delete cascade,
    participant_a uuid not null references public.participants(id) on delete cascade,
    participant_b uuid not null references public.participants(id) on delete cascade,
    primary key (room_id, participant_a, participant_b),
    check (participant_a <> participant_b)
);

create table if not exists public.assignments (
    room_id uuid not null references public.rooms(id) on delete cascade,
    giver_id uuid not null references public.participants(id) on delete cascade,
    receiver_id uuid not null references public.participants(id) on delete cascade,
    secret_note text check (secret_note is null or char_length(secret_note) <= 280),
    note_sent_at timestamptz,
    note_shared_at timestamptz,
    created_at timestamptz not null default now(),
    revealed_at timestamptz,
    primary key (room_id, giver_id),
    unique (room_id, receiver_id),
    check (giver_id <> receiver_id)
);

create table if not exists public.activity_events (
    id bigint generated always as identity primary key,
    room_id uuid not null references public.rooms(id) on delete cascade,
    event_type text not null,
    display_name text,
    avatar_color text,
    message text not null,
    created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
    id bigint generated always as identity primary key,
    room_id uuid not null references public.rooms(id) on delete cascade,
    participant_id uuid references public.participants(id) on delete set null,
    display_name text not null,
    avatar_color text not null,
    avatar_style text,
    avatar_seed text,
    is_host boolean not null default false,
    message text not null check (char_length(message) between 1 and 240),
    created_at timestamptz not null default now()
);

create index if not exists idx_rooms_code on public.rooms(code);
create index if not exists idx_participants_room on public.participants(room_id, joined_at);
create index if not exists idx_activity_room on public.activity_events(room_id, id desc);
create index if not exists idx_chat_room on public.chat_messages(room_id, id desc);

-- Security: enable RLS with zero public access so tokens & full assignment maps
-- can never be queried directly from the browser using the anon key.
alter table public.rooms enable row level security;
alter table public.participants enable row level security;
alter table public.assignments enable row level security;
alter table public.exclusions enable row level security;
alter table public.activity_events enable row level security;
alter table public.chat_messages enable row level security;

-- Optional: publish only safe tables (NOT assignments!) for Supabase Realtime.
-- alter publication supabase_realtime add table public.activity_events;
