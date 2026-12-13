-- Abandoned or declined firearm checkouts stay in 'pending_authorization', and the shop catalog hides any firearm
-- with an open checkout. gac_expire_firearm_checkouts() releases them after 20 minutes, but nothing was calling it,
-- so a declined card left the item hidden indefinitely. Run it every 5 minutes.
select cron.unschedule(jobid) from cron.job where jobname = 'gac-firearm-checkout-expiry';
select cron.schedule('gac-firearm-checkout-expiry', '*/5 * * * *', $$select public.gac_expire_firearm_checkouts()$$);
