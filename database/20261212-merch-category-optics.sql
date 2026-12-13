-- Adds an Optics category to products (shown as an Optics tab on the Shop page).
alter table public.gac_merch_products drop constraint if exists gac_merch_products_category_check;
alter table public.gac_merch_products add constraint gac_merch_products_category_check check (category in ('merch','accessories','optics'));
