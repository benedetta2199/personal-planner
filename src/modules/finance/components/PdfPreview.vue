<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import UiButton from '@/core/ui/UiButton.vue'
import { openPdf } from '../data/localFiles'

/**
 * Anteprima del PDF disegnata con pdf.js su canvas.
 * Non dipende dal visualizzatore PDF del browser (che in un iframe può essere
 * disattivato, assente su mobile o bloccato), quindi si vede ovunque.
 */
const props = defineProps<{ file: File; title?: string }>()

const MIN_ZOOM = 0.75
const MAX_ZOOM = 3

const container = ref<HTMLElement | null>(null)
const pagesEl = ref<HTMLElement | null>(null)
const status = ref<'loading' | 'ready' | 'error'>('loading')
const errorMessage = ref('')
const pageCount = ref(0)
const zoom = ref(1)
/** URL per aprire il file in una nuova scheda (tipo forzato a PDF). */
const fileUrl = ref('')

let task: PDFDocumentLoadingTask | null = null
const pdf = shallowRef<PDFDocumentProxy | null>(null)
let renderTasks: RenderTask[] = []
let renderRun = 0
let lastWidth = 0
let resizeTimer = 0
let observer: ResizeObserver | null = null

function cancelRenders() {
  for (const renderTask of renderTasks) renderTask.cancel()
  renderTasks = []
}

async function load() {
  status.value = 'loading'
  errorMessage.value = ''
  cancelRenders()
  void task?.destroy()
  pdf.value = null
  if (fileUrl.value) URL.revokeObjectURL(fileUrl.value)
  fileUrl.value = URL.createObjectURL(new Blob([props.file], { type: 'application/pdf' }))
  try {
    const current = await openPdf(props.file)
    task = current
    const document = await current.promise
    if (task !== current) return
    pdf.value = document
    pageCount.value = document.numPages
    status.value = 'ready'
    await render()
  } catch (reason) {
    status.value = 'error'
    errorMessage.value = reason instanceof Error ? reason.message : String(reason)
  }
}

/** Disegna tutte le pagine alla larghezza del contenitore × zoom (nitide anche su schermi HiDPI). */
async function render() {
  const document = pdf.value
  const host = pagesEl.value
  if (!document || !host || !container.value) return
  const run = ++renderRun
  cancelRenders()
  const width = Math.max(200, container.value.clientWidth) * zoom.value
  lastWidth = container.value.clientWidth
  const ratio = Math.min(window.devicePixelRatio || 1, 3)
  const canvases: HTMLCanvasElement[] = []
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number)
    if (run !== renderRun) return
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: (width / base.width) * ratio })
    const canvas = window.document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    canvas.style.width = `${Math.floor(viewport.width / ratio)}px`
    canvas.style.height = `${Math.floor(viewport.height / ratio)}px`
    canvas.className = 'pdf-preview__page'
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `Pagina ${number} di ${document.numPages}`)
    const renderTask = page.render({ canvas, viewport })
    renderTasks.push(renderTask)
    try {
      await renderTask.promise
    } catch (reason) {
      if ((reason as { name?: string })?.name === 'RenderingCancelledException') return
      throw reason
    }
    if (run !== renderRun) return
    canvases.push(canvas)
  }
  host.replaceChildren(...canvases)
}

function setZoom(value: number) {
  zoom.value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100))
  void render().catch(onRenderError)
}

function onRenderError(reason: unknown) {
  status.value = 'error'
  errorMessage.value = reason instanceof Error ? reason.message : String(reason)
}

onMounted(() => {
  void load()
  if (typeof ResizeObserver !== 'undefined' && container.value) {
    observer = new ResizeObserver(() => {
      if (!container.value || Math.abs(container.value.clientWidth - lastWidth) < 4) return
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => void render().catch(onRenderError), 150)
    })
    observer.observe(container.value)
  }
})

watch(() => props.file, () => void load())

onBeforeUnmount(() => {
  renderRun++
  cancelRenders()
  observer?.disconnect()
  window.clearTimeout(resizeTimer)
  void task?.destroy()
  if (fileUrl.value) URL.revokeObjectURL(fileUrl.value)
})
</script>

<template>
  <div class="pdf-preview">
    <div class="pdf-preview__bar">
      <span class="small muted">{{ status === 'ready' ? `${pageCount} ${pageCount === 1 ? 'pagina' : 'pagine'}` : status === 'loading' ? 'Caricamento anteprima…' : 'Anteprima non disponibile' }}</span>
      <div v-if="status === 'ready'" class="pdf-preview__zoom" role="group" aria-label="Zoom dell'anteprima">
        <UiButton size="sm" variant="ghost" icon="minus" :disabled="zoom <= MIN_ZOOM" aria-label="Riduci" @click="setZoom(zoom - 0.25)" />
        <button type="button" class="pdf-preview__fit small" title="Adatta alla larghezza" @click="setZoom(1)">{{ Math.round(zoom * 100) }}%</button>
        <UiButton size="sm" variant="ghost" icon="plus" :disabled="zoom >= MAX_ZOOM" aria-label="Ingrandisci" @click="setZoom(zoom + 0.25)" />
      </div>
    </div>
    <div ref="container" class="pdf-preview__viewport" :aria-label="title ?? 'Anteprima del PDF'" :aria-busy="status === 'loading'">
      <div v-if="status === 'loading'" class="pdf-preview__skeleton" aria-hidden="true" />
      <p v-else-if="status === 'error'" class="pdf-preview__error small">Impossibile disegnare l'anteprima ({{ errorMessage }}). Puoi aprire il PDF in una nuova scheda.</p>
      <div v-show="status === 'ready'" ref="pagesEl" class="pdf-preview__pages" />
    </div>
    <a v-if="fileUrl" class="small" :href="fileUrl" target="_blank" rel="noopener">Apri il PDF in una nuova scheda</a>
  </div>
</template>

<style scoped>
.pdf-preview { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.pdf-preview__bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 32px; }
.pdf-preview__zoom { display: flex; align-items: center; gap: 2px; }
.pdf-preview__fit { min-width: 52px; border: 0; background: none; color: var(--text-secondary); font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; border-radius: var(--radius); padding: 4px 6px; }
.pdf-preview__fit:hover { background: var(--surface-2); color: var(--text); }
.pdf-preview__viewport { height: min(85vh, 1100px); overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-2); overscroll-behavior: contain; }
.pdf-preview__pages { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; width: max-content; min-width: 100%; }
.pdf-preview__pages :deep(.pdf-preview__page) { display: block; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); }
.pdf-preview__skeleton { height: 100%; min-height: 320px; background: linear-gradient(90deg, var(--surface-2) 25%, var(--border) 50%, var(--surface-2) 75%); background-size: 200% 100%; animation: pdf-shimmer 1.3s linear infinite; }
.pdf-preview__error { margin: 0; padding: var(--space-3); color: var(--text-secondary); }
@keyframes pdf-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (max-width: 1100px) { .pdf-preview__viewport { height: 70vh; } }
@media (prefers-reduced-motion: reduce) { .pdf-preview__skeleton { animation: none; } }
</style>
