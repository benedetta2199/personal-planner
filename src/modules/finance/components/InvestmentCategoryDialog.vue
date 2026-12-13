<script setup lang="ts">
/**
 * Nuova categoria di investimento: una categoria di uscita con tipologia
 * predefinita «Investimento» (es. «Investimenti ETF», «Obbligazioni», «Crypto»).
 */
import { computed, reactive, ref, watch } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import EmojiPicker from './EmojiPicker.vue'
import { guessCategoryEmoji, leadingEmoji } from '../categoryIcons'
import { useLedgerStore } from '../store/ledgerStore'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; saved: [name: string] }>()
const ledger = useLedgerStore()

const form = reactive({ name: '', icon: '', iconTouched: false })
const error = ref<string | null>(null)

watch(
  () => props.open,
  (o) => {
    if (!o) return
    form.name = ''
    form.icon = ''
    form.iconTouched = false
    error.value = null
  },
)

/** Emoji proposta: quella scelta, altrimenti dedotta dal nome mentre si scrive. */
const icon = computed({
  get: () => (form.iconTouched && form.icon) || leadingEmoji(form.name) || guessCategoryEmoji(form.name) || '📈',
  set: (v: string) => {
    form.icon = v
    form.iconTouched = true
  },
})
const duplicate = computed(() => (form.name.trim() ? ledger.findCategory('expense', form.name) : undefined))

function save() {
  const name = form.name.trim()
  if (!name) return
  try {
    ledger.addCategory('expense', name, { defaultExpenseType: 'investment', icon: icon.value })
  } catch (e) {
    error.value = (e as Error).message
    return
  }
  emit('saved', name)
  emit('close')
}
</script>

<template>
  <UiDialog :open="open" title="Nuova categoria di investimento" :width="480" guard @close="emit('close')">
    <form id="inv-cat-form" class="icat" @submit.prevent="save">
      <div class="icat__row">
        <EmojiPicker v-model="icon" label="Emoji della categoria" :size="44" />
        <label class="icat__field">
          <span>Nome della categoria</span>
          <input v-model="form.name" class="input" placeholder="Es. Obbligazioni, Azioni, Crypto" autocomplete="off" required />
        </label>
      </div>
      <p class="muted small">
        Viene creata come categoria di uscita con tipologia «Investimento»: le posizioni che aggiungi al suo interno
        (sotto-categorie) compaiono nel portafoglio.
      </p>
      <UiAlert v-if="duplicate" tone="warning">La categoria «{{ duplicate.name }}» esiste già.</UiAlert>
      <UiAlert v-if="error" tone="critical">{{ error }}</UiAlert>
    </form>
    <template #footer>
      <UiButton @click="emit('close')">Annulla</UiButton>
      <UiButton type="submit" form="inv-cat-form" variant="primary" icon="plus" :disabled="!form.name.trim() || !!duplicate">Crea categoria</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.icat { display: flex; flex-direction: column; gap: 14px; }
.icat__row { display: flex; gap: 12px; align-items: flex-end; }
.icat__field { flex: 1; display: flex; flex-direction: column; gap: 5px; font-size: 0.82rem; color: var(--text-secondary); min-width: 0; }
.icat__field .input { width: 100%; color: var(--text-primary); }
</style>
