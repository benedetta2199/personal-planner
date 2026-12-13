-- =============================================================================
-- Peso nella pagina del giorno e obiettivi «automatici» sulle finanze.
-- =============================================================================

-- Peso registrato nel giorno, in kg (due decimali al massimo).
alter table public.day_entries
  add column weight_kg numeric(5, 2) check (weight_kg > 0 and weight_kg < 1000);

-- Regola di un obiettivo automatico (es. {"kind": "category-cap", "category": "Ristoranti", "amount": 30000}):
-- l'avanzamento si calcola dai movimenti delle Finanze invece che dalle tappe. Null per gli obiettivi normali.
alter table public.goals
  add column auto_rule jsonb check (auto_rule is null or jsonb_typeof(auto_rule) = 'object');
