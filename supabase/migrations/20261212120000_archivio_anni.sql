-- =============================================================================
-- Archivio degli anni chiusi: una riga per modulo e anno con i dati archiviati.
-- I valori jsonb grandi vengono compressi automaticamente da Postgres (TOAST): un anno intero
-- occupa poco spazio e l'app lo scarica solo quando si vuole guardare il passato.
-- =============================================================================

create table public.archives (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  module     text not null check (module in ('finance')),
  year       smallint not null check (year between 1990 and 2100),
  -- Movimenti dell'anno e saldi iniziali di prima della chiusura (per riaprirlo).
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  -- Riepilogo leggero: numero di movimenti, entrate, spese, investito.
  summary    jsonb not null default '{}' check (jsonb_typeof(summary) = 'object'),
  row_count  integer not null default 0 check (row_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, module, year)
);

alter table public.archives enable row level security;
create policy "solo le proprie righe" on public.archives for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.archives from anon;
grant select, insert, update, delete on public.archives to authenticated;
create trigger set_updated_at before update on public.archives for each row execute function public.set_updated_at();

-- Elenco degli archivi senza scaricarne il contenuto, con lo spazio occupato:
-- stored_bytes è quello reale (compresso), raw_bytes quello del testo non compresso.
create view public.archives_overview with (security_invoker = true) as
  select module, year, row_count, summary, created_at, pg_column_size(data) as stored_bytes, octet_length(data::text) as raw_bytes
  from public.archives;
revoke all on public.archives_overview from anon;
grant select on public.archives_overview to authenticated;
