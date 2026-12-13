import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import {
  applyFilters,
  applyLedger,
  computeAccountBalances,
  computeBalanceSeries,
  computeFlowSummary,
  computeMonthlyFlows,
  computeNetWorth,
  defaultFilters,
  importFinanceSheets,
  monthOf,
  monthRange,
  resolvePeriod,
  splitSubKey,
  subKey,
  type FinanceDataset,
  type FinanceFilters,
  type Operation,
} from '../domain'
import { buildDemoSheets } from '../data/demo'
import { readJson, writeJson } from '@/core/utils/storage'
import { todayIso } from '@/core/utils/format'
import { db } from '@/core/db/supabase'
import { pulledModules, refresh, syncStatus } from '@/core/db/tableSync'
import { useLedgerStore, type EntryDraft } from './ledgerStore'
import { useArchiveStore } from './archiveStore'
import { useAuthStore } from '@/app/auth/authStore'

/** `db`: il registro salvato nel database; `demo`: dati dimostrativi, solo in questo browser. */
export type DataSource = 'db' | 'demo'

const FILTERS_KEY = 'gp.finance.filters.v1'

/**
 * Finanze: dataset su cui lavorano tutte le pagine e i calcoli derivati.
 * I dati sono nel registro (ledgerStore), salvato nel database; qui si aggiungono filtri,
 * piani di accumulo da generare e dati dimostrativi.
 */
export const useFinanceStore = defineStore('finance', () => {
  const ledger = useLedgerStore()
  /** Dati dimostrativi, mostrati al posto del registro finché non si tolgono. */
  const demoDataset = shallowRef<FinanceDataset | null>(null)
  const source = computed<DataSource>(() => (demoDataset.value ? 'demo' : 'db'))

  /** Anni chiusi mostrati nelle pagine (sola lettura): i loro movimenti si aggiungono a quelli del registro. */
  const archive = useArchiveStore()
  const showArchived = ref(false)
  const archivedDataset = computed<FinanceDataset | null>(() =>
    showArchived.value && archive.archivedOps?.length
      ? { baseCurrency: ledger.state.baseCurrency ?? 'EUR', rates: ledger.state.rates ?? {}, accounts: [], operations: archive.archivedOps }
      : null,
  )
  async function setShowArchived(on: boolean) {
    if (on) await archive.loadArchived()
    showArchived.value = on
  }

  /** Dati effettivi: registro (più demo o anni chiusi, se mostrati), con nomi canonici e conti completi. */
  const dataset = computed<FinanceDataset>(() => applyLedger(demoDataset.value ?? archivedDataset.value, ledger.state))

  /** Prima lettura del database non ancora arrivata (si mostra la copia locale). */
  const loading = computed(() => !!db && !pulledModules.value.includes('finance'))
  const syncing = computed(() => loading.value || syncStatus.value.state === 'saving')
  const lastSyncAt = computed(() => syncStatus.value.at ?? null)
  /** C'è qualcosa da mostrare: movimenti, oppure il registro è stato letto (anche se vuoto). */
  const hasData = computed(() => !!demoDataset.value || ledger.state.entries.length > 0 || !loading.value)

  /** Token del login, condiviso con tutta l'app (serve a quotazioni e buste paga). */
  const auth = useAuthStore()
  const accessToken = computed(() => auth.token)

  const filters = ref<FinanceFilters>({ ...defaultFilters(), ...(readJson<Partial<FinanceFilters>>(FILTERS_KEY) ?? {}) })
  watch(filters, (f) => writeJson(FILTERS_KEY, f), { deep: true })

  /** Rimuove dai filtri valori che non esistono più nel dataset. */
  function pruneFilters() {
    const ds = dataset.value
    const f = filters.value
    const accounts = new Set(ds.accounts.map((a) => a.name))
    const cats = new Set(ds.operations.map((o) => o.category))
    const subs = new Set(ds.operations.map((o) => subKey(o.category, o.subcategory)))
    const curs = new Set(ds.operations.map((o) => o.currency))
    f.accounts = f.accounts.filter((a) => accounts.has(a))
    f.categories = f.categories.filter((c) => cats.has(c))
    f.subcategories = f.subcategories.filter((s) => subs.has(s))
    f.currencies = f.currencies.filter((c) => curs.has(c))
  }

  /**
   * Crea le voci dei piani di accumulo scadute fino a oggi. Ogni addebito ha un ID stabile
   * (piano + data): se esiste già non viene ricreato.
   */
  function runPlans(): number {
    if (source.value === 'demo') return 0
    const ds = dataset.value
    const nameOf = (key: string) => {
      const { category, subcategory } = splitSubKey(key)
      return (subcategory || category).replace(/^\p{Extended_Pictographic}️?\s*/u, '')
    }
    const currencyOf = (account: string) => ds.accounts.find((a) => a.name === account)?.currency ?? 'EUR'
    return ledger.runPlans(todayIso(), new Set(), nameOf, currencyOf)
  }

  // Appena arrivano i dati del database: filtri ripuliti e addebiti dei PAC generati.
  watch(
    () => loading.value,
    (isLoading) => {
      if (isLoading) return
      pruneFilters()
      runPlans()
    },
    { immediate: true },
  )

  /** Rilegge il database e invia le modifiche in coda (pulsante «Aggiorna»). */
  async function sync(): Promise<boolean> {
    await refresh()
    runPlans()
    return syncStatus.value.state !== 'error'
  }

  // ---- Modifica dei movimenti ---------------------------------------------------
  /** Tutti i movimenti del registro sono modificabili; quelli dimostrativi no. */
  const canEdit = (op: Operation) => ledger.isManual(op.id)
  async function editOperation(op: Operation, d: EntryDraft): Promise<void> {
    ledger.updateEntry(op.id, d)
  }
  /** Elimina il movimento; il risultato lo rimette com'era («Annulla»). */
  async function deleteOperation(op: Operation): Promise<() => void> {
    return ledger.removeEntry(op.id)
  }

  function loadDemo() {
    demoDataset.value = importFinanceSheets(buildDemoSheets(), { baseCurrency: 'EUR' }).dataset
  }
  function clearDemo() {
    demoDataset.value = null
  }

  function resetFilters() {
    filters.value = defaultFilters()
  }

  /** Compatibilità con le pagine: la sincronizzazione parte da sola dopo il login. */
  function init() {}

  // ---- Derivati (tutti i calcoli passano dal dominio) ----------------------
  const today = ref(todayIso())
  const range = computed(() => resolvePeriod(filters.value, today.value))
  const operations = computed(() => dataset.value.operations)
  const filteredOperations = computed(() => applyFilters(operations.value, filters.value, today.value))
  const flowSummary = computed(() => computeFlowSummary(dataset.value, filteredOperations.value))

  /** I saldi seguono solo la data finale del periodo e il filtro conti. */
  const balanceAsOf = computed(() => (range.value.to && range.value.to < today.value ? range.value.to : undefined))
  const balances = computed(() => computeAccountBalances(dataset.value, { asOf: balanceAsOf.value, useMarketValue: !balanceAsOf.value }))
  const netWorth = computed(() => computeNetWorth(dataset.value, balances.value, { asOf: balanceAsOf.value, accounts: filters.value.accounts }))

  const months = computed(() => {
    const ops = operations.value
    if (!ops.length) return []
    const from = monthOf(range.value.from ?? ops[0].date)
    const lastOp = ops[ops.length - 1].date
    const to = monthOf(range.value.to ?? (lastOp > today.value ? lastOp : today.value))
    return monthRange(from, to)
  })
  const monthlyFlows = computed(() => computeMonthlyFlows(dataset.value, filteredOperations.value, months.value))
  const balanceSeries = computed(() => computeBalanceSeries(dataset.value, months.value, filters.value.accounts))

  // ---- Opzioni per i filtri ----------------------------------------------
  const accountNames = computed(() => dataset.value.accounts.map((a) => a.name))
  const categories = computed(() => [...new Set(operations.value.map((o) => o.category))].sort((a, b) => a.localeCompare(b, 'it')))
  const subcategoryKeys = computed(() => {
    const keys = new Set<string>()
    for (const o of operations.value) if (o.subcategory) keys.add(subKey(o.category, o.subcategory))
    return [...keys]
      .map((k) => ({ key: k, ...splitSubKey(k) }))
      .sort((a, b) => a.category.localeCompare(b.category, 'it') || a.subcategory.localeCompare(b.subcategory, 'it'))
  })
  const currencies = computed(() => {
    const set = new Set<string>()
    operations.value.forEach((o) => {
      set.add(o.currency)
      if (o.kind === 'transfer') set.add(o.toCurrency)
    })
    return [...set].sort()
  })
  const baseCurrency = computed(() => dataset.value.baseCurrency ?? 'EUR')

  return {
    // stato
    dataset, hasData, source, lastSyncAt, loading, syncing, accessToken, filters, today, showArchived,
    // azioni
    init, sync, loadDemo, clearDemo, resetFilters, runPlans, canEdit, editOperation, deleteOperation, setShowArchived,
    // derivati
    range, operations, filteredOperations, flowSummary, balanceAsOf, balances, netWorth, months, monthlyFlows, balanceSeries,
    accountNames, categories, subcategoryKeys, currencies, baseCurrency,
  }
})
