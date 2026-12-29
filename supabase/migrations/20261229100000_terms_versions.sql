-- CGV centralisees (29 dec 2026, demande Geoffroy) : une source unique, versionnee,
-- editee dans /admin/terms et affichee sur guest.quintamor.com/terms.
-- Une version PUBLIEE est immuable (preuve de ce que les guests ont accepte).
create table if not exists public.terms_versions (
  id uuid primary key default gen_random_uuid(),
  version text not null unique check (version ~ '^[0-9]+(\.[0-9]+)*$'),
  body text not null default '',
  change_note text,
  pdf_url text,
  effective_from date,
  published_at timestamptz,
  published_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (published_at is null or effective_from is not null)
);
-- Un seul brouillon a la fois.
create unique index if not exists terms_versions_one_draft
  on public.terms_versions ((true)) where published_at is null;

alter table public.terms_versions enable row level security;
revoke all on public.terms_versions from anon, authenticated;
grant select, insert, update, delete on public.terms_versions to authenticated;
create policy "admins manage terms_versions" on public.terms_versions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.terms_versions_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.published_at is not null then
    raise exception 'Version % is published and can no longer be changed or deleted', old.version;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.published_at is not null then
    if length(trim(new.body)) = 0 and new.pdf_url is null then
      raise exception 'Cannot publish empty terms';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists terms_versions_guard on public.terms_versions;
create trigger terms_versions_guard before insert or update or delete
  on public.terms_versions for each row execute function public.terms_versions_guard();

-- Lecture publique : uniquement les versions publiees, jamais le brouillon.
-- Sans argument = version en vigueur ; avec argument = une version archivee.
create or replace function public.get_public_terms(p_version text default null)
returns table (version text, body text, pdf_url text, effective_from date, published_at timestamptz, is_current boolean)
language sql stable security definer set search_path = public as $$
  with cur as (
    select t.id from public.terms_versions t
    where t.published_at is not null and t.effective_from <= current_date
    order by t.published_at desc limit 1
  )
  select t.version, t.body, t.pdf_url, t.effective_from, t.published_at, t.id = (select id from cur)
  from public.terms_versions t
  where t.published_at is not null
    and case when p_version is null then t.id = (select id from cur) else t.version = p_version end;
$$;

-- Version acceptee au paiement. Posee par trigger (stripe-webhook inchange), et
-- SEULEMENT apres que l'admin a confirme que la case Stripe pointe vers /terms
-- (app_settings.terms.stripe_linked_at) : avant, on ne sait pas quel document le
-- guest a vu, donc on laisse null plutot que d'archiver une fausse preuve.
alter table public.terms_acceptances add column if not exists terms_version text;

create or replace function public.stamp_terms_version()
returns trigger language plpgsql security definer set search_path = public as $$
declare linked timestamptz;
begin
  begin
    select (value->>'stripe_linked_at')::timestamptz into linked
      from public.app_settings where key = 'terms';
    if new.terms_version is null and linked is not null and new.accepted_at >= linked then
      select t.version into new.terms_version from public.terms_versions t
       where t.published_at is not null and t.published_at <= now() and t.effective_from <= current_date
       order by t.published_at desc limit 1;
    end if;
  exception when others then
    -- Ne JAMAIS bloquer l'enregistrement d'une acceptation (webhook de paiement).
    raise warning '[terms] version stamp failed: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists stamp_terms_version on public.terms_acceptances;
create trigger stamp_terms_version before insert on public.terms_acceptances
  for each row execute function public.stamp_terms_version();
revoke execute on function public.stamp_terms_version() from public, anon, authenticated;
