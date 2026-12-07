-- 053: "Notes for staff" — a note the client writes themselves on /book/account (special requests,
-- allergies, preferences). Kept on their profile; staff see it in the client profile window.
-- Separate from clients.notes, which only staff write. Safe to re-run.
alter table clients add column if not exists client_notes text;
