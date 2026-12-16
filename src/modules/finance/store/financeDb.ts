/**
 * Registro delle finanze ↔ tabelle del database: accounts, categories, subcategories, exchange_rates,
 * operations, investment_instruments, investment_plans e le impostazioni in user_settings.
 *
 * Nell'app i movimenti citano conti e categorie per nome (con gli alias); nel database per ID.
 * Una categoria o sotto-categoria che non corrisponde a nessuna configurata non si perde: il nome
 * resta nel campo `extra` del movimento.
 */
import type { Row, Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { day, isObj, str } from '@/core/db/rowHelpers'
import { readJson, removeKey } from '@/core/utils/storage'
// Import dai singoli moduli e non dal barrel `../domain`: questo file si carica all'avvio e il barrel
// trascinerebbe nel bundle iniziale anche il parser dei cedolini e l'importatore dei fogli.
import {
  buildResolver,
  CARD_THEMES,
  defaultLedger,
  isLedgerState,
  type AccountConfig,
  type CardTheme,
  type CategoryConfig,
  type CategoryKind,
  type InvestmentConfig,
  type LedgerState,
} from '../domain/ledger.js'
import { mergeLedgers } from '../domain/migration.js'
import { splitSubKey, subKey } from '../domain/filters.js'
import type { InvestmentPlan, PlanFrequency } from '../domain/plans.js'
import type { AccountType, ExpenseType, Operation } from '../domain/types.js'

const SETTINGS_KEY = 'finance.settings'
/** Registro e cache delle versioni precedenti (salvataggio sul foglio Google). */
export const LEGACY_LEDGER_KEY = 'gp.finance.ledger.v1'
export const LEGACY_CACHE_KEY = 'gp.finance.cache.v1'

const EXTRA_CATEGORY = '_categoria'
const EXTRA_SUBCATEGORY = '_sottocategoria'
const TAB: Record<Operation['kind'], 'Entrate' | 'Uscite' | 'Transazioni'> = { income: 'Entrate', expense: 'Uscite', transfer: 'Transazioni' }
const EXPENSE_TYPES: ExpenseType[] = ['necessary', 'additional', 'investment']
const FREQUENCIES: PlanFrequency[] = ['weekly', 'biweekly', 'monthly']

/** Oggetto con le chiavi in ordine: il database le riordina, il confronto delle righe non deve accorgersene. */
const sorted = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]))
const currency = (v: unknown, fallback = 'EUR') => {
  const s = str(v).trim().toUpperCase()
  return /^[A-Z]{3}$/.test(s) ? s : fallback
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const byPosition = (rows: Row[] | undefined) => [...(rows ?? [])].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0) || str(a.id).localeCompare(str(b.id)))
const kindOf = (op: Operation): CategoryKind | null => (op.kind === 'income' ? 'income' : op.kind === 'expense' ? 'expense' : null)

export function normalizeLedger(raw: unknown): LedgerState | null {
  if (!isLedgerState(raw)) return null
  return { ...raw, investments: raw.investments ?? {}, plans: raw.plans ?? [] }
}

/** Righe da salvare: sempre tutte le colonne, stesso registro → stesse righe. */
export function ledgerToRows(s: LedgerState): Rows {
  const cfg = s.config
  const r = buildResolver(cfg)
  const accountId = new Map(cfg.accounts.map((a) => [a.name, a.id]))
  const catByKey = new Map<string, CategoryConfig>(cfg.categories.map((c) => [`${c.kind}|${c.name}`, c]))
  const findCategory = (kind: CategoryKind, name: string) => (name.trim() ? catByKey.get(`${kind}|${r.category(name, kind)}`) ?? null : null)
  const findSub = (cat: CategoryConfig | null, name: string) => (cat && name.trim() ? cat.subcategories.find((x) => x.name === r.subcategory(cat.name, name)) ?? null : null)
  const unique = <T extends Row>(rows: T[]) => [...new Map(rows.map((x) => [str(x.id), x])).values()]

  const operations = s.entries.map((op) => {
    const kind = kindOf(op)
    const cat = kind ? findCategory(kind, op.category) : null
    const sub = findSub(cat, op.subcategory)
    const extra: Record<string, unknown> = { ...op.extra }
    if (op.category.trim() && !cat) extra[EXTRA_CATEGORY] = op.category
    if (op.subcategory.trim() && !sub) extra[EXTRA_SUBCATEGORY] = op.subcategory
    return {
      id: op.id,
      kind: op.kind,
      op_date: op.date,
      account_id: accountId.get(r.account(op.account)) ?? null,
      category_id: cat?.id ?? null,
      subcategory_id: sub?.id ?? null,
      description: op.description ?? '',
      amount: op.amount,
      currency: currency(op.currency),
      expense_type: op.kind === 'expense' ? op.expenseType : null,
      income_source: op.kind === 'income' ? (op.incomeSource ?? null) : null,
      recurrence: op.kind === 'income' ? (op.recurrence ?? null) : null,
      to_account_id: op.kind === 'transfer' ? (accountId.get(r.account(op.toAccount)) ?? null) : null,
      to_currency: op.kind === 'transfer' ? currency(op.toCurrency, currency(op.currency)) : null,
      to_amount: op.kind === 'transfer' ? op.toAmount : null,
      extra: sorted(extra),
      origin: op.source?.sheet === 'Manuale' ? 'app' : 'sheet',
    }
  })

  // Strumenti e PAC sono legati a una posizione (categoria␟sotto-categoria): senza posizione non si salvano.
  const position = (key: string) => {
    const { category, subcategory } = splitSubKey(key)
    const cat = findCategory('expense', category)
    const sub = findSub(cat, subcategory)
    return cat && (!subcategory || sub) ? { cat, sub } : null
  }
  const instruments = Object.entries(s.investments ?? {}).flatMap(([key, inv]) => {
    const pos = position(key)
    if (!pos) return []
    return [{
      id: `${pos.cat.id}:${pos.sub?.id ?? ''}`,
      category_id: pos.cat.id,
      subcategory_id: pos.sub?.id ?? null,
      type: inv.type ?? 'etf',
      ticker: inv.ticker ?? '',
      isin: inv.isin || null,
      name: inv.name || null,
      units: num(inv.units),
      nominal: num(inv.nominal),
      buy_price: num(inv.buyPrice),
      coupon: num(inv.coupon),
      coupon_frequency: [1, 2, 4, 12].includes(inv.couponFrequency ?? 0) ? inv.couponFrequency! : null,
      maturity_on: day(inv.maturity),
      adjustment: num(inv.adjustment),
      adjustment_from: day(inv.adjustmentFrom),
      asset_class: inv.assetClass ?? null,
    }]
  })
  const plans = (s.plans ?? []).flatMap((p) => {
    const pos = position(p.key)
    const account = accountId.get(r.account(p.account))
    if (!pos || !account) return []
    return [{
      id: p.id,
      category_id: pos.cat.id,
      subcategory_id: pos.sub?.id ?? null,
      account_id: account,
      amount: p.amount,
      frequency: FREQUENCIES.includes(p.frequency) ? p.frequency : 'monthly',
      start_on: p.startDate,
      generated_until: p.generatedUntil,
      active: !!p.active,
    }]
  })

  return {
    accounts: cfg.accounts.map((a, i) => ({
      id: a.id,
      position: i,
      name: a.name,
      aliases: a.aliases,
      type: a.type,
      currency: currency(a.currency),
      opening_balance: a.openingBalance ?? null,
      opening_on: day(a.openingDate),
      market_value: a.marketValue ?? null,
      label: a.label || null,
      card_theme: a.cardTheme,
      show_card: !!a.showCard,
      is_default: cfg.defaultAccountId === a.id,
    })),
    categories: cfg.categories.map((c, i) => ({
      id: c.id,
      position: i,
      kind: c.kind,
      name: c.name,
      aliases: c.aliases,
      color: c.color ?? '',
      icon: c.icon || null,
      default_expense_type: c.kind === 'expense' && c.defaultExpenseType ? c.defaultExpenseType : null,
    })),
    subcategories: cfg.categories.flatMap((c) => c.subcategories.map((sc, j) => ({ id: sc.id, category_id: c.id, position: j, name: sc.name, aliases: sc.aliases }))),
    exchange_rates: Object.entries(s.rates ?? {})
      .filter(([cur, rate]) => /^[A-Z]{3}$/.test(cur) && typeof rate === 'number' && rate > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cur, rate]) => ({ currency: cur, rate })),
    operations: unique(operations),
    investment_instruments: unique(instruments),
    investment_plans: unique(plans),
    user_settings: [{ key: SETTINGS_KEY, value: { baseCurrency: currency(s.baseCurrency), preset: s.preset ?? null, seeded: !!s.seeded } }],
  }
}

export function ledgerFromRows(rows: Rows): LedgerState {
  const accounts: AccountConfig[] = byPosition(rows.accounts).map((r) => ({
    id: str(r.id),
    name: str(r.name),
    aliases: Array.isArray(r.aliases) ? r.aliases.map(str) : [],
    type: (r.type as AccountType) ?? 'liquidity',
    currency: currency(r.currency),
    openingBalance: num(r.opening_balance),
    openingDate: day(r.opening_on),
    cardTheme: (CARD_THEMES as readonly string[]).includes(str(r.card_theme)) ? (r.card_theme as CardTheme) : 'forest',
    showCard: !!r.show_card,
    ...(r.label ? { label: str(r.label) } : {}),
    ...(num(r.market_value) !== null ? { marketValue: num(r.market_value)! } : {}),
  }))
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const defaultAccountId = (rows.accounts ?? []).find((r) => r.is_default)?.id

  const subsByCategory = new Map<string, Row[]>()
  for (const r of byPosition(rows.subcategories)) subsByCategory.set(str(r.category_id), [...(subsByCategory.get(str(r.category_id)) ?? []), r])
  const categories: CategoryConfig[] = byPosition(rows.categories).map((r) => ({
    id: str(r.id),
    name: str(r.name),
    kind: (r.kind as CategoryKind) ?? 'expense',
    color: str(r.color),
    aliases: Array.isArray(r.aliases) ? r.aliases.map(str) : [],
    subcategories: (subsByCategory.get(str(r.id)) ?? []).map((s) => ({ id: str(s.id), name: str(s.name), aliases: Array.isArray(s.aliases) ? s.aliases.map(str) : [] })),
    ...(EXPENSE_TYPES.includes(r.default_expense_type as ExpenseType) ? { defaultExpenseType: r.default_expense_type as ExpenseType } : {}),
    ...(r.icon ? { icon: str(r.icon) } : {}),
  }))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))
  const subName = new Map(categories.flatMap((c) => c.subcategories.map((s) => [s.id, s.name] as const)))

  const entries: Operation[] = [...(rows.operations ?? [])]
    .sort((a, b) => str(a.op_date).localeCompare(str(b.op_date)) || str(a.id).localeCompare(str(b.id)))
    .map((r) => {
      const kind = r.kind as Operation['kind']
      const extra = isObj(r.extra) ? { ...(r.extra as Record<string, string>) } : {}
      const category = (r.category_id ? categoryName.get(str(r.category_id)) : undefined) ?? extra[EXTRA_CATEGORY] ?? ''
      const subcategory = (r.subcategory_id ? subName.get(str(r.subcategory_id)) : undefined) ?? extra[EXTRA_SUBCATEGORY] ?? ''
      delete extra[EXTRA_CATEGORY]
      delete extra[EXTRA_SUBCATEGORY]
      const base = {
        id: str(r.id),
        date: str(r.op_date),
        account: accountName.get(str(r.account_id)) ?? '',
        category,
        subcategory,
        description: str(r.description),
        amount: Number(r.amount),
        currency: currency(r.currency),
        extra: sorted(extra) as Record<string, string>,
        source: { sheet: r.origin === 'app' ? ('Manuale' as const) : TAB[kind], row: 0 },
      }
      if (kind === 'expense') return { ...base, kind, expenseType: (r.expense_type as ExpenseType) ?? 'additional' }
      if (kind === 'income') return { ...base, kind, ...(r.income_source ? { incomeSource: str(r.income_source) } : {}), ...(r.recurrence ? { recurrence: str(r.recurrence) } : {}) }
      return { ...base, kind: 'transfer' as const, toAccount: accountName.get(str(r.to_account_id)) ?? '', toCurrency: currency(r.to_currency, base.currency), toAmount: Number(r.to_amount) }
    })

  const positionKey = (r: Row) => subKey(categoryName.get(str(r.category_id)) ?? '', r.subcategory_id ? (subName.get(str(r.subcategory_id)) ?? '') : '')
  const investments: Record<string, InvestmentConfig> = {}
  for (const r of rows.investment_instruments ?? []) {
    investments[positionKey(r)] = {
      type: (r.type as InvestmentConfig['type']) ?? 'etf',
      ticker: str(r.ticker),
      units: num(r.units),
      ...(r.isin ? { isin: str(r.isin) } : {}),
      ...(r.name ? { name: str(r.name) } : {}),
      nominal: num(r.nominal),
      buyPrice: num(r.buy_price),
      coupon: num(r.coupon),
      couponFrequency: num(r.coupon_frequency),
      maturity: day(r.maturity_on),
      adjustment: num(r.adjustment),
      adjustmentFrom: day(r.adjustment_from),
      assetClass: (r.asset_class as InvestmentConfig['assetClass']) ?? null,
      ...(r.updated_at ? { updatedAt: str(r.updated_at) } : {}),
    }
  }
  const plans: InvestmentPlan[] = [...(rows.investment_plans ?? [])]
    .sort((a, b) => str(a.id).localeCompare(str(b.id)))
    .map((r) => ({
      id: str(r.id),
      key: positionKey(r),
      amount: Number(r.amount),
      frequency: (r.frequency as PlanFrequency) ?? 'monthly',
      account: accountName.get(str(r.account_id)) ?? '',
      startDate: str(r.start_on),
      generatedUntil: str(r.generated_until),
      active: !!r.active,
    }))

  const settings = (rows.user_settings ?? []).find((r) => r.key === SETTINGS_KEY)?.value as { baseCurrency?: string; preset?: number | null; seeded?: boolean } | undefined
  return {
    version: 1,
    config: { accounts, categories, ...(defaultAccountId ? { defaultAccountId: str(defaultAccountId) } : {}) },
    entries,
    investments,
    plans,
    seeded: !!settings?.seeded,
    ...(typeof settings?.preset === 'number' ? { preset: settings.preset } : {}),
    baseCurrency: currency(settings?.baseCurrency),
    rates: Object.fromEntries((rows.exchange_rates ?? []).map((r) => [str(r.currency), Number(r.rate)])),
  }
}

export const financeSync: SyncedModuleDef<LedgerState> = {
  id: 'finance',
  tables: [
    { name: 'accounts', key: ['id'] },
    { name: 'categories', key: ['id'] },
    { name: 'subcategories', key: ['id'] },
    { name: 'exchange_rates', key: ['currency'], conflict: 'user_id,currency' },
    { name: 'operations', key: ['id'] },
    { name: 'investment_instruments', key: ['id'] },
    { name: 'investment_plans', key: ['id'] },
    { name: 'user_settings', key: ['key'], conflict: 'user_id,key', filter: { key: SETTINGS_KEY } },
  ],
  empty: defaultLedger,
  toRows: ledgerToRows,
  fromRows: ledgerFromRows,
  normalize: normalizeLedger,
  merge: mergeLedgers,
  legacy: {
    load() {
      const raw = normalizeLedger(readJson<unknown>(LEGACY_LEDGER_KEY))
      if (!raw) return null
      const pending = Object.keys(raw.outbox ?? {}).length > 0 || (!!raw.updatedAt && raw.updatedAt !== raw.configSyncedAt)
      return { state: raw, dirty: pending }
    },
    clear() {
      removeKey(LEGACY_LEDGER_KEY)
      removeKey(LEGACY_CACHE_KEY)
    },
  },
}
