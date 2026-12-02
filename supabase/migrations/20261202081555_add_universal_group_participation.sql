-- Universal group participation: schema and atomic participant claiming.
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;

alter table public.draws
  add column if not exists participation_mode text not null default 'individual',
  add column if not exists group_link_token_hash text,
  add column if not exists organizer_token_hash text,
  add column if not exists group_pin_hash text;

alter table public.draws drop constraint if exists draws_participation_mode_check;
alter table public.draws add constraint draws_participation_mode_check
  check (participation_mode in ('individual','group'));

create unique index if not exists draws_group_link_token_hash_uidx
  on public.draws(group_link_token_hash) where group_link_token_hash is not null;
create unique index if not exists draws_organizer_token_hash_uidx
  on public.draws(organizer_token_hash) where organizer_token_hash is not null;

alter table public.draw_participants
  add column if not exists claimed_at timestamptz;

create unique index if not exists draw_participants_draw_id_id_uidx on public.draw_participants(draw_id,id);

create table if not exists private.group_join_links(
  draw_id uuid primary key references public.draws(id) on delete cascade,
  join_token_hash text not null unique check(join_token_hash ~ '^[a-f0-9]{64}$'),
  organizer_token_hash text not null unique check(organizer_token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);
create table if not exists private.group_claims(
  participant_id uuid primary key,
  draw_id uuid not null,
  claim_token_hash text not null unique check(claim_token_hash ~ '^[a-f0-9]{64}$'),
  claimed_at timestamptz not null default now(),
  constraint group_claims_participant_draw_fk
    foreign key(draw_id,participant_id)
    references public.draw_participants(draw_id,id) on delete cascade
);
alter table private.group_join_links enable row level security;
alter table private.group_claims enable row level security;
revoke all on private.group_join_links,private.group_claims from public,anon,authenticated,service_role;
grant usage on schema private to service_role;

create or replace function public.claim_group_participant(
  p_group_token_hash text,p_group_pin_hash text,p_participant_id uuid,
  p_reveal_token_hash text,p_wishlist_token_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_draw public.draws%rowtype;
  v_participant public.draw_participants%rowtype;
begin
  if p_group_token_hash !~ '^[a-f0-9]{64}$'
     or p_group_pin_hash !~ '^[a-f0-9]{64}$'
     or p_reveal_token_hash !~ '^[a-f0-9]{64}$'
     or p_wishlist_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid claim details';
  end if;
  select * into v_draw from public.draws
  where group_link_token_hash=p_group_token_hash
    and participation_mode='group' and expires_at>now()
  for update;
  if not found then raise exception 'This group link is invalid or has expired'; end if;
  if v_draw.group_pin_hash is distinct from p_group_pin_hash then
    raise exception 'The group access code is incorrect';
  end if;
  update public.draw_participants
  set claimed_at=now(),reveal_token_hash=p_reveal_token_hash
  where id=p_participant_id and draw_id=v_draw.id and claimed_at is null
  returning * into v_participant;
  if not found then raise exception 'This name has already been claimed'; end if;
  update public.participant_wishlists
  set edit_token_hash=p_wishlist_token_hash,updated_at=now()
  where participant_id=v_participant.id;
  return jsonb_build_object('draw_id',v_draw.id,'draw_title',v_draw.title,
    'participant_name',v_participant.display_name,'expires_at',v_draw.expires_at);
end;
$$;
revoke all on function public.claim_group_participant(text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_group_participant(text,text,uuid,text,text) to service_role;
