-- Default settings
insert into settings (key, value) values
  ('tax_rate', '0.13'),
  ('salon_name', 'Glamour Nails'),
  ('currency', 'CAD')
on conflict (key) do nothing;

-- Sample service catalog
insert into service_catalog (name, category, price) values
  ('Basic Manicure', 'Manicure', 25.00),
  ('Gel Manicure', 'Manicure', 45.00),
  ('Shellac Manicure', 'Manicure', 40.00),
  ('French Manicure', 'Manicure', 35.00),
  ('Basic Pedicure', 'Pedicure', 35.00),
  ('Gel Pedicure', 'Pedicure', 55.00),
  ('Deluxe Pedicure', 'Pedicure', 65.00),
  ('Acrylic Full Set', 'Acrylic', 60.00),
  ('Acrylic Fill', 'Acrylic', 35.00),
  ('Dip Powder Full Set', 'Dip', 55.00),
  ('Dip Powder Fill', 'Dip', 40.00),
  ('Nail Art (per nail)', 'Add-on', 5.00),
  ('Nail Repair (per nail)', 'Add-on', 5.00),
  ('Paraffin Wax Treatment', 'Add-on', 15.00),
  ('Polish Change (Hands)', 'Polish', 15.00),
  ('Polish Change (Feet)', 'Polish', 18.00)
on conflict do nothing;
