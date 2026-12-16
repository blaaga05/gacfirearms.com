-- New groups recognize automatically at their scheduled time by default (owner can still untick it).
begin;
alter table public.gac_collections alter column auto_spin set default true;
commit;
