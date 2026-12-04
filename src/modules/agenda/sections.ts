import type { IconName } from '@/core/ui/icons'

/**
 * Sezioni dell'agenda: schede in cima alla pagina e sottomenu della barra laterale (dove il gruppo
 * fa da didascalia). Le sezioni dello stesso gruppo vanno tenute vicine.
 */
export const agendaSections: { name: string; label: string; icon: IconName; group: string }[] = [
  { name: 'agenda-today', label: 'Oggi', icon: 'sun', group: 'Giornata' },
  { name: 'agenda-wellbeing', label: 'Benessere', icon: 'trend', group: 'Giornata' },
  { name: 'agenda-journal', label: 'Diario', icon: 'book', group: 'Giornata' },
  { name: 'agenda-rewards', label: 'Traguardi', icon: 'flame', group: 'Giornata' },
  { name: 'agenda-calendar', label: 'Calendario', icon: 'calendar', group: 'Pianificazione' },
  { name: 'agenda-tasks', label: 'Task', icon: 'checkCircle', group: 'Pianificazione' },
  { name: 'agenda-events', label: 'Eventi', icon: 'flag', group: 'Pianificazione' },
  { name: 'agenda-commitments', label: 'Scadenze', icon: 'bell', group: 'Pianificazione' },
  { name: 'goals', label: 'Obiettivi', icon: 'target', group: 'Crescita' },
  { name: 'habits', label: 'Abitudini', icon: 'repeat', group: 'Crescita' },
]
