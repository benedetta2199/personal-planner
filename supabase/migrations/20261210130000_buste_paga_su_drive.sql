-- =============================================================================
-- Buste paga: il database è la fonte dei dati e ogni cedolino viene poi copiato su
-- Google Drive (PDF nella cartella busta_paga, riga nel foglio busta_paga_<anno>).
-- Ordine del salvataggio: database → Drive. Il PDF vive solo su Drive: su Supabase
-- niente archivio file, il database conserva il link.
-- =============================================================================

alter table public.payslips rename column legacy_pdf_url to pdf_url;
alter table public.payslips drop column pdf_path;
alter table public.payslips add column drive_file_id text;
alter table public.payslips add column drive_synced_at timestamptz;

comment on column public.payslips.pdf_url is 'Link al PDF del cedolino su Google Drive.';
comment on column public.payslips.drive_file_id is 'ID del PDF su Google Drive.';
comment on column public.payslips.drive_synced_at is
  'Quando PDF e riga del foglio busta_paga_<anno> sono stati scritti su Drive; null = copia su Drive da fare o da rifare.';

-- Se cambiano i valori di un cedolino già copiato, la copia su Drive torna «da rifare»
-- (a meno che la stessa modifica non registri la nuova copia).
create or replace function public.payslips_mark_drive_stale()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.drive_synced_at is not distinct from old.drive_synced_at
     and (to_jsonb(new) - array['updated_at', 'drive_synced_at', 'pdf_url', 'drive_file_id'])
         is distinct from (to_jsonb(old) - array['updated_at', 'drive_synced_at', 'pdf_url', 'drive_file_id'])
  then
    new.drive_synced_at := null;
  end if;
  return new;
end;
$$;

create trigger payslips_mark_drive_stale
  before update on public.payslips
  for each row execute function public.payslips_mark_drive_stale();

-- Regole dell'archivio file non più necessarie. Il bucket «payslips», vuoto, si può
-- eliminare dal pannello (Storage → payslips → Delete bucket) o lasciare: non costa nulla.
drop policy if exists "buste paga: lettura" on storage.objects;
drop policy if exists "buste paga: caricamento" on storage.objects;
drop policy if exists "buste paga: eliminazione" on storage.objects;
