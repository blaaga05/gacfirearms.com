-- Shop products: several photos (first = main) and a specifications list.
-- images: public photo URLs or /assets/ paths, in display order (max 10). image_path stays the main photo.
-- specs: [{"label":"Magnification","value":"1-6x24mm"}, ...] in display order (max 40 rows).
alter table public.gac_merch_products
  add column if not exists images text[] not null default '{}',
  add column if not exists specs jsonb not null default '[]'::jsonb;
alter table public.gac_merch_products drop constraint if exists gac_merch_products_images_check;
alter table public.gac_merch_products add constraint gac_merch_products_images_check
  check (cardinality(images) <= 10 and array_position(images, null) is null);
alter table public.gac_merch_products drop constraint if exists gac_merch_products_specs_check;
alter table public.gac_merch_products add constraint gac_merch_products_specs_check
  check (jsonb_typeof(specs) = 'array' and jsonb_array_length(specs) <= 40 and octet_length(specs::text) <= 20000);
