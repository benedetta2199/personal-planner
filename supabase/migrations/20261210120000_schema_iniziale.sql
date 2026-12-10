-- =============================================================================
-- Personal Planner · schema iniziale per Supabase (Postgres)
--
-- Convenzioni (le stesse del codice dell'app):
--  - ID testuali: si tengono gli ID già esistenti (UUID dell'app, «m-…» delle voci
--    manuali, impronte delle righe importate dal foglio), così la migrazione non deve
--    rimappare i collegamenti. Le righe nuove ricevono un UUID.
--  - Importi della finanza in centesimi (bigint), sempre positivi: il segno dipende dal
--    tipo di operazione. Buste paga in euro/ore (numeric), come nel dataset storico.
--  - Giorni senza fuso orario (date); istanti con fuso (timestamptz).
--  - Ogni tabella ha user_id e Row Level Security: ogni utente vede solo le sue righe.
--  - updated_at è aggiornato dal database a ogni modifica (serve alla sincronizzazione).
-- =============================================================================

-- ---- Utilità ----------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---- Agenda: impegni (task ed eventi) e completamenti -----------------------

create table public.commitments (
  id              text primary key default gen_random_uuid()::text,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind            text not null default 'task' check (kind in ('task', 'event')),
  title           text not null check (length(title) between 1 and 300),
  category        text not null default '',
  notes           text,
  -- Prima scadenza (per gli eventi: primo giorno) e, solo eventi, ultimo giorno.
  start_on        date not null,
  end_on          date,
  repeat_unit     text not null default 'none' check (repeat_unit in ('none', 'day', 'week', 'halfmonth', 'month', 'year')),
  repeat_every    integer not null default 1 check (repeat_every >= 1),
  -- Solo ripetizione settimanale: lunedì = 1 … domenica = 7.
  repeat_weekdays smallint[] not null default '{}' check (repeat_weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  mode            text not null default 'fixed' check (mode in ('fixed', 'afterDone')),
  remind_days     integer not null default 0 check (remind_days >= 0),
  until_on        date,
  paused          boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint commitments_end_after_start check (end_on is null or end_on >= start_on)
);

-- Eliminando un impegno si eliminano anche i suoi completamenti (come fa oggi l'app).
create table public.commitment_completions (
  commitment_id text not null references public.commitments (id) on delete cascade,
  due_on        date not null,
  done_on       date not null,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  updated_at    timestamptz not null default now(),
  primary key (commitment_id, due_on)
);

-- ---- Obiettivi e tappe ------------------------------------------------------

create table public.goals (
  id              text primary key default gen_random_uuid()::text,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title           text not null check (length(title) between 1 and 300),
  area            text not null default 'altro',
  why             text,
  description     text,
  link            text,
  target_on       date,
  -- Avanzamento manuale (0–100), usato quando non ci sono tappe.
  manual_progress smallint not null default 0 check (manual_progress between 0 and 100),
  status          text not null default 'active' check (status in ('active', 'paused', 'done')),
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  updated_at      timestamptz not null default now()
);

create table public.goal_milestones (
  id         text primary key default gen_random_uuid()::text,
  goal_id    text not null references public.goals (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position   integer not null default 0,
  title      text not null check (length(title) between 1 and 300),
  due_on     date,
  done       boolean not null default false,
  updated_at timestamptz not null default now()
);
create index goal_milestones_goal_idx on public.goal_milestones (goal_id, position);

-- ---- Abitudini e registro ---------------------------------------------------

create table public.habits (
  id         text primary key default gen_random_uuid()::text,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position   integer not null default 0,
  name       text not null check (length(name) between 1 and 200),
  emoji      text not null default '',
  -- Variabile CSS del colore (es. «--series-1»).
  color      text not null default '--series-1',
  frequency  text not null default 'week' check (frequency in ('week', 'month', 'halfmonth')),
  weekdays   smallint[] not null default '{}' check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  -- Volte da fare in ogni periodo (cadenze «month» e «halfmonth»).
  target     smallint check (target >= 1),
  created_on date not null default current_date,
  archived   boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.habit_log (
  habit_id   text not null references public.habits (id) on delete cascade,
  day        date not null,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (habit_id, day)
);

-- ---- Giornata: diario e benessere (una riga per giorno) --------------------
-- I valori semplici sono colonne (interrogabili per le statistiche); le liste di attività
-- (allenamenti, brain, solidarietà) restano in jsonb, nella stessa forma dell'app.

create table public.day_entries (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day           date not null,
  mood          smallint check (mood between 1 and 5),
  body          text not null default '',
  gratitude     text[] not null default '{}',
  tags          text[] not null default '{}',
  sleep_score   smallint check (sleep_score between 0 and 100),
  sleep_bedtime time,
  sleep_wake    time,
  water_glasses smallint check (water_glasses >= 0),
  food_flags    text[] not null default '{}',
  food_notes    text not null default '',
  care          text[] not null default '{}',
  workouts      jsonb not null default '[]' check (jsonb_typeof(workouts) = 'array'),
  brain         jsonb not null default '[]' check (jsonb_typeof(brain) = 'array'),
  solidarity    jsonb not null default '[]' check (jsonb_typeof(solidarity) = 'array'),
  updated_at    timestamptz not null default now(),
  primary key (user_id, day)
);

-- ---- Finanza: conti ---------------------------------------------------------

create table public.accounts (
  id              text primary key default gen_random_uuid()::text,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position        integer not null default 0,
  name            text not null check (length(name) between 1 and 120),
  -- Altri nomi con cui il conto compare nei dati importati.
  aliases         text[] not null default '{}',
  type            text not null default 'liquidity' check (type in ('liquidity', 'investment')),
  currency        text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  opening_balance bigint,
  opening_on      date,
  -- Valore di mercato attuale (solo conti di investimento, facoltativo).
  market_value    bigint,
  label           text,
  card_theme      text not null default 'forest',
  show_card       boolean not null default true,
  is_default      boolean not null default false,
  updated_at      timestamptz not null default now()
);
create unique index accounts_name_uq on public.accounts (user_id, lower(name));
-- Al massimo un conto predefinito per utente.
create unique index accounts_default_uq on public.accounts (user_id) where is_default;

-- ---- Finanza: categorie e sotto-categorie -----------------------------------

create table public.categories (
  id                   text primary key default gen_random_uuid()::text,
  user_id              uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position             integer not null default 0,
  kind                 text not null check (kind in ('expense', 'income')),
  name                 text not null check (length(name) between 1 and 120),
  aliases              text[] not null default '{}',
  color                text not null default '',
  icon                 text,
  default_expense_type text check (default_expense_type in ('necessary', 'additional', 'investment')),
  updated_at           timestamptz not null default now()
);
create unique index categories_name_uq on public.categories (user_id, kind, lower(name));

create table public.subcategories (
  id          text primary key default gen_random_uuid()::text,
  category_id text not null references public.categories (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position    integer not null default 0,
  name        text not null check (length(name) between 1 and 120),
  aliases     text[] not null default '{}',
  updated_at  timestamptz not null default now()
);
create unique index subcategories_name_uq on public.subcategories (category_id, lower(name));

-- ---- Finanza: operazioni (entrate, uscite, trasferimenti) -------------------

create table public.operations (
  id             text primary key default gen_random_uuid()::text,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind           text not null check (kind in ('income', 'expense', 'transfer')),
  op_date        date not null,
  account_id     text not null references public.accounts (id) on delete restrict,
  category_id    text references public.categories (id) on delete restrict,
  subcategory_id text references public.subcategories (id) on delete set null,
  description    text not null default '',
  amount         bigint not null check (amount > 0),
  currency       text not null check (currency ~ '^[A-Z]{3}$'),
  -- Solo uscite.
  expense_type   text check (expense_type in ('necessary', 'additional', 'investment')),
  -- Solo entrate.
  income_source  text,
  recurrence     text,
  -- Solo trasferimenti: conto, valuta e importo accreditato a destinazione.
  to_account_id  text references public.accounts (id) on delete restrict,
  to_currency    text check (to_currency ~ '^[A-Z]{3}$'),
  to_amount      bigint check (to_amount > 0),
  -- Colonne del foglio non mappate, conservate così come sono.
  extra          jsonb not null default '{}' check (jsonb_typeof(extra) = 'object'),
  -- 'app' = inserita dall'app; 'sheet' = importata dal vecchio Google Sheet.
  origin         text not null default 'app' check (origin in ('app', 'sheet')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint operations_expense_type check ((kind = 'expense') = (expense_type is not null)),
  constraint operations_transfer check (
    case
      when kind = 'transfer' then to_account_id is not null and to_currency is not null and to_amount is not null and to_account_id <> account_id
      else to_account_id is null and to_currency is null and to_amount is null
    end
  )
);
create index operations_user_date_idx on public.operations (user_id, op_date desc);
create index operations_account_idx on public.operations (account_id);
create index operations_to_account_idx on public.operations (to_account_id) where to_account_id is not null;
create index operations_category_idx on public.operations (category_id);
create index operations_subcategory_idx on public.operations (subcategory_id);

-- 1 unità di `currency` = `rate` unità della valuta base (impostazione finance.baseCurrency).
create table public.exchange_rates (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  currency   text not null check (currency ~ '^[A-Z]{3}$'),
  rate       numeric not null check (rate > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, currency)
);

-- ---- Finanza: investimenti --------------------------------------------------
-- Uno strumento per posizione: categoria + sotto-categoria (oggi la chiave «Categoria␟Sotto»).

create table public.investment_instruments (
  id               text primary key default gen_random_uuid()::text,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id      text not null references public.categories (id) on delete cascade,
  subcategory_id   text references public.subcategories (id) on delete cascade,
  type             text not null default 'etf' check (type in ('etf', 'stock', 'bond', 'crypto')),
  ticker           text not null default '',
  isin             text,
  name             text,
  units            numeric,
  -- Obbligazioni: nominale in valuta, prezzo e cedola in %, pagamenti all'anno, scadenza.
  nominal          numeric,
  buy_price        numeric,
  coupon           numeric,
  coupon_frequency smallint check (coupon_frequency in (1, 2, 4, 12)),
  maturity_on      date,
  -- Correzione manuale del valore (in valuta) a partire da una data.
  adjustment       numeric,
  adjustment_from  date,
  asset_class      text,
  updated_at       timestamptz not null default now()
);
create unique index investment_instruments_position_uq on public.investment_instruments (category_id, coalesce(subcategory_id, ''));

-- Piani di accumulo: generano le uscite di investimento alle scadenze.
create table public.investment_plans (
  id              text primary key default gen_random_uuid()::text,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id     text not null references public.categories (id) on delete cascade,
  subcategory_id  text references public.subcategories (id) on delete cascade,
  account_id      text not null references public.accounts (id) on delete restrict,
  amount          bigint not null check (amount > 0),
  frequency       text not null check (frequency in ('weekly', 'biweekly', 'monthly')),
  start_on        date not null,
  -- Ultimo giorno già coperto dalle voci generate.
  generated_until date not null,
  active          boolean not null default true,
  updated_at      timestamptz not null default now()
);

-- ---- Finanza: buste paga ----------------------------------------------------

create table public.payslips (
  id                 text primary key default gen_random_uuid()::text,
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year               smallint check (year between 1990 and 2100),
  month              smallint check (month between 1 and 12),
  type               text not null default 'Normale',
  base_pay           numeric,
  gross_pay          numeric,
  total_deductions   numeric,
  net_pay            numeric,
  hours_worked       numeric,
  inps_taxable       numeric,
  irpef_taxable      numeric,
  irpef_paid         numeric,
  vacation_remaining numeric,
  permits_remaining  numeric,
  -- Tutte le voci lette dal cedolino, con i nomi di colonna del dataset storico.
  details            jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  notes              text,
  -- Impronta SHA-256 del PDF, per riconoscere un cedolino già caricato.
  source_hash        text,
  -- File nel bucket «payslips»: <user_id>/<anno>/<nome>.pdf
  pdf_path           text,
  -- Link al PDF su Google Drive (cedolini salvati prima della migrazione).
  legacy_pdf_url     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index payslips_period_uq on public.payslips (user_id, year, month, type);
create unique index payslips_hash_uq on public.payslips (user_id, source_hash) where source_hash is not null;

-- ---- Impostazioni e piccoli stati dell'utente --------------------------------
-- Chiave → valore JSON, ad esempio: finance.baseCurrency, finance.preset, journal.categories,
-- game.seen, payroll.patron, finance.reconIgnored, finance.duplicatesIgnored.
-- Le preferenze del solo dispositivo (filtri, barra laterale…) restano nel browser.

create table public.user_settings (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null check (key ~ '^[a-z][a-zA-Z0-9.]{1,60}$'),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ---- Sicurezza, indici e updated_at su tutte le tabelle ----------------------
-- Row Level Security: solo utenti autenticati, ciascuno sulle proprie righe.
-- Il ruolo anonimo (chiave pubblica senza login) non ha alcun permesso.

do $$
declare
  t text;
begin
  foreach t in array array[
    'commitments', 'commitment_completions', 'goals', 'goal_milestones', 'habits', 'habit_log',
    'day_entries', 'accounts', 'categories', 'subcategories', 'operations', 'exchange_rates',
    'investment_instruments', 'investment_plans', 'payslips', 'user_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "solo le proprie righe" on public.%I for all to authenticated '
      'using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t
    );
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create index if not exists %I on public.%I (user_id)', t || '_user_idx', t);
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'updated_at'
    ) then
      execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    end if;
  end loop;
end
$$;

-- ---- File: PDF delle buste paga ----------------------------------------------
-- Bucket privato (max 3 MB, solo PDF); ogni file sta nella cartella con l'ID dell'utente.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payslips', 'payslips', false, 3145728, array['application/pdf'])
on conflict (id) do nothing;

create policy "buste paga: lettura" on storage.objects for select to authenticated
  using (bucket_id = 'payslips' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "buste paga: caricamento" on storage.objects for insert to authenticated
  with check (bucket_id = 'payslips' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "buste paga: eliminazione" on storage.objects for delete to authenticated
  using (bucket_id = 'payslips' and (storage.foldername(name))[1] = (select auth.uid())::text);
