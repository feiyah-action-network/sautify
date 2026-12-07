-- Allow vote orders paid through Sautify Pay (Safaricom Daraja). Existing rows,
-- states and vote-counting rules are unchanged: settle_invoice still counts only
-- COMPLETE with api_ref = order id, at least(requested, floor(paid / unit_price)).
alter table public.vote_orders drop constraint vote_orders_provider_chk;
alter table public.vote_orders add constraint vote_orders_provider_chk
  check (provider = any (array['intasend'::text, 'simulator'::text, 'daraja'::text]));
