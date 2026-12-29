-- Phase 4 : vitrine publique et demandes de devis. Un visiteur ne lit que ce qui est publié
-- par un atelier actif, et rien d'un atelier ne fuit vers un autre.
-- Lancement : `npm run db:test` (Supabase local, pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@atelier-a.test', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@atelier-b.test', now());

create function pg_temp.login(user_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.anonymous() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;

create temp table ctx (name text primary key, id uuid, secret text) on commit drop;
grant all on ctx to authenticated, anon;
create function pg_temp.ref(key text) returns uuid language sql as $$ select id from ctx where name = key $$;
create function pg_temp.secret(key text) returns text language sql as $$ select secret from ctx where name = key $$;

insert into public.organizations (id, name, slug, showcase_limit) values
  ('a0000000-0000-0000-0000-00000000000a', 'Atelier A', 'atelier-a', 1),
  ('b0000000-0000-0000-0000-00000000000b', 'Atelier B', 'atelier-b', 5);
insert into public.memberships (org_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
insert into ctx (name, id) values ('a', 'a0000000-0000-0000-0000-00000000000a'), ('b', 'b0000000-0000-0000-0000-00000000000b');

/* ── Alice publie un buffet avec deux matières au choix ──────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.creations (org_id, id, name, schema_version, document) values
  (pg_temp.ref('a'), 'c_buffet', 'Buffet', 1, '{"secret":"A","nodes":{}}'),
  (pg_temp.ref('a'), 'c_table', 'Table', 1, '{"nodes":{}}');

select throws_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_buffet', 7, 'Buffet Rive', '', 1.6, 0.45, 0.8, '{}', true, true)$$,
  'SF005', null, 'une création qui a changé depuis la mesure n''est pas publiée');
insert into ctx (name, id) select 'item', (public.publish_showcase_item(
  pg_temp.ref('a'), 'c_buffet', 1, 'Buffet Rive', 'Buffet 4 portes', 1.6, 0.45, 0.8,
  '{"bois":{"label":"Bois","options":[{"material":"walnut"},{"material":"oak","finish":"huile"}]}}', true, true) ->> 'id')::uuid;
select is(jsonb_array_length(public.showcase_list(pg_temp.ref('a')) -> 'items'), 1, 'l''atelier voit sa fiche');
select throws_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_table', 1, 'Table', '', 2, 0.95, 0.75, '{}', true, true)$$,
  'SF010', null, 'la limite de meubles publiés bloque le suivant');
select lives_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_buffet', 1, 'Buffet Rive', 'Mis à jour', 1.6, 0.45, 0.8,
    '{"bois":{"label":"Bois","options":[{"material":"walnut"},{"material":"oak","finish":"huile"}]}}', true, true)$$,
  'mettre à jour un meuble déjà publié ne compte pas dans la limite');
select throws_ok(
  $$insert into public.showcase_items (org_id, creation_id, name, document, schema_version, sha256, creation_revision, width_m, depth_m, height_m)
    values (pg_temp.ref('a'), 'c_table', 'Pirate', '{}', 1, repeat('0', 64), 1, 1, 1, 1)$$,
  '42501', null, 'une fiche ne s''écrit pas directement dans la table');

-- La création change après la publication : la vitrine garde sa copie figée.
update public.creations set document = '{"secret":"A2","nodes":{}}', revision = 2 where id = 'c_buffet';

/* ── Visiteur sans compte ────────────────────────────────────────────────────────────── */

select pg_temp.anonymous();
select throws_ok($$select * from public.showcase_items$$, '42501', null, 'un visiteur ne lit aucune table de la vitrine');
select throws_ok($$select * from public.quote_requests$$, '42501', null, 'un visiteur ne lit aucune demande');
select throws_ok($$select * from public.creations$$, '42501', null, 'un visiteur ne lit toujours aucune création');
select is(public.public_showcase('inconnu'), null, 'une vitrine inconnue ne répond rien');
select is(public.public_showcase('atelier-a') ->> 'name', 'Atelier A', 'le visiteur lit le nom de l''atelier');
select is(jsonb_array_length(public.public_showcase('atelier-a') -> 'items'), 1, 'et ses meubles publiés');
select is(jsonb_array_length(public.public_showcase('atelier-b') -> 'items'), 0, 'un atelier sans publication a une vitrine vide');
select is(public.public_showcase_item('atelier-a', pg_temp.ref('item')) -> 'item' -> 'document' ->> 'secret', 'A',
  'le visiteur voit la copie figée, pas la création modifiée depuis');
select is(public.public_showcase_item('atelier-b', pg_temp.ref('item')), null, 'un meuble ne se lit pas sous l''adresse d''un autre atelier');
select throws_ok($$select public.showcase_list(pg_temp.ref('a'))$$, '42501', null, 'un visiteur n''appelle pas les fonctions de l''atelier');
select throws_ok($$select public.quote_list(pg_temp.ref('a'))$$, '42501', null, 'ni la liste des demandes');

select throws_ok(
  $$select public.public_request_quote('atelier-a', pg_temp.ref('item'), 'Sonia', 'sonia@example.test', 'Bonjour', null, null, null, '{"bois":5}')$$,
  'SF400', null, 'une matière hors de la liste proposée est refusée');
select throws_ok(
  $$select public.public_request_quote('atelier-a', pg_temp.ref('item'), 'Sonia', 'sonia@example.test', 'Bonjour', null, null, null, '{"pieds":0}')$$,
  'SF400', null, 'une partie sans choix proposé est refusée');
select throws_ok(
  $$select public.public_request_quote('atelier-a', pg_temp.ref('item'), 'Sonia', 'pas-une-adresse', 'Bonjour', null, null, null, '{}')$$,
  '23514', null, 'une adresse invalide est refusée');
insert into ctx (name, id, secret)
  select 'quote', (r ->> 'id')::uuid, r ->> 'token'
  from public.public_request_quote('atelier-a', pg_temp.ref('item'), ' Sonia Mansour ', 'Sonia@Example.test', 'En 170 cm si possible.', 1.7, 0.5, 0.9, '{"bois":1}') r;
select is(public.public_quote(pg_temp.secret('quote')) ->> 'itemName', 'Buffet Rive', 'le demandeur relit sa demande avec son jeton');
select is(public.public_quote(pg_temp.secret('quote')) -> 'reply', 'null'::jsonb, 'sans réponse de l''atelier pour l''instant');
select is(public.public_quote(pg_temp.secret('quote')) ->> 'email', null, 'le lien ne redonne pas l''adresse');
select is(public.public_quote('jeton-invente'), null, 'un jeton inventé ne lit rien');

/* ── Bob (atelier B) : rien de l'atelier A ───────────────────────────────────────────── */

select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select is((select count(*)::int from public.showcase_items), 0, 'B ne voit pas les fiches de A');
select is((select count(*)::int from public.quote_requests), 0, 'B ne voit pas les demandes de A');
select is(public.quote_list(pg_temp.ref('a')), null, 'B ne liste pas les demandes de A');
select throws_ok($$select public.reply_quote(pg_temp.ref('quote'), 'Trop cher', '1 DT', '', null)$$, 'SF404', null, 'B ne répond pas à une demande de A');
select throws_ok($$select public.unpublish_showcase_item(pg_temp.ref('item'))$$, 'SF404', null, 'B ne retire pas un meuble de A');
select throws_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_table', 1, 'Table', '', 2, 0.95, 0.75, '{}', true, true)$$,
  'SF404', null, 'B ne publie pas dans la vitrine de A');

/* ── Alice répond par un devis ───────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.quote_list(pg_temp.ref('a')) -> 0 -> 'materialSelection' -> 'bois' ->> 'material', 'oak', 'la demande garde la matière résolue, pas un indice');
select is(public.quote_list(pg_temp.ref('a')) -> 0 ->> 'email', 'sonia@example.test', 'l''adresse du demandeur est normalisée');
insert into ctx (name, secret)
  select 'reply', public.reply_quote(pg_temp.ref('quote'), 'Faisable en 170 cm.', '1 850 DT', '4 semaines', '2027-01-28') ->> 'token';
select is(public.quote_list(pg_temp.ref('a')) -> 0 ->> 'status', 'answered', 'la demande passe à « répondue »');

select pg_temp.anonymous();
select is(public.public_quote(pg_temp.secret('quote')), null, 'l''ancien lien ne sert plus après la réponse');
select is(public.public_quote(pg_temp.secret('reply')) -> 'reply' ->> 'amount', '1 850 DT', 'le demandeur lit le montant écrit par l''artisan');

/* ── Marque de l'atelier (EF-41) ─────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select is(public.set_branding(pg_temp.ref('a'), '#1F4A3D', '#f2d57a') ->> 'primary', '#1f4a3d', 'le propriétaire règle ses deux couleurs');
select throws_ok($$select public.set_branding(pg_temp.ref('a'), 'red; background:url(x)', '#f2d57a')$$, '23514', null, 'seule une couleur #rrggbb est acceptée, aucun CSS libre');
select is(public.set_logo(pg_temp.ref('a'), 'png') ->> 'key', 'org/a0000000-0000-0000-0000-00000000000a/brand/logo.png', 'la clé du logo est calculée par la base');
select throws_ok($$update public.organizations set brand_primary = '#000000', logo_key = 'org/autre/brand/logo.png' where id = pg_temp.ref('a')$$,
  '42501', null, 'la marque ne s''écrit pas directement dans la table');
select pg_temp.login('bbbbbbbb-0000-0000-0000-000000000002');
select throws_ok($$select public.set_branding(pg_temp.ref('a'), '#000000', '#ffffff')$$, 'SF404', null, 'B ne change pas la marque de A');
select throws_ok($$select public.set_logo(pg_temp.ref('a'), 'png')$$, 'SF404', null, 'B ne change pas le logo de A');
select is(public.workshop_branding(pg_temp.ref('a')), null, 'B ne lit pas les réglages de marque de A');
select pg_temp.anonymous();
select is(public.public_showcase('atelier-a') -> 'brand' ->> 'accent', '#f2d57a', 'le visiteur reçoit la marque avec la vitrine');
select is(public.public_showcase_logo('atelier-b'), null, 'un atelier sans logo n''en sert pas');

/* ── Retrait et suspension ───────────────────────────────────────────────────────────── */

select pg_temp.login('aaaaaaaa-0000-0000-0000-000000000001');
select public.unpublish_showcase_item(pg_temp.ref('item'));
select lives_ok(
  $$select public.publish_showcase_item(pg_temp.ref('a'), 'c_table', 1, 'Table Banquet', '', 2, 0.95, 0.75, '{}', false, true)$$,
  'une fois un meuble retiré, la place est libre pour un autre');
select pg_temp.anonymous();
select is(public.public_showcase_item('atelier-a', pg_temp.ref('item')), null, 'un meuble retiré ne se lit plus');
select is(public.public_showcase('atelier-a') -> 'items' -> 0 -> 'dimensions', 'null'::jsonb, 'les cotes masquées par l''artisan ne sortent pas');

select pg_temp.logout();
update public.organizations set status = 'suspended' where id = pg_temp.ref('a');
select pg_temp.anonymous();
select is(public.public_showcase('atelier-a'), null, 'la vitrine d''un atelier suspendu est masquée');

select pg_temp.logout();
select * from finish();
rollback;
