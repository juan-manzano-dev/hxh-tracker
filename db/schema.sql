-- HxH Tracker — tabla de progreso sincronizado por Sync ID (Neon Postgres).
-- Sólo accede el servidor (app/api/progress) con DATABASE_URL.

create table if not exists public.hxh_progress (
  sync_id text primary key check (sync_id ~ '^[a-z2-9]{4,12}$'),
  current_episode integer not null default 0 check (current_episode >= 0 and current_episode <= 148),
  target_pace numeric not null default 2 check (target_pace > 0),
  history jsonb not null default '[]'::jsonb,
  rewatches jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
