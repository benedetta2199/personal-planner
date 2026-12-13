/**
 * Palette dell'app. I colori veri stanno nei token CSS (`styles/tokens.css` per la palette standard,
 * `styles/themes.css` per le altre, attivate da `<html data-theme="…">`); qui ci sono solo le
 * informazioni per sceglierle: nome, descrizione, tinte da mostrare nell'anteprima e colore della
 * barra del browser.
 */
export type ThemeId = 'giardino' | 'mare' | 'confetto' | 'primavera'

export interface ThemeDef {
  id: ThemeId
  label: string
  description: string
  /** Le cinque tinte della palette, nell'ordine in cui si mostrano nell'anteprima. */
  swatches: [string, string, string, string, string]
  /** Colori dell'anteprima: sfondo della pagina, superficie accesa, azione principale. */
  preview: { page: string; brand: string; ink: string }
}

export const DEFAULT_THEME: ThemeId = 'giardino'

export const THEMES: ThemeDef[] = [
  {
    id: 'giardino',
    label: 'Giardino',
    description: 'La palette standard: teal, salvia, senape, pesca e corallo.',
    swatches: ['#299d8f', '#8ab07c', '#e7c66b', '#f3a361', '#e66d50'],
    preview: { page: '#efeee9', brand: '#c2e4df', ink: '#1b5c55' },
  },
  {
    id: 'mare',
    label: 'Mare',
    description: 'Blu profondo e azzurri, con sabbia e arancio del tramonto.',
    swatches: ['#203888', '#518ddd', '#a7d2e4', '#f5d7a3', '#e19c66'],
    preview: { page: '#eceff3', brand: '#a7d2e4', ink: '#203888' },
  },
  {
    id: 'confetto',
    label: 'Confetto',
    description: 'Pastelli morbidi: lavanda, cielo, limone, pesca e rosa.',
    swatches: ['#cac0e3', '#abdaec', '#f9eba7', '#fbd6be', '#f6c0ce'],
    preview: { page: '#f5f1ef', brand: '#cac0e3', ink: '#4e4382' },
  },
  {
    id: 'primavera',
    label: 'Primavera',
    description: 'Blu petrolio e acqua, con giallo, corallo e verde lime.',
    swatches: ['#46788e', '#78b7c9', '#f6e093', '#e58b7b', '#97b319'],
    preview: { page: '#f1f1ea', brand: '#bfe0ea', ink: '#2e5869' },
  },
]

export const isThemeId = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v)
export const themeById = (id: ThemeId): ThemeDef => THEMES.find((t) => t.id === id) ?? THEMES[0]
