import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref, type WatchSource } from 'vue'

/**
 * Indicatore che scorre sotto l'opzione attiva (schede, controlli segmentati).
 * Misura l'elemento che corrisponde a `activeSelector` dentro `container` e ne restituisce
 * posizione e dimensioni; si aggiorna quando cambia `source` o cambiano le misure.
 * `ready` diventa vero dopo la prima misura: prima di allora l'opzione attiva usa il suo sfondo,
 * così non c'è un frame senza evidenziazione. `animate` evita lo scorrimento al primo disegno.
 * Con `underline` restituisce solo larghezza e posizione orizzontale: l'altezza e la posizione
 * verticale (una linea sotto l'opzione) le decide il CSS.
 */
export function useSlidingIndicator(container: Ref<HTMLElement | null>, activeSelector: string, source: WatchSource, options: { underline?: boolean } = {}) {
  const style = ref<Record<string, string> | null>(null)
  const animate = ref(false)

  function measure() {
    const c = container.value
    const el = c?.querySelector<HTMLElement>(activeSelector)
    if (!c || !el) {
      style.value = null
      return
    }
    style.value = options.underline
      ? { width: `${el.offsetWidth}px`, transform: `translateX(${el.offsetLeft}px)` }
      : { width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px`, transform: `translate(${el.offsetLeft}px, ${el.offsetTop}px)` }
  }

  let ro: ResizeObserver | undefined
  function observe() {
    ro?.disconnect()
    const c = container.value
    if (!c || typeof ResizeObserver === 'undefined') return
    ro = new ResizeObserver(measure)
    ro.observe(c)
    // L'indicatore stesso (aria-hidden) è escluso: osservarlo creerebbe un ciclo di misure.
    for (const child of c.children) if (child.getAttribute('aria-hidden') !== 'true') ro.observe(child)
  }

  onMounted(() => {
    measure()
    observe()
    // Dopo il primo disegno l'indicatore può scorrere.
    requestAnimationFrame(() => requestAnimationFrame(() => (animate.value = true)))
    // I font web cambiano le larghezze quando finiscono di caricare.
    void document.fonts?.ready.then(measure)
  })
  onBeforeUnmount(() => ro?.disconnect())

  watch(source, async () => {
    await nextTick()
    measure()
    observe()
    // Su schermi stretti la barra scorre in orizzontale: porta in vista l'opzione attiva
    // (solo dentro la barra, senza spostare la pagina).
    const c = container.value
    const el = c?.querySelector<HTMLElement>(activeSelector)
    if (c && el && c.scrollWidth > c.clientWidth) {
      const left = el.offsetLeft - c.scrollLeft
      if (left < 0 || left + el.offsetWidth > c.clientWidth) c.scrollTo({ left: el.offsetLeft - (c.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' })
    }
  })

  return { style, animate }
}
