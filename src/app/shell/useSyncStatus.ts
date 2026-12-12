import { computed } from 'vue'
import { useCloudSync } from '../sync/cloudSync'

export type SyncTone = 'ok' | 'busy' | 'error'

/**
 * Stato del salvataggio di Agenda, Obiettivi, Abitudini e Diario, condiviso da barra laterale
 * e barra mobile: `chip` è la versione breve (null quando non c'è niente da dire), `line` la frase completa.
 */
export function useSyncStatus() {
  const cloud = useCloudSync()

  const chip = computed<{ tone: SyncTone; text: string } | null>(() => {
    const s = cloud.status
    if (s.state === 'saving') return { tone: 'busy', text: 'Salvataggio sul foglio…' }
    if (s.state === 'saved') return { tone: 'ok', text: 'Salvato sul foglio' }
    if (s.state === 'idle') return null
    return { tone: 'error', text: s.state === 'off' ? 'Foglio non collegato' : 'Non salvato sul foglio' }
  })

  const line = computed(() => {
    const s = cloud.status
    const at = s.at ? new Date(s.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : null
    if (s.state === 'saving') return 'Salvataggio sul foglio in corso…'
    if (s.state === 'saved') return `Salvato sul foglio Google${at ? ` alle ${at}` : ''}`
    if (s.state === 'idle') return 'Salvataggio automatico sul foglio Google'
    return s.message ?? (s.state === 'off' ? 'Foglio non collegato' : 'Non salvato sul foglio')
  })

  return { cloud, chip, line }
}
