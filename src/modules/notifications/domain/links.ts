/**
 * Indirizzi con cui una notifica apre l'app nel punto giusto: la pagina del giorno con una sezione aperta
 * (`/agenda?sezione=food`) o con gli impegni in vista (`/agenda?sezione=impegni`). La pagina del giorno legge
 * il parametro, apre la sezione (sul telefono nel suo pannello) e lo toglie dall'indirizzo.
 */
export const SECTION_PARAM = 'sezione'
/** Valore del parametro per gli impegni del giorno (task ed eventi); gli altri sono le sezioni della giornata. */
export const OPEN_COMMITMENTS = 'impegni'

export const dayLink = (section: string) => `/agenda?${SECTION_PARAM}=${encodeURIComponent(section)}`
