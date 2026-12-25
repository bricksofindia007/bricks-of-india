-- boi:issue 1163
-- boi:backup-tables public.set_launches
-- boi:expect-before select count(*) from public.set_launches where region = 'US' and set_number in ('75463','75464','11392','11394','43324','43332','67021','71887','71888','76481','76482','76487','80123') = 0
-- boi:expect-after select count(*) from public.set_launches where region = 'US' and set_number in ('75463','75464','11392','11394','43324','43332','67021','71887','71888','76481','76482','76487','80123') = 13
-- Upcoming sets page: 13 sets announced for the US are added.
INSERT INTO public.set_launches (set_number, name, region, launch_date, status, source_url, checked_at) VALUES
  ('75463', 'Luke Skywalker''s X-Wing Microfighter', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/categories/coming-soon', now()),
  ('75464', 'Anakin Skywalker''s Jedi Starfighter', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/categories/coming-soon', now()),
  ('11392', 'Dune: Shai-Hulud - Sandworm of Arrakis', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/dune-shai-hulud-sandworm-of-arrakis-11392', now()),
  ('11394', 'French Bulldog Puppy', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/french-bulldog-puppy-11394', now()),
  ('43324', 'Lady and the Tramp', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/lady-and-the-tramp-43324', now()),
  ('43332', 'Zootopia''s Judy & Nick', 'US', DATE '2027-03-01', 'announced', 'https://www.lego.com/en-us/product/zootopias-judy-nick-43332', now()),
  ('67021', 'Doctor Doom Collectors'' Edition', 'US', DATE '2027-03-01', 'announced', 'https://www.lego.com/en-us/product/doctor-doom-collectors-edition-67021', now()),
  ('71887', 'Oni Demon Mech', 'US', DATE '2027-03-01', 'announced', 'https://www.lego.com/en-us/product/oni-demon-mech-71887', now()),
  ('71888', 'Ivo''s Ninja Dojo', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/ivos-ninja-dojo-71888', now()),
  ('76481', 'Privet Drive', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/privet-drive-76481', now()),
  ('76482', 'Gryffindor Common Room', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/gryffindor-common-room-76482', now()),
  ('76487', 'Hogwarts Express & Platform 9¾', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/hogwarts-express-platform-9-76487', now()),
  ('80123', 'Spring Festival Voyage', 'US', DATE '2027-01-01', 'announced', 'https://www.lego.com/en-us/product/spring-festival-voyage-80123', now())
ON CONFLICT (set_number, region) DO NOTHING;
