/**
 * Notifiche brevi in basso (conferme, eliminazioni con «Annulla»):
 *   const undo = store.remove(id)
 *   toast({ message: 'Task eliminato', action: { label: 'Annulla', run: undo } })
 * Le disegna <UiToastHost> in App.vue; spariscono da sole (non mentre il puntatore o il focus è sopra).
 */
import { ref } from 'vue'
import type { IconName } from './icons'

export interface ToastAction {
  label: string
  run: () => void
}

export interface ToastOptions {
  message: string
  tone?: 'info' | 'good' | 'warning'
  icon?: IconName
  action?: ToastAction
  /** Millisecondi prima di sparire (predefinito: 4 s, 7 s con un'azione). */
  duration?: number
}

export interface Toast extends ToastOptions {
  id: number
  duration: number
}

/** Più notifiche insieme non servono: le più vecchie lasciano il posto. */
const MAX = 3

export const toasts = ref<Toast[]>([])
let seq = 0

export function toast(options: ToastOptions | string): number {
  const o = typeof options === 'string' ? { message: options } : options
  const t: Toast = { ...o, id: ++seq, duration: o.duration ?? (o.action ? 7000 : 4000) }
  toasts.value = [...toasts.value, t].slice(-MAX)
  return t.id
}

export function dismissToast(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

/** Esegue l'azione della notifica (es. «Annulla») e la chiude. */
export function runToastAction(t: Toast) {
  dismissToast(t.id)
  t.action?.run()
}
