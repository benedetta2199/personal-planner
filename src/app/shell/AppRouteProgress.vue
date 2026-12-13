<script setup lang="ts">
/**
 * Sottile barra in cima allo schermo mentre si apre una pagina il cui codice va ancora scaricato
 * (rete lenta o prima apertura). Compare solo se l'attesa supera un istante: le pagine già pronte
 * si aprono senza lampi.
 */
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'

const DELAY = 150
const router = useRouter()
const width = ref(0)
const visible = ref(false)
let showTimer: ReturnType<typeof setTimeout> | undefined
let trickle: ReturnType<typeof setInterval> | undefined
let hideTimer: ReturnType<typeof setTimeout> | undefined

function start() {
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  showTimer = setTimeout(() => {
    visible.value = true
    width.value = 12
    clearInterval(trickle)
    // Avanza sempre più piano senza arrivare in fondo finché la pagina non è pronta.
    trickle = setInterval(() => (width.value += (90 - width.value) * 0.12), 200)
  }, DELAY)
}
function done() {
  clearTimeout(showTimer)
  clearInterval(trickle)
  if (!visible.value) return
  width.value = 100
  hideTimer = setTimeout(() => {
    visible.value = false
    // Si riporta a zero solo a barra sparita, così non la si vede tornare indietro.
    hideTimer = setTimeout(() => (width.value = 0), 320)
  }, 260)
}

const offBefore = router.beforeEach((to, from) => {
  if (to.path !== from.path) start()
})
const offAfter = router.afterEach(done)
const offError = router.onError(done)
onBeforeUnmount(() => {
  offBefore()
  offAfter()
  offError()
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  clearInterval(trickle)
})
</script>

<template>
  <div class="rp" :class="{ 'rp--on': visible }" role="progressbar" aria-label="Caricamento della pagina" :aria-hidden="!visible" :aria-valuenow="Math.round(width)" aria-valuemin="0" aria-valuemax="100">
    <span class="rp__bar" :style="{ transform: `scaleX(${width / 100})` }" />
  </div>
</template>

<style scoped>
.rp { position: fixed; top: 0; left: 0; right: 0; z-index: 80; height: 3px; pointer-events: none; opacity: 0; transition: opacity 0.2s ease 0.1s; }
.rp--on { opacity: 1; transition-delay: 0s; }
.rp__bar {
  display: block; height: 100%; transform-origin: left; border-radius: 0 3px 3px 0;
  background: linear-gradient(90deg, var(--accent), var(--brand-strong));
  box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 50%, transparent);
  transition: transform 0.25s var(--ease-out);
}
</style>
