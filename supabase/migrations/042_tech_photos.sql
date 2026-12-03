-- 042: a photo per nail tech (Admin → Nail Techs). Shown on the booking page
-- where clients pick a professional, so they can recognise their last tech
-- even if they forgot the name. Files go in the public "service-images" bucket
-- (migration 037: everyone reads, only the owner writes) under techs/.
-- Safe to re-run.
alter table if exists nail_techs add column if not exists photo_url text;
