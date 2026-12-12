/**
 * Importazione una tantum delle finanze salvate dalle versioni precedenti in un unico registro,
 * da salvare nel database. Le sorgenti:
 *  - il foglio Google del bilancio (Entrate, Uscite, Transazioni, Conti, Valute), già importato;
 *  - la configurazione salvata dall'app nella scheda nascosta «_planner» (conti, categorie, PAC…);
 *  - gli strumenti del foglio degli investimenti;
 *  - il registro locale del browser (voci non ancora arrivate al foglio).
 * Dopo l'importazione ogni movimento è una voce del registro, con i nomi già canonici.
 */
import type { Account, FinanceDataset, Operation } from './types.js'
import { subKey } from './filters.js'
import {
  appEntryId,
  applyLedger,
  applyPreset,
  buildResolver,
  CARD_THEMES,
  dedupeCategoryColors,
  defaultLedger,
  norm,
  seedCategories,
  uid,
  type AccountConfig,
  type CategoryConfig,
  type CloudConfig,
  type InvestmentConfig,
  type LedgerConfig,
  type LedgerState,
  type NameResolver,
} from './ledger.js'

export interface LegacyInstrument {
  category: string
  subcategory: string
  instrument: InvestmentConfig
}

export interface LegacySources {
  /** Dataset importato dal foglio del bilancio, o null se il foglio non è collegato. */
  sheet: FinanceDataset | null
  /** Configurazione salvata nella scheda «_planner», con la sua data. */
  remote: { config: CloudConfig; updatedAt: string | null } | null
  /** Registro locale del browser. */
  local: LedgerState | null
  instruments: LegacyInstrument[]
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

/**
 * Un solo conto per nome e una sola categoria per nome e tipo (il database lo richiede):
 * alias e sotto-categorie dei doppioni confluiscono nel primo. Anche gli ID devono essere unici.
 */
export function dedupeConfig(config: LedgerConfig): LedgerConfig {
  const ids = { account: new Set<string>(), category: new Set<string>(), sub: new Set<string>() }
  const freshId = (set: Set<string>, id: string) => {
    const out = id && !set.has(id) ? id : uid()
    set.add(out)
    return out
  }

  const accounts: AccountConfig[] = []
  for (const a of config.accounts) {
    const same = accounts.find((x) => norm(x.name) === norm(a.name))
    if (same) same.aliases = union(same.aliases, [a.name, ...a.aliases]).filter((n) => norm(n) !== norm(same.name))
    else accounts.push({ ...a, id: freshId(ids.account, a.id), aliases: [...a.aliases] })
  }

  const categories: CategoryConfig[] = []
  for (const c of config.categories) {
    let target = categories.find((x) => x.kind === c.kind && norm(x.name) === norm(c.name))
    if (target) target.aliases = union(target.aliases, c.aliases)
    else {
      target = { ...c, id: freshId(ids.category, c.id), aliases: [...c.aliases], subcategories: [] }
      categories.push(target)
    }
    for (const s of c.subcategories) {
      const dup = target.subcategories.find((x) => norm(x.name) === norm(s.name))
      if (dup) dup.aliases = union(dup.aliases, s.aliases)
      else target.subcategories.push({ ...s, id: freshId(ids.sub, s.id), aliases: [...s.aliases] })
    }
  }

  const defaultAccountId = accounts.some((a) => a.id === config.defaultAccountId) ? config.defaultAccountId : undefined
  return { accounts, categories, ...(defaultAccountId ? { defaultAccountId } : {}) }
}

/** Conti del foglio «Conti» ricondotti al nome canonico (più alias → un solo conto), come in `applyLedger`. */
function sheetAccounts(sheet: FinanceDataset | null, r: NameResolver): Map<string, Account> {
  const out = new Map<string, Account>()
  for (const a of sheet?.accounts ?? []) {
    const name = r.account(a.name)
    const prev = out.get(name)
    if (!prev) out.set(name, { ...a, name })
    else {
      prev.openingBalance += a.openingBalance
      if (a.marketValue !== undefined) prev.marketValue = (prev.marketValue ?? 0) + a.marketValue
    }
  }
  return out
}

/** ID unici: le voci dell'app perdono il prefisso della scheda («Uscite:m-…» → «m-…»). */
function entryIds(ops: Operation[]): Operation[] {
  const seen = new Set<string>()
  return ops.map((op) => {
    const base = appEntryId(op.id) ?? op.id
    let id = base
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`
    seen.add(id)
    return { ...op, id }
  })
}

export function buildMigratedLedger({ sheet, remote, local, instruments }: LegacySources): LedgerState {
  const state: LedgerState = clone(local ?? defaultLedger())
  state.investments ??= {}

  // Configurazione: quella salvata sul foglio, salvo modifiche locali più recenti mai inviate.
  if (remote?.config) {
    const localChanged = !!local?.updatedAt && local.updatedAt !== local.configSyncedAt
    const localNewer = localChanged && (!remote.updatedAt || local!.updatedAt! > remote.updatedAt)
    if (!localNewer) {
      state.config = clone(remote.config.config)
      state.investments = clone(remote.config.investments ?? {})
      state.plans = clone(remote.config.plans ?? [])
      state.preset = remote.config.preset
      state.seeded = remote.config.seeded || state.seeded
    }
    state.removedPlans = union(remote.config.removedPlans ?? [], local?.removedPlans ?? [])
  }
  const removed = new Set(state.removedPlans ?? [])
  state.plans = (state.plans ?? []).filter((p) => !removed.has(p.id))
  applyPreset(state)
  dedupeCategoryColors(state.config.categories)
  state.config = dedupeConfig(state.config)

  // Movimenti: tutti quelli del foglio più le voci locali (la copia locale prevale; eliminate escluse).
  const ds = applyLedger(sheet, state)
  const r = buildResolver(state.config)

  // Strumenti del foglio degli investimenti: prevalgono, come faceva l'app a ogni apertura.
  for (const it of instruments) {
    const cat = r.category(it.category, 'expense')
    state.investments[subKey(cat, r.subcategory(cat, it.subcategory))] = clone(it.instrument)
  }

  // Ogni conto usato diventa un conto configurato, con i dati del foglio Conti.
  const fromSheet = sheetAccounts(sheet, r)
  for (const a of ds.accounts) {
    const s = fromSheet.get(a.name)
    const cfg = state.config.accounts.find((x) => x.name === a.name)
    if (cfg) {
      if (!s) continue
      cfg.currency = s.currency
      if (s.label) cfg.label = s.label
      if (s.marketValue !== undefined) cfg.marketValue = s.marketValue
      if (cfg.openingBalance === null) cfg.openingBalance = s.openingBalance
      continue
    }
    state.config.accounts.push({
      id: uid(),
      name: a.name,
      aliases: [],
      type: a.type,
      currency: a.currency,
      openingBalance: s ? s.openingBalance : null,
      cardTheme: CARD_THEMES[state.config.accounts.length % CARD_THEMES.length],
      showCard: !!s,
      ...(s?.label ? { label: s.label } : {}),
      ...(s?.marketValue !== undefined ? { marketValue: s.marketValue } : {}),
    })
  }

  // Categorie e sotto-categorie usate dai movimenti.
  state.config.categories = seedCategories(state.config, ds).categories
  state.seeded = true

  state.entries = entryIds(ds.operations)
  state.baseCurrency = ds.baseCurrency
  state.rates = { ...ds.rates }
  delete state.outbox
  delete state.updatedAt
  delete state.configSyncedAt
  delete state.removedPlans
  return state
}

/**
 * Aggiunge a `base` ciò che manca da `extra` (un registro locale con modifiche mai inviate):
 * conti, categorie e sotto-categorie per nome, voci e PAC per ID, strumenti per posizione.
 * Non sovrascrive né elimina niente.
 */
export function mergeLedgers(base: LedgerState, extra: LedgerState): LedgerState {
  const out = clone(base)
  for (const a of extra.config.accounts) {
    if (!out.config.accounts.some((x) => norm(x.name) === norm(a.name) || x.aliases.some((n) => norm(n) === norm(a.name)))) out.config.accounts.push(clone(a))
  }
  for (const c of extra.config.categories) {
    const same = out.config.categories.find((x) => x.kind === c.kind && norm(x.name) === norm(c.name))
    if (!same) {
      out.config.categories.push(clone(c))
      continue
    }
    for (const s of c.subcategories) if (!same.subcategories.some((x) => norm(x.name) === norm(s.name))) same.subcategories.push(clone(s))
  }
  out.config = dedupeConfig(out.config)
  const ids = new Set(out.entries.map((e) => e.id))
  out.entries.push(...extra.entries.filter((e) => !ids.has(e.id)).map(clone))
  const plans = new Set((out.plans ?? []).map((p) => p.id))
  out.plans = [...(out.plans ?? []), ...(extra.plans ?? []).filter((p) => !plans.has(p.id) && !(extra.removedPlans ?? []).includes(p.id)).map(clone)]
  out.investments = { ...clone(extra.investments ?? {}), ...(out.investments ?? {}) }
  return out
}
