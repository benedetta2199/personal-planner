-- =============================================================================
-- Passi giornalieri nella pagina del giorno (sezione Allenamento).
-- =============================================================================

alter table public.day_entries
  add column steps integer check (steps > 0 and steps < 200000);
