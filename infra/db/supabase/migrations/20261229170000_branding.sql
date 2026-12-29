-- Phase SaaS 4, étape 4 : marque de l'atelier (EF-41). Un logo et deux couleurs, réglés par
-- le propriétaire, appliqués à sa vitrine publique.
--
-- La base ne garde que des valeurs simples : deux couleurs `#rrggbb` et la clé du logo, qu'elle
-- calcule elle-même sous `org/{org_id}/brand/`. Aucun CSS libre. La correction du contraste
-- est un calcul d'affichage (`packages/core/src/brand`) : la teinte choisie est gardée telle
-- quelle ici.

create domain public.hex_color as text check (value ~ '^#[0-9a-f]{6}$');
create type public.logo_format as enum ('png', 'jpeg', 'webp');

alter table public.organizations
  add column brand_primary public.hex_color,
  add column brand_accent public.hex_color,
  -- Clé du logo dans le stockage, et format du fichier. Vides : pas de logo, les initiales.
  add column logo_key text,
  add column logo_format public.logo_format,
  add column logo_updated_at timestamptz;

create function private.brand_json(o public.organizations)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'primary', o.brand_primary, 'accent', o.brand_accent,
    -- La date change à chaque nouveau logo : elle sert de version à son adresse.
    'logoVersion', case when o.logo_key is not null then to_char(o.logo_updated_at at time zone 'utc', 'YYYYMMDDHH24MISS') end);
$$;

/** Marque de l'atelier, pour ses membres. */
create function public.workshop_branding(target_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(target_org) then
    return null;
  end if;
  return (select private.brand_json(o) || jsonb_build_object('name', o.name, 'slug', o.slug) from public.organizations o where o.id = target_org);
end $$;

/** Règle les deux couleurs. Réservé au propriétaire. `null` : retour aux couleurs de SpaceFit. */
create function public.set_branding(target_org uuid, primary_color text, accent_color text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.organizations;
begin
  if not private.is_org_owner(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  update public.organizations
    set brand_primary = lower(primary_color), brand_accent = lower(accent_color)
    where id = target_org returning * into o;
  return private.brand_json(o);
end $$;

/**
 * Déclare un nouveau logo et rend la clé où l'API doit l'écrire. La clé vient d'ici, jamais de
 * la requête. `logo_format` vide : le logo est retiré.
 */
create function public.set_logo(target_org uuid, new_format public.logo_format)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.organizations;
begin
  if not private.is_org_owner(target_org) then
    raise exception 'organization not found' using errcode = 'SF404';
  end if;
  update public.organizations
    set logo_format = new_format,
        logo_key = case when new_format is null then null else 'org/' || target_org || '/brand/logo.' || new_format end,
        logo_updated_at = now()
    where id = target_org returning * into o;
  return private.brand_json(o) || jsonb_build_object('key', o.logo_key);
end $$;

/** Logo d'une vitrine, pour un visiteur : la clé et le format. `null` sans logo ou sans vitrine active. */
create function public.public_showcase_logo(org_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('key', o.logo_key, 'format', o.logo_format)
  from public.organizations o where o.slug = lower(org_slug) and o.status = 'active' and o.logo_key is not null;
$$;

/* ── La marque accompagne tout ce que voit un visiteur ───────────────────────────────── */

create or replace function public.public_showcase(org_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
begin
  if o.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'slug', o.slug, 'name', o.name, 'brand', private.brand_json(o),
    'items', coalesce((
      select jsonb_agg(private.showcase_item_json(i, true) order by i.published_at desc)
      from public.showcase_items i where i.org_id = o.id and i.published_at is not null), '[]'::jsonb));
end $$;

create or replace function public.public_showcase_item(org_slug text, target_item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations := private.showcase_org(org_slug);
  i public.showcase_items;
begin
  if o.id is null then
    return null;
  end if;
  select * into i from public.showcase_items x where x.org_id = o.id and x.id = target_item and x.published_at is not null;
  if i.id is null then
    return null;
  end if;
  perform private.bump_activity(o.id, null, 'showcase_view', 1);
  return jsonb_build_object('slug', o.slug, 'workshop', o.name, 'brand', private.brand_json(o), 'item', private.showcase_item_json(i, true));
end $$;

create or replace function public.public_quote(token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q public.quote_requests;
  o public.organizations;
begin
  select * into q from public.quote_requests x where x.token_hash = encode(sha256(convert_to(coalesce(token, ''), 'UTF8')), 'hex');
  if q.id is null then
    return null;
  end if;
  select * into o from public.organizations x where x.id = q.org_id and x.status = 'active';
  if o.id is null then
    return null;
  end if;
  return private.quote_json(q) - 'email' - 'creationId' || jsonb_build_object('slug', o.slug, 'workshop', o.name, 'brand', private.brand_json(o));
end $$;

/* ── Droits ──────────────────────────────────────────────────────────────────────────── */

-- Les colonnes de la marque ne s'écrivent que par les fonctions ci-dessus (le droit de mise à
-- jour d'un membre reste limité à `name`).
revoke all on function
  private.brand_json(public.organizations), public.workshop_branding(uuid),
  public.set_branding(uuid, text, text), public.set_logo(uuid, public.logo_format), public.public_showcase_logo(text)
  from public, anon, authenticated;
grant execute on function public.workshop_branding(uuid), public.set_branding(uuid, text, text), public.set_logo(uuid, public.logo_format) to authenticated;
grant execute on function public.public_showcase_logo(text) to anon, authenticated;
