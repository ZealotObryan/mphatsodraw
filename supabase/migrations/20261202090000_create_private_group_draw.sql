-- Atomic creation of a draw that uses one universal group participation link.
create or replace function public.create_private_group_draw_with_wishlists(
  p_event jsonb,p_names jsonb,p_token_hashes jsonb,p_wishlist_hashes jsonb,p_assignment jsonb,
  p_group_link_token_hash text,p_organizer_token_hash text,p_group_pin_hash text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_draw_id uuid;
  v_ids uuid[] := array[]::uuid[];
  v_id uuid;
  v_name text;
  v_hash text;
  v_wishlist_hash text;
  v_i integer;
  v_n integer;
  v_recipient integer;
  v_expires_at timestamptz;
begin
  if jsonb_typeof(p_names)<>'array' or jsonb_typeof(p_token_hashes)<>'array'
     or jsonb_typeof(p_wishlist_hashes)<>'array' or jsonb_typeof(p_assignment)<>'array'
     or p_group_link_token_hash !~ '^[a-f0-9]{64}$'
     or p_organizer_token_hash !~ '^[a-f0-9]{64}$'
     or p_group_pin_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid group draw payload';
  end if;
  v_n:=jsonb_array_length(p_names);
  if v_n<3 or v_n>120 or jsonb_array_length(p_token_hashes)<>v_n
     or jsonb_array_length(p_wishlist_hashes)<>v_n or jsonb_array_length(p_assignment)<>v_n then
    raise exception 'Invalid group draw payload';
  end if;
  v_expires_at:=greatest(now()+interval '180 days',
    coalesce((((nullif(p_event->>'draw_date',''))::date+91)::timestamp at time zone 'UTC'),now()+interval '180 days'));
  insert into public.draws(title,budget,currency,draw_date,message,expires_at,participation_mode,group_link_token_hash,organizer_token_hash,group_pin_hash)
  values(coalesce(nullif(left(p_event->>'title',120),''),'Secret Santa'),
    nullif(p_event->>'budget','')::numeric,coalesce(nullif(left(p_event->>'currency',3),''),'MWK'),
    nullif(p_event->>'draw_date','')::date,left(coalesce(p_event->>'message',''),1000),v_expires_at,
    'group',p_group_link_token_hash,p_organizer_token_hash,p_group_pin_hash)
  returning id into v_draw_id;
  for v_i in 0..v_n-1 loop
    v_name:=btrim(p_names->>v_i);v_hash:=p_token_hashes->>v_i;v_wishlist_hash:=p_wishlist_hashes->>v_i;
    if v_name='' or v_hash !~ '^[a-f0-9]{64}$' or v_wishlist_hash !~ '^[a-f0-9]{64}$' then
      raise exception 'Invalid participant data';
    end if;
    insert into public.draw_participants(draw_id,display_name,reveal_token_hash)
    values(v_draw_id,v_name,v_hash) returning id into v_id;
    v_ids:=array_append(v_ids,v_id);
    insert into public.participant_wishlists(participant_id,edit_token_hash) values(v_id,v_wishlist_hash);
  end loop;
  for v_i in 0..v_n-1 loop
    if (p_assignment->>v_i) !~ '^[0-9]+$' then raise exception 'Invalid assignment'; end if;
    v_recipient:=(p_assignment->>v_i)::integer;
    if v_recipient<0 or v_recipient>=v_n or v_recipient=v_i then raise exception 'Invalid assignment'; end if;
    update public.draw_participants set recipient_id=v_ids[v_recipient+1] where id=v_ids[v_i+1];
  end loop;
  return jsonb_build_object('draw_id',v_draw_id,'participant_count',v_n);
end;
$$;
revoke all on function public.create_private_group_draw_with_wishlists(jsonb,jsonb,jsonb,jsonb,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.create_private_group_draw_with_wishlists(jsonb,jsonb,jsonb,jsonb,jsonb,text,text,text) to service_role;
