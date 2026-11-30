create table if not exists public.participant_wishlists (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique references public.draw_participants(id) on delete cascade,
  edit_token_hash text not null unique check (edit_token_hash ~ '^[a-f0-9]{64}$'),
  items jsonb not null default '{"ideas":[],"interests":"","favourite_colours":"","avoid":""}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint wishlist_items_object check (jsonb_typeof(items) = 'object')
);
alter table public.participant_wishlists enable row level security;
revoke all on public.participant_wishlists from anon, authenticated;
grant all on public.participant_wishlists to service_role;
create index if not exists participant_wishlists_participant_idx on public.participant_wishlists(participant_id);