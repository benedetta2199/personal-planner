-- =============================================================================
-- Notifiche push: dispositivi iscritti, registro degli invii e invio programmato.
--
-- Le preferenze (orari, acqua, task, scadenze) stanno in user_settings con la chiave «notify.prefs».
-- Ogni 10 minuti pg_cron chiama /api/notifications/dispatch dell'app, che decide cosa inviare
-- (vedi server/notifications.ts). Indirizzo e segreto NON sono in questo file: si mettono nel Vault,
-- una volta sola, dal SQL Editor (il segreto è lo stesso CRON_SECRET delle variabili su Vercel):
--
--   select vault.create_secret('https://<tuo-sito>.vercel.app/api/notifications/dispatch', 'notify_dispatch_url');
--   select vault.create_secret('<CRON_SECRET>', 'notify_dispatch_secret');
--
-- Finché mancano, il job gira a vuoto senza chiamare niente.
-- =============================================================================

-- ---- Dispositivi iscritti (una riga per browser/telefono) ----------------------------------
create table public.push_subscriptions (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Indirizzo del servizio push del browser (Google, Apple, Mozilla…): sempre https.
  endpoint   text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  -- Chiavi pubbliche del dispositivo per cifrare i messaggi (base64url).
  p256dh     text not null check (length(p256dh) between 1 and 200),
  auth       text not null check (length(auth) between 1 and 100),
  -- Descrizione per riconoscerlo (es. «iPhone · Safari»).
  device     text not null default '' check (length(device) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);

-- ---- Promemoria già inviati (per non ripeterli; il server cancella quelli vecchi di un mese) --
create table public.notification_log (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Es. «water:2026-12-22:11:00», «tasks:2026-12-22».
  key     text not null check (length(key) between 1 and 200),
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
create index notification_log_sent_idx on public.notification_log (user_id, sent_at);

do $$
declare
  t text;
begin
  foreach t in array array['push_subscriptions', 'notification_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "solo le proprie righe" on public.%I for all to authenticated '
      'using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t
    );
    execute format('revoke all on public.%I from anon', t);
  end loop;
end
$$;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, delete on public.notification_log to authenticated;
create trigger set_updated_at before update on public.push_subscriptions for each row execute function public.set_updated_at();

-- ---- Invio programmato --------------------------------------------------------------------
-- pg_cron e pg_net sono inclusi anche nel piano gratuito. Se queste due righe danno errore,
-- attivale da Database → Extensions e rilancia il resto del file.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Stesso nome = aggiorna il job esistente invece di crearne un secondo.
select cron.schedule(
  'growth-planner-notifiche',
  '*/10 * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'notify_dispatch_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'notify_dispatch_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    )
    where exists (select 1 from vault.decrypted_secrets where name = 'notify_dispatch_url')
      and exists (select 1 from vault.decrypted_secrets where name = 'notify_dispatch_secret');
  $job$
);
