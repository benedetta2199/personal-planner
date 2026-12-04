<script setup lang="ts">
/**
 * Categorie di una sezione della giornata: un clic sul nome la usa (aggiunge una riga o la spunta),
 * sull'icona la cambia, sulla × la toglie dalle proposte. In fondo, «Nuova categoria» con icona e nome.
 * Il catalogo è salvato insieme alle pagine: le categorie restano nei giorni successivi.
 */
import { computed, ref } from 'vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import EmojiPicker from '@/modules/finance/components/EmojiPicker.vue'
import { FALLBACK_EMOJI, findCategory, type CategorySection } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

const props = defineProps<{
  section: CategorySection
  /** Stile «interruttore» (cura di sé): il nome si accende quando la categoria è usata oggi. */
  toggle?: boolean
  active?: (name: string) => boolean
  /** Nota accanto al nome (es. «3 gg fa»). */
  hint?: (name: string) => string
  placeholder?: string
  /** Voci in uso oggi ma non più nel catalogo (eliminate): restano visibili per poterle togliere. */
  extra?: string[]
}>()
const emit = defineEmits<{ pick: [name: string]; added: [name: string] }>()
const store = useDayStore()

const orphans = computed(() => (props.extra ?? []).filter((n) => n.trim() && !findCategory(store.categories(props.section), n)))

const adding = ref(false)
const newName = ref('')
const newEmoji = ref(FALLBACK_EMOJI[props.section])
function startAdd() {
  newName.value = ''
  newEmoji.value = FALLBACK_EMOJI[props.section]
  adding.value = true
}
function submit() {
  const n = newName.value.trim()
  if (!n) return
  const existed = !!findCategory(store.categories(props.section), n)
  const name = store.addCategory(props.section, n, newEmoji.value)
  if (existed) store.setCategoryEmoji(props.section, name, newEmoji.value)
  adding.value = false
  emit('added', name)
}
/** Mette il cursore nel campo del nome appena compare. */
const vFocus = { mounted: (el: HTMLElement) => el.focus() }
</script>

<template>
  <div class="cc" :class="{ 'cc--toggle': toggle }">
    <div v-for="c in store.categories(section)" :key="c.name" class="cc__item" :class="{ on: active?.(c.name) }">
      <EmojiPicker :model-value="c.emoji" :label="`Icona di ${c.name}`" :size="toggle ? 30 : 26" color="transparent" @update:model-value="(e: string) => store.setCategoryEmoji(section, c.name, e)" />
      <button type="button" class="cc__name" :aria-pressed="toggle ? !!active?.(c.name) : undefined" :aria-label="toggle ? c.name : `Aggiungi ${c.name}`" @click="emit('pick', c.name)">
        <span>{{ toggle ? '' : '+ ' }}{{ c.name }}</span>
        <UiIcon v-if="toggle && active?.(c.name)" name="check" :size="15" class="cc__tick" />
        <small v-else-if="hint?.(c.name)" class="cc__hint">{{ hint(c.name) }}</small>
      </button>
      <button type="button" class="cc__x" :aria-label="`Elimina la categoria ${c.name}`" :title="`Elimina «${c.name}» dalle categorie`" @click="store.removeCategory(section, c.name)">
        <UiIcon name="close" :size="12" />
      </button>
    </div>

    <div v-for="n in orphans" :key="`x-${n}`" class="cc__item cc__item--orphan" :class="{ on: active?.(n) }" title="Categoria eliminata: resta solo in questa giornata">
      <span class="cc__orphan-emoji" aria-hidden="true">{{ store.categoryEmoji(section, n) }}</span>
      <button type="button" class="cc__name" :aria-pressed="toggle ? !!active?.(n) : undefined" @click="emit('pick', n)">
        <span>{{ n }}</span>
        <UiIcon v-if="toggle && active?.(n)" name="check" :size="15" class="cc__tick" />
      </button>
    </div>

    <form v-if="adding" class="cc__new" @submit.prevent="submit" @keydown.esc="adding = false">
      <EmojiPicker v-model="newEmoji" label="Icona della nuova categoria" :size="32" />
      <input v-model="newName" v-focus class="input" :placeholder="placeholder ?? 'Nome della categoria'" aria-label="Nome della nuova categoria" maxlength="40" />
      <UiButton type="submit" size="sm" variant="primary" :disabled="!newName.trim()">Aggiungi</UiButton>
      <UiButton size="sm" variant="ghost" @click="adding = false">Annulla</UiButton>
    </form>
    <UiButton v-else size="sm" variant="ghost" icon="plus" class="cc__add" @click="startAdd">Nuova categoria</UiButton>
  </div>
</template>

<style scoped>
.cc { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cc__item {
  display: inline-flex; align-items: center; gap: 2px; padding: 2px 2px 2px 4px; border-radius: 999px;
  border: 1px solid var(--border); background: var(--surface); transition: background 0.15s, border-color 0.15s;
}
.cc__item:hover { background: var(--surface-2); }
.cc__name { display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; padding: 4px 4px 4px 2px; font: inherit; font-size: 0.85rem; color: var(--text-secondary); cursor: pointer; white-space: nowrap; }
.cc__name:focus-visible, .cc__x:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; border-radius: 8px; }
.cc__hint { color: var(--text-muted); font-size: 0.76rem; }
.cc__tick { color: var(--positive); }
.cc__x { display: grid; place-items: center; width: 22px; height: 22px; border: 0; border-radius: 50%; background: none; color: var(--text-muted); cursor: pointer; opacity: 0.55; }
.cc__x:hover { opacity: 1; color: var(--negative); background: var(--negative-soft); }
.cc__item :deep(.ep__badge) { width: 14px; height: 14px; }
.cc__item--orphan { border-style: dashed; }
.cc__orphan-emoji { width: 26px; text-align: center; }

/* Interruttori (cura di sé): righe più grandi, in griglia. */
.cc--toggle { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; }
.cc--toggle .cc__item { border-radius: 14px; padding: 4px 4px 4px 8px; }
.cc--toggle .cc__name { flex: 1; padding: 8px 4px; font-size: 0.92rem; color: var(--text-primary); justify-content: flex-start; }
.cc--toggle .cc__name .cc__tick, .cc--toggle .cc__name .cc__hint { margin-left: auto; }
.cc--toggle .cc__item.on { background: var(--positive-soft); border-color: color-mix(in srgb, var(--positive) 40%, transparent); }
.cc--toggle .cc__new, .cc--toggle .cc__add { grid-column: 1 / -1; }
.cc__new { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; width: 100%; }
.cc__new .input { flex: 1 1 180px; height: 36px; }
.cc__add { justify-self: start; }
@media (hover: none) { .cc__x { opacity: 0.8; } }
</style>
