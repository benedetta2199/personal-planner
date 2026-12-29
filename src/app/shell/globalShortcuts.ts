import { useRouter } from 'vue-router'
import { openContextMenu } from '@/core/ui/contextMenu'
import { shortcutsHelpOpen, useShortcuts, type Shortcut } from '@/core/ui/shortcuts'
import { usePageAddAction } from './quickAdd'
import { useSyncStatus } from './useSyncStatus'

/** Caselle di ricerca della pagina, fuori dalle finestre. */
const searchBox = () =>
  [...document.querySelectorAll<HTMLInputElement>('.page input[type=search]')].find((el) => !el.closest('dialog') && el.offsetParent !== null) ?? null

/**
 * Scorciatoie valide in tutta l'app (solo dopo l'accesso): elenco con «?», «Aggiungi» con N, ricerca con /,
 * salvataggio con Ctrl+S e spostamenti con G seguito da una lettera. Le pagine aggiungono le proprie (usePeriodShortcuts…).
 */
export function useGlobalShortcuts(enabled: () => boolean) {
  const router = useRouter()
  const add = usePageAddAction()
  const { saveNow } = useSyncStatus()

  /** N: l'azione della pagina; se è un menu si apre in alto al centro, con una lettera per ogni voce. */
  function runAdd() {
    const a = add.value
    if (!a.menu?.length) return a.run?.()
    openContextMenu([{ heading: a.label }, ...a.menu], { x: window.innerWidth / 2, y: 96 }, { keyboard: true, align: 'center' })
  }

  const go = (name: string) => () => void router.push({ name })
  const NAV = 'Vai a'
  const nav: [string, string, string][] = [
    ['g h', 'Home', 'home'],
    ['g o', 'Agenda · Oggi', 'agenda-today'],
    ['g c', 'Agenda · Calendario', 'agenda-calendar'],
    ['g l', 'Agenda · Lista', 'agenda-tasks'],
    ['g d', 'Agenda · Diario', 'agenda-journal'],
    ['g b', 'Agenda · Obiettivi', 'goals'],
    ['g a', 'Agenda · Abitudini', 'habits'],
    ['g f', 'Finanze · Mese', 'finance-month'],
    ['g p', 'Finanze · Panoramica', 'finance-dashboard'],
    ['g i', 'Finanze · Investimenti', 'finance-investments'],
  ]

  const GENERAL = 'Generali'
  useShortcuts((): Shortcut[] =>
    enabled()
      ? [
          { keys: ['?'], label: 'Mostra le scorciatoie da tastiera', group: GENERAL, run: () => (shortcutsHelpOpen.value = !shortcutsHelpOpen.value) },
          { keys: ['n'], label: 'Aggiungi (task, evento, voce di spesa… secondo la pagina)', group: GENERAL, run: runAdd },
          { keys: ['/'], label: 'Cerca nella pagina', group: GENERAL, when: () => !!searchBox(), run: () => searchBox()?.focus() },
          // Anche mentre si scrive: Ctrl+S altrimenti salverebbe la pagina web. Nelle finestre salva il modulo (UiDialog).
          { keys: ['mod+s'], label: 'Salva ora nel database', group: GENERAL, inInputs: true, run: () => void saveNow() },
          ...nav.map(([keys, label, name]): Shortcut => ({ keys: [keys], label, group: NAV, run: go(name) })),
        ]
      : [],
  )
}
