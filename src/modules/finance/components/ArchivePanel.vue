<script setup lang="ts">
/** Archivio degli anni chiusi: chiusura, riapertura e visione del passato (sola lettura). */
import { computed, onMounted } from 'vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiButton from '@/core/ui/UiButton.vue'
import { confirmDialog } from '@/core/ui/confirm'
import { formatMoney } from '@/core/utils/format'
import { useArchiveStore } from '../store/archiveStore'
import { useFinanceStore } from '../store/financeStore'
import { useLedgerStore } from '../store/ledgerStore'

const archive = useArchiveStore()
const store = useFinanceStore()
const ledger = useLedgerStore()
onMounted(() => void archive.load())

const size = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`)
/** Nessun anno chiudibile: se ci sono movimenti solo dell'anno in corso, si dice quando si potrà. */
const waitHint = computed(() => {
  const year = Number(store.today.slice(0, 4))
  return ledger.state.entries.some((e) => e.date.startsWith(`${year}-`)) ? ` Dal 1° gennaio ${year + 1} potrai chiudere il ${year}.` : ''
})

async function close() {
  const year = archive.closable
  if (!year) return
  const ok = await confirmDialog({
    title: `Chiudere il ${year}?`,
    message: `${archive.closableCount} movimenti del ${year} vanno nell'archivio compresso del database e non vengono più caricati.\n\nSaldi, patrimonio e investimenti restano esatti; puoi riaprire l'anno quando vuoi.`,
    confirmLabel: `Chiudi il ${year}`,
  })
  if (ok) await archive.closeYear(year)
}

async function reopen(year: number) {
  const ok = await confirmDialog({ title: `Riaprire il ${year}?`, message: `I movimenti del ${year} tornano nel registro e l'archivio viene eliminato.`, confirmLabel: `Riapri il ${year}` })
  if (ok) await archive.reopenYear(year)
}

function toggle(event: Event) {
  void store.setShowArchived((event.target as HTMLInputElement).checked)
}
</script>

<template>
  <div class="ar">
    <p class="secondary small">
      Chiudere un anno passato sposta i suoi movimenti in un archivio compresso nel database: l'app carica solo gli anni aperti (più veloce, e meno dati nel browser),
      mentre saldi, patrimonio e portafoglio restano esatti. Acquisti e vendite degli investimenti restano sempre nel registro.
    </p>
    <UiAlert v-if="archive.error" tone="warning">{{ archive.error }}</UiAlert>
    <template v-if="archive.available">
      <div class="row ar__actions">
        <UiButton v-if="archive.closable" variant="primary" icon="lock" :loading="archive.busy" @click="close">
          Chiudi il {{ archive.closable }} ({{ archive.closableCount }} movimenti)
        </UiButton>
        <span v-else class="muted small">Nessun anno da chiudere: si archiviano solo gli anni finiti.{{ waitHint }}</span>
      </div>
      <ul v-if="archive.list.length" class="ar__list">
        <li v-for="a in archive.list" :key="a.year" class="ar__item">
          <strong class="ar__year">{{ a.year }}</strong>
          <span>{{ a.count }} movimenti</span>
          <span v-if="a.summary.income !== undefined" class="muted small">entrate {{ formatMoney(a.summary.income, store.baseCurrency) }} · spese {{ formatMoney(a.summary.expenses ?? 0, store.baseCurrency) }}</span>
          <span class="muted small" :title="`${size(a.rawBytes)} come testo`">{{ size(a.storedBytes) }} nel database</span>
          <UiButton v-if="a.year === archive.latest" size="sm" variant="ghost" icon="refresh" :disabled="archive.busy" @click="reopen(a.year)">Riapri</UiButton>
        </li>
      </ul>
      <label v-if="archive.list.length" class="ar__toggle small">
        <input type="checkbox" :checked="store.showArchived" @change="toggle" />
        Mostra anche gli anni chiusi nelle pagine (sola lettura, solo in questa sessione)
      </label>
    </template>
  </div>
</template>

<style scoped>
.ar { display: flex; flex-direction: column; gap: 12px; }
.ar__actions { align-items: center; }
.ar__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.ar__item { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 14px; border-radius: 14px; background: var(--surface-2); }
.ar__year { min-width: 3.5ch; }
.ar__item :deep(.btn) { margin-left: auto; }
.ar__toggle { display: flex; align-items: center; gap: 8px; cursor: pointer; }
</style>
