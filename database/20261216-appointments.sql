-- Appointments: members request a visit in open time slots; the owner approves each one.
-- The shop address and contact details are only returned to a member for their own CONFIRMED, upcoming visits.
-- Push alerts (owner: new request / member cancel; member: confirmed / declined / changed / invite / reminders)
-- go through gac_private.appointment_push_queue, delivered by the gac-appointment-push edge function each minute.


create table if not exists gac_private.appointment_settings(
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  timezone text not null default 'America/New_York',
  -- ISO weekday (1=Mon … 7=Sun) → list of ["HH:MM","HH:MM"] open ranges
  weekly jsonb not null default '{"1":[["10:00","17:00"]],"2":[["10:00","17:00"]],"3":[["10:00","17:00"]],"4":[["10:00","17:00"]],"5":[["10:00","17:00"]],"6":[["10:00","14:00"]],"7":[]}',
  slot_minutes integer not null default 30 check (slot_minutes between 10 and 240),
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 120),
  max_days_ahead integer not null default 30 check (max_days_ahead between 1 and 120),
  min_notice_hours integer not null default 24 check (min_notice_hours between 0 and 336),
  cancel_cutoff_hours integer not null default 12 check (cancel_cutoff_hours between 0 and 168),
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  directions text not null default '',
  bring_note text not null default 'Bring a valid government-issued photo ID.',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into gac_private.appointment_settings(singleton) values(true) on conflict do nothing;

create table if not exists gac_private.appointment_blackouts(day date primary key, note text not null default '');

create table if not exists gac_private.appointments(
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gac_profiles(user_id) on delete cascade,
  reason text not null check (reason in ('pickup','nfa','other')),
  note text not null default '' check (char_length(note)<=500),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'requested' check (status in ('requested','confirmed','declined','cancelled','completed','no_show')),
  cancelled_by text check (cancelled_by in ('member','owner')),
  owner_note text not null default '',
  invite_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists appointments_one_per_slot on gac_private.appointments(starts_at) where status in ('requested','confirmed');
create index if not exists appointments_member_idx on gac_private.appointments(member_id,starts_at desc);

create table if not exists gac_private.appointment_invites(
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gac_profiles(user_id) on delete cascade,
  reason text not null check (reason in ('pickup','nfa','other')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  dismissed_at timestamptz
);

create table if not exists gac_private.appointment_push_queue(
  queue_id uuid primary key default gen_random_uuid(),
  appointment_id uuid,
  kind text not null,
  recipients uuid[] not null,
  title text not null,
  body text not null,
  send_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','cancelled')),
  attempt_count integer not null default 0,
  locked_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists appointment_push_due on gac_private.appointment_push_queue(send_at) where status='pending';
revoke all on gac_private.appointment_settings,gac_private.appointment_blackouts,gac_private.appointments,gac_private.appointment_invites,gac_private.appointment_push_queue from public,anon,authenticated;

create or replace function gac_private.appointment_reason_label(p text) returns text language sql immutable set search_path to ''
as $$ select case p when 'pickup' then 'Firearm pickup / transfer' when 'nfa' then 'NFA / suppressor paperwork' else 'Other' end $$;

create or replace function gac_private.appointment_when(p timestamptz) returns text language sql stable set search_path to ''
as $$ select to_char(p at time zone (select timezone from gac_private.appointment_settings where singleton),'Dy Mon FMDD, FMHH12:MI AM') $$;

create or replace function gac_private.appointment_push(p_appt uuid,p_kind text,p_recipients uuid[],p_title text,p_body text,p_send_at timestamptz default clock_timestamp())
returns void language sql security definer set search_path to ''
as $$ insert into gac_private.appointment_push_queue(appointment_id,kind,recipients,title,body,send_at) select p_appt,p_kind,p_recipients,p_title,p_body,p_send_at where cardinality(p_recipients)>0 $$;

create or replace function gac_private.appointment_owner_ids() returns uuid[] language sql stable set search_path to ''
as $$ select coalesce(array_agg(user_id),'{}'::uuid[]) from gac_private.owners $$;

-- Open slots from the weekly hours, minus blackout days, booked/requested visits and the minimum notice.
create or replace function gac_private.appointment_open_slots()
returns setof timestamptz language plpgsql stable set search_path to ''
as $function$
declare s gac_private.appointment_settings; d date; r jsonb; t timestamptz; stop timestamptz; today date; step interval; len interval;
begin
  select * into s from gac_private.appointment_settings where singleton;
  if not found then return; end if;
  today:=(clock_timestamp() at time zone s.timezone)::date;
  len:=make_interval(mins=>s.slot_minutes); step:=make_interval(mins=>s.slot_minutes+s.buffer_minutes);
  for d in select generate_series(today,today+s.max_days_ahead,interval '1 day')::date loop
    continue when exists(select 1 from gac_private.appointment_blackouts b where b.day=d);
    for r in select value from jsonb_array_elements(coalesce(s.weekly->(extract(isodow from d)::int::text),'[]'::jsonb)) loop
      t:=(d+(r->>0)::time) at time zone s.timezone; stop:=(d+(r->>1)::time) at time zone s.timezone;
      while t+len<=stop loop
        if t>=clock_timestamp()+make_interval(hours=>s.min_notice_hours)
           and not exists(select 1 from gac_private.appointments a where a.status in ('requested','confirmed') and a.starts_at<t+len and a.ends_at>t) then
          return next t;
        end if;
        t:=t+step;
      end loop;
    end loop;
  end loop;
end $function$;

-- Member/owner: open slots and the booking rules.
create or replace function public.gac_appointment_slots()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare s gac_private.appointment_settings;
begin
  if auth.uid() is null or not (public.gac_is_member() or public.gac_is_owner()) then raise exception 'Membership required' using errcode='42501'; end if;
  select * into s from gac_private.appointment_settings where singleton;
  return jsonb_build_object('enabled',s.enabled,'timezone',s.timezone,'slot_minutes',s.slot_minutes,'cancel_cutoff_hours',s.cancel_cutoff_hours,
    'slots',case when s.enabled then (select coalesce(jsonb_agg(x order by x),'[]'::jsonb) from gac_private.appointment_open_slots() x) else '[]'::jsonb end);
end $function$;

-- Member: request a visit (owner approves).
create or replace function public.gac_request_appointment(p_starts_at timestamptz,p_reason text,p_note text default '',p_invite uuid default null)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare s gac_private.appointment_settings; v_id uuid; p public.gac_profiles; v_note text:=left(btrim(coalesce(p_note,'')),500);
begin
  if auth.uid() is null or not public.gac_is_member() then raise exception 'Sign in as an active member to book a visit' using errcode='42501'; end if;
  select * into s from gac_private.appointment_settings where singleton;
  if not s.enabled then raise exception 'Visits are not open for booking right now'; end if;
  if p_reason not in ('pickup','nfa','other') then raise exception 'Choose a reason for the visit'; end if;
  if p_reason='other' and char_length(v_note)<3 then raise exception 'Tell GAC what the visit is for'; end if;
  if (select count(*) from gac_private.appointments where member_id=auth.uid() and status in ('requested','confirmed') and starts_at>clock_timestamp())>=2 then
    raise exception 'You already have 2 upcoming visits. Cancel one to book another.'; end if;
  perform pg_advisory_xact_lock(hashtext('gac_appointments'));
  if not exists(select 1 from gac_private.appointment_open_slots() x where x=p_starts_at) then raise exception 'That time was just taken. Pick another time.'; end if;
  insert into gac_private.appointments(member_id,reason,note,starts_at,ends_at,invite_id)
  values(auth.uid(),p_reason,v_note,p_starts_at,p_starts_at+make_interval(mins=>s.slot_minutes),p_invite) returning id into v_id;
  if p_invite is not null then update gac_private.appointment_invites set used_at=now() where id=p_invite and member_id=auth.uid(); end if;
  select * into p from public.gac_profiles where user_id=auth.uid();
  perform gac_private.appointment_push(v_id,'owner_request',gac_private.appointment_owner_ids(),'New visit request',
    p.callsign||' asked for '||gac_private.appointment_when(p_starts_at)||' · '||gac_private.appointment_reason_label(p_reason)||'. Open GAC to approve.');
  return v_id;
end $function$;

-- Member: own visits (+ shop contact details only on confirmed upcoming visits) and open invites.
create or replace function public.gac_my_appointments()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare s gac_private.appointment_settings;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into s from gac_private.appointment_settings where singleton;
  return jsonb_build_object(
    'timezone',s.timezone,'enabled',s.enabled,'cancel_cutoff_hours',s.cancel_cutoff_hours,
    'appointments',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'reason',a.reason,'note',a.note,'starts_at',a.starts_at,'ends_at',a.ends_at,'status',a.status,'owner_note',a.owner_note,
        'contact',case when a.status='confirmed' and a.ends_at>clock_timestamp() then jsonb_build_object('address',s.address,'phone',s.phone,'email',s.email,'directions',s.directions,'bring',s.bring_note) end)
      order by a.starts_at desc),'[]'::jsonb) from (select * from gac_private.appointments where member_id=auth.uid() order by starts_at desc limit 20) a),
    'invites',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'reason',i.reason,'created_at',i.created_at) order by i.created_at desc),'[]'::jsonb)
      from gac_private.appointment_invites i where i.member_id=auth.uid() and i.used_at is null and i.dismissed_at is null and i.created_at>now()-interval '30 days'));
end $function$;

-- Member: cancel (requested anytime; confirmed only before the cutoff).
create or replace function public.gac_cancel_my_appointment(p_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare a gac_private.appointments; s gac_private.appointment_settings; p public.gac_profiles;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into s from gac_private.appointment_settings where singleton;
  select * into a from gac_private.appointments where id=p_id and member_id=auth.uid() for update;
  if not found or a.status not in ('requested','confirmed') then raise exception 'This visit can no longer be cancelled'; end if;
  if a.status='confirmed' and a.starts_at-clock_timestamp()<make_interval(hours=>s.cancel_cutoff_hours) then
    raise exception 'It is less than % hours before your visit. Message GAC to cancel.',s.cancel_cutoff_hours; end if;
  update gac_private.appointments set status='cancelled',cancelled_by='member',updated_at=now() where id=p_id;
  update gac_private.appointment_push_queue set status='cancelled' where appointment_id=p_id and status='pending' and kind like 'member_reminder%';
  select * into p from public.gac_profiles where user_id=auth.uid();
  perform gac_private.appointment_push(p_id,'owner_cancel',gac_private.appointment_owner_ids(),'Visit cancelled',
    p.callsign||' cancelled their visit on '||gac_private.appointment_when(a.starts_at)||'.');
end $function$;

-- Member: dismiss an invite.
create or replace function public.gac_dismiss_appointment_invite(p_id uuid)
returns void language sql security definer set search_path to ''
as $$ update gac_private.appointment_invites set dismissed_at=now() where id=p_id and member_id=auth.uid() and used_at is null $$;

-- Owner: settings.
create or replace function public.gac_owner_appointment_settings()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select to_jsonb(s)-'singleton' from gac_private.appointment_settings s where singleton)
    ||jsonb_build_object('blackouts',(select coalesce(jsonb_agg(jsonb_build_object('day',day,'note',note) order by day),'[]'::jsonb) from gac_private.appointment_blackouts where day>=current_date-1));
end $function$;

create or replace function public.gac_owner_save_appointment_settings(p jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare k text; r jsonb;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  if jsonb_typeof(p->'weekly')<>'object' then raise exception 'Weekly hours are missing'; end if;
  for k in select jsonb_object_keys(p->'weekly') loop
    if k !~ '^[1-7]$' then raise exception 'Invalid weekday'; end if;
    for r in select value from jsonb_array_elements(p->'weekly'->k) loop
      if (r->>0)::time>=(r->>1)::time then raise exception 'Each open range must end after it starts'; end if;
    end loop;
  end loop;
  update gac_private.appointment_settings set
    enabled=coalesce((p->>'enabled')::boolean,enabled),weekly=p->'weekly',
    slot_minutes=coalesce((p->>'slot_minutes')::int,slot_minutes),buffer_minutes=coalesce((p->>'buffer_minutes')::int,buffer_minutes),
    max_days_ahead=coalesce((p->>'max_days_ahead')::int,max_days_ahead),min_notice_hours=coalesce((p->>'min_notice_hours')::int,min_notice_hours),
    cancel_cutoff_hours=coalesce((p->>'cancel_cutoff_hours')::int,cancel_cutoff_hours),
    address=left(coalesce(p->>'address',address),300),phone=left(coalesce(p->>'phone',phone),40),email=left(coalesce(p->>'email',email),200),
    directions=left(coalesce(p->>'directions',directions),600),bring_note=left(coalesce(p->>'bring_note',bring_note),600),
    updated_at=now(),updated_by=auth.uid() where singleton;
  if (p->>'enabled')::boolean and (select btrim(address)='' from gac_private.appointment_settings where singleton) then
    raise exception 'Add your shop address before turning on bookings'; end if;
end $function$;

create or replace function public.gac_owner_set_blackout(p_day date,p_note text,p_blocked boolean)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  if p_blocked then insert into gac_private.appointment_blackouts(day,note) values(p_day,left(coalesce(p_note,''),120)) on conflict(day) do update set note=excluded.note;
  else delete from gac_private.appointment_blackouts where day=p_day; end if;
end $function$;

-- Owner: visits list (with the member's phone for coordinating).
create or replace function public.gac_owner_appointments()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'member_id',a.member_id,'callsign',p.callsign,'full_name',p.full_name,'phone',p.phone,
      'reason',a.reason,'note',a.note,'starts_at',a.starts_at,'ends_at',a.ends_at,'status',a.status,'cancelled_by',a.cancelled_by,'owner_note',a.owner_note,'created_at',a.created_at)
    order by a.starts_at),'[]'::jsonb)
    from gac_private.appointments a join public.gac_profiles p on p.user_id=a.member_id
    where a.starts_at>now()-interval '30 days' or a.status in ('requested','confirmed'));
end $function$;

create or replace function gac_private.appointment_queue_reminders(a gac_private.appointments)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update gac_private.appointment_push_queue set status='cancelled' where appointment_id=a.id and status='pending' and kind like 'member_reminder%';
  if a.starts_at-interval '24 hours'>clock_timestamp()+interval '30 minutes' then
    perform gac_private.appointment_push(a.id,'member_reminder_day',array[a.member_id],'Visit tomorrow',
      'Your GAC visit is '||gac_private.appointment_when(a.starts_at)||'. Your account has the address and details.',a.starts_at-interval '24 hours');
  end if;
  if a.starts_at-interval '1 hour'>clock_timestamp() then
    perform gac_private.appointment_push(a.id,'member_reminder_hour',array[a.member_id],'Visit in 1 hour',
      'Your GAC visit is at '||to_char(a.starts_at at time zone (select timezone from gac_private.appointment_settings where singleton),'FMHH12:MI AM')||'. Bring your photo ID.',a.starts_at-interval '1 hour');
  end if;
end $function$;

-- Owner: confirm / decline / cancel / completed / no-show.
create or replace function public.gac_owner_decide_appointment(p_id uuid,p_action text,p_note text default '')
returns void language plpgsql security definer set search_path to ''
as $function$
declare a gac_private.appointments; v_note text:=left(btrim(coalesce(p_note,'')),300);
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  select * into a from gac_private.appointments where id=p_id for update;
  if not found then raise exception 'Visit not found'; end if;
  if p_action='confirm' and a.status='requested' then
    update gac_private.appointments set status='confirmed',owner_note=v_note,updated_at=now() where id=p_id returning * into a;
    perform gac_private.appointment_push(a.id,'member_confirmed',array[a.member_id],'Visit confirmed',
      'Your GAC visit is confirmed for '||gac_private.appointment_when(a.starts_at)||'. Open your account for the address.');
    perform gac_private.appointment_queue_reminders(a);
  elsif p_action='decline' and a.status='requested' then
    update gac_private.appointments set status='declined',owner_note=v_note,updated_at=now() where id=p_id;
    perform gac_private.appointment_push(a.id,'member_declined',array[a.member_id],'Visit request not approved',
      'GAC couldn''t take your visit on '||gac_private.appointment_when(a.starts_at)||'.'||case when v_note<>'' then ' '||v_note else ' Pick another time in your account.' end);
  elsif p_action='cancel' and a.status in ('requested','confirmed') then
    update gac_private.appointments set status='cancelled',cancelled_by='owner',owner_note=v_note,updated_at=now() where id=p_id;
    update gac_private.appointment_push_queue set status='cancelled' where appointment_id=p_id and status='pending' and kind like 'member_reminder%';
    perform gac_private.appointment_push(a.id,'member_cancelled',array[a.member_id],'Visit cancelled',
      'GAC cancelled your visit on '||gac_private.appointment_when(a.starts_at)||'.'||case when v_note<>'' then ' '||v_note else '' end);
  elsif p_action in ('completed','no_show') and a.status='confirmed' then
    update gac_private.appointments set status=p_action,updated_at=now() where id=p_id;
    update gac_private.appointment_push_queue set status='cancelled' where appointment_id=p_id and status='pending';
  else
    raise exception 'That change is not possible for this visit anymore';
  end if;
end $function$;

-- Owner: move a visit to another time (any time that does not overlap another visit); it becomes confirmed.
create or replace function public.gac_owner_reschedule_appointment(p_id uuid,p_starts_at timestamptz,p_note text default '')
returns void language plpgsql security definer set search_path to ''
as $function$
declare a gac_private.appointments; s gac_private.appointment_settings;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  select * into s from gac_private.appointment_settings where singleton;
  select * into a from gac_private.appointments where id=p_id for update;
  if not found or a.status not in ('requested','confirmed') then raise exception 'Only upcoming visits can be moved'; end if;
  if p_starts_at<=clock_timestamp() then raise exception 'Pick a future time'; end if;
  perform pg_advisory_xact_lock(hashtext('gac_appointments'));
  if exists(select 1 from gac_private.appointments x where x.id<>p_id and x.status in ('requested','confirmed') and x.starts_at<p_starts_at+make_interval(mins=>s.slot_minutes) and x.ends_at>p_starts_at) then
    raise exception 'Another visit is already at that time'; end if;
  update gac_private.appointments set starts_at=p_starts_at,ends_at=p_starts_at+make_interval(mins=>s.slot_minutes),status='confirmed',owner_note=left(btrim(coalesce(p_note,'')),300),updated_at=now()
  where id=p_id returning * into a;
  perform gac_private.appointment_push(a.id,'member_moved',array[a.member_id],'Visit time changed',
    'GAC moved your visit to '||gac_private.appointment_when(a.starts_at)||'. Open your account for details.');
  perform gac_private.appointment_queue_reminders(a);
end $function$;

-- Owner: ask a member to book a visit; drops a message into their GAC conversation and pushes them.
create or replace function public.gac_owner_invite_appointment(p_member uuid,p_reason text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  if p_reason not in ('pickup','nfa','other') then raise exception 'Choose a reason'; end if;
  if not exists(select 1 from public.gac_profiles where user_id=p_member and status='active') then raise exception 'Choose an active member'; end if;
  insert into gac_private.appointment_invites(member_id,reason,created_by) values(p_member,p_reason,auth.uid()) returning id into v_id;
  insert into public.gac_messages(member_id,sender_id,sender_kind,body)
  values(p_member,auth.uid(),'gac','Please book a visit to GAC ('||gac_private.appointment_reason_label(p_reason)||'). Open My account → Appointments and tap "Pick a time". You''ll get the address once your visit is confirmed.');
  perform gac_private.appointment_push(null,'member_invite',array[p_member],'Book your GAC visit',
    'GAC asked you to schedule a visit ('||gac_private.appointment_reason_label(p_reason)||'). Tap to pick a time.');
  return v_id;
end $function$;

-- Server (push sender).
create or replace function public.gac_claim_appointment_pushes(p_limit integer default 20)
returns table(queue_id uuid,recipients uuid[],title text,body text)
language plpgsql security definer set search_path to ''
as $function$
#variable_conflict use_column
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  return query
  update gac_private.appointment_push_queue q set status='processing',locked_until=clock_timestamp()+interval '2 minutes',attempt_count=q.attempt_count+1
  where q.queue_id in (select x.queue_id from gac_private.appointment_push_queue x
     where (x.status='pending' or (x.status='processing' and x.locked_until<clock_timestamp())) and x.send_at<=clock_timestamp() and x.attempt_count<5
     order by x.send_at limit greatest(1,least(p_limit,50)) for update skip locked)
  returning q.queue_id,q.recipients,q.title,q.body;
end $function$;

create or replace function public.gac_finish_appointment_push(p_queue_id uuid,p_success boolean,p_error text default null)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  update gac_private.appointment_push_queue set status=case when p_success then 'sent' when attempt_count>=5 then 'failed' else 'pending' end,
    sent_at=case when p_success then clock_timestamp() end,locked_until=null,last_error=left(p_error,300),
    send_at=case when p_success then send_at else clock_timestamp()+interval '2 minutes' end
  where queue_id=p_queue_id;
end $function$;

create or replace function gac_private.invoke_appointment_push()
returns bigint language plpgsql security definer set search_path to ''
as $function$
declare endpoint text; token text; request_id bigint;
begin
  if not exists(select 1 from gac_private.appointment_push_queue where status in ('pending','processing') and send_at<=clock_timestamp()) then return null; end if;
  select replace(s.endpoint,'gac-payment-recovery','gac-appointment-push') into strict endpoint from gac_private.payment_recovery_state s where singleton;
  select decrypted_secret into strict token from vault.decrypted_secrets where name='gac_payment_recovery_token';
  select net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','x-gac-recovery-token',token),body:='{}'::jsonb,timeout_milliseconds:=30000) into request_id;
  return request_id;
end $function$;

do $r$ declare f text; begin
  foreach f in array array['appointment_reason_label(text)','appointment_when(timestamptz)','appointment_push(uuid,text,uuid[],text,text,timestamptz)',
    'appointment_owner_ids()','appointment_open_slots()','appointment_queue_reminders(gac_private.appointments)','invoke_appointment_push()'] loop
    execute 'revoke all on function gac_private.'||f||' from public,anon,authenticated';
  end loop;
end $r$;
do $g$ declare f text; begin
  foreach f in array array['gac_appointment_slots()','gac_request_appointment(timestamptz,text,text,uuid)','gac_my_appointments()','gac_cancel_my_appointment(uuid)',
    'gac_dismiss_appointment_invite(uuid)','gac_owner_appointment_settings()','gac_owner_save_appointment_settings(jsonb)','gac_owner_set_blackout(date,text,boolean)',
    'gac_owner_appointments()','gac_owner_decide_appointment(uuid,text,text)','gac_owner_reschedule_appointment(uuid,timestamptz,text)','gac_owner_invite_appointment(uuid,text)'] loop
    execute 'revoke all on function public.'||f||' from public,anon'; execute 'grant execute on function public.'||f||' to authenticated';
  end loop;
  foreach f in array array['gac_claim_appointment_pushes(integer)','gac_finish_appointment_push(uuid,boolean,text)'] loop
    execute 'revoke all on function public.'||f||' from public,anon,authenticated'; execute 'grant execute on function public.'||f||' to service_role';
  end loop;
end $g$;

select cron.schedule('gac-appointment-push','* * * * *','select gac_private.invoke_appointment_push()');

