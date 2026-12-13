import { computed } from 'vue'
import { saveNow, syncStatus } from '@/core/db/tableSync'

export type SyncTone = 'ok' | 'busy' | 'error'

/** «1 modifica», «3 modifiche». */
const changes = (n: number) => `${n} ${n === 1 ? 'modifica' : 'modifiche'}`

/**
 * Stato del salvataggio nel database di Agenda, Obiettivi, Abitudini e Diario, condiviso da barra
 * laterale e barra mobile: `chip` è la versione breve (null quando non c'è niente da dire), `line` la frase completa.
 */
export function useSyncStatus() {
  const status = computed(() => syncStatus.value)

  const chip = computed<{ tone: SyncTone; text: string } | null>(() => {
    const s = status.value
    if (s.state === 'saving') return { tone: 'busy', text: 'Salvataggio…' }
    if (s.state === 'saved') return s.pending ? { tone: 'busy', text: `${changes(s.pending)} in attesa` } : { tone: 'ok', text: 'Salvato' }
    if (s.state === 'offline') return { tone: 'error', text: s.pending ? `Offline · ${s.pending} in attesa` : 'Offline' }
    if (s.state === 'error') return { tone: 'error', text: 'Non salvato' }
    if (s.state === 'off') return { tone: 'error', text: 'Database non collegato' }
    return null
  })

  const line = computed(() => {
    const s = status.value
    const at = s.at ? new Date(s.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : null
    if (s.state === 'saving') return 'Salvataggio nel database in corso…'
    if (s.state === 'saved' && !s.pending) return `Tutto salvato nel database${at ? ` alle ${at}` : ''}`
    if (s.state === 'idle') return 'Salvataggio automatico nel database'
    return s.message ?? (s.pending ? `${changes(s.pending)} in attesa di salvataggio` : 'Salvataggio automatico nel database')
  })

  return { status, chip, line, saveNow }
}
