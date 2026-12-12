-- Default unpaid number hold for NEW groups: 20 minutes (existing groups keep their own value).
alter table public.gac_collections alter column hold_minutes set default 20;
