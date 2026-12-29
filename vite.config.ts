/// <reference types="vitest/config" />
import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * App installabile (telefono e computer): manifest, icone, scorciatoie e service worker che tiene
 * in cache l'app per aprirla anche senza rete. Le API non passano mai dalla cache. Una nuova
 * versione non si attiva da sola: l'app chiede di aggiornare (vedi src/app/shell/AppUpdate.vue).
 */
const pwa = VitePWA({
  registerType: 'prompt',
  injectRegister: false,
  includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
  manifest: {
    name: 'Growth Planner',
    short_name: 'Planner',
    description: 'Finanze, agenda, abitudini e obiettivi personali',
    lang: 'it',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#efeee9',
    theme_color: '#efeee9',
    icons: [
      { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
      { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
      { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    // Tenendo premuta l'icona dell'app.
    shortcuts: [
      { name: 'Aggiungi spesa o entrata', short_name: 'Aggiungi spesa', url: '/finanze?nuovo=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
      { name: 'La mia giornata', short_name: 'Oggi', url: '/agenda', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
    ],
  },
  workbox: {
    navigateFallback: '/index.html',
    // privacy.html: pagina statica per la schermata di consenso OAuth di Google, non una rotta dell'app.
    navigateFallbackDenylist: [/^\/api\//, /^\/privacy\.html$/],
    globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
    cleanupOutdatedCaches: true,
    // Notifiche push: gestori di «push» e «notificationclick» (public/push-sw.js).
    importScripts: ['push-sw.js'],
  },
})

/** Corpo massimo di una richiesta, come il limite delle funzioni Vercel (4,5 MB). */
const MAX_BODY = 4.5 * 1024 * 1024

/**
 * In sviluppo esegue le funzioni serverless di `api/` dentro il dev server di Vite, come fa Vercel
 * in produzione: /api/<percorso> → api/<percorso>.ts, con le variabili lette dai file .env.
 * Per aggiungere un endpoint basta creare il file in `api/`: qui non c'è niente da registrare.
 */
function devApi(env: Record<string, string>): Plugin {
  const root = fileURLToPath(new URL('.', import.meta.url))
  return {
    name: 'dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api', async (req: IncomingMessage, res: ServerResponse) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end(JSON.stringify(body))
        }
        const url = new URL(req.url ?? '/', 'http://localhost')
        const route = url.pathname.replace(/^\/+|\/+$/g, '')
        if (!/^[\w-]+(?:\/[\w-]+)*$/.test(route) || !existsSync(`${root}api/${route}.ts`)) {
          return send(404, { ok: false, code: 'not_found', message: `Endpoint /api/${route} inesistente.` })
        }

        // Corpo della richiesta: JSON solo se dichiarato, come su Vercel.
        const chunks: Buffer[] = []
        let size = 0
        try {
          for await (const chunk of req) {
            size += chunk.length
            if (size > MAX_BODY) return send(413, { ok: false, code: 'payload_too_large', message: 'Richiesta troppo grande.' })
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          }
        } catch {
          return send(400, { ok: false, code: 'invalid_request', message: 'Impossibile leggere la richiesta.' })
        }
        const raw = Buffer.concat(chunks).toString('utf8')
        let body: unknown
        if (raw && /application\/json/i.test(req.headers['content-type'] ?? '')) {
          try {
            body = JSON.parse(raw)
          } catch {
            return send(400, { ok: false, code: 'invalid_request', message: 'Richiesta non valida.' })
          }
        } else if (raw) body = raw

        const query: Record<string, string | string[]> = {}
        for (const [k, v] of url.searchParams) {
          const prev = query[k]
          query[k] = prev === undefined ? v : [...([] as string[]).concat(prev), v]
        }
        const vres = Object.assign(res, {
          status(code: number) {
            res.statusCode = code
            return vres
          },
          json(data: unknown) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify(data))
            return vres
          },
        })
        try {
          const mod = await server.ssrLoadModule(`/api/${route}.ts`)
          await mod.default(Object.assign(req, { query, body, cookies: {} }), vres, env)
        } catch (e) {
          console.error(`[api/${route}]`, e)
          if (!res.headersSent) send(500, { ok: false, code: 'internal', message: (e as Error).message })
        }
      })
    },
  }
}

/**
 * Intestazioni di sicurezza delle pagine (Content-Security-Policy & co.) prese da vercel.json:
 * `npm run preview` le applica come la produzione, così un blocco della CSP si vede già in locale.
 * Nel dev server non si usano: Vite inietta script inline per l'aggiornamento a caldo.
 */
function productionHeaders(): Record<string, string> {
  const config = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    headers?: { source: string; headers: { key: string; value: string }[] }[]
  }
  const all = config.headers?.find((h) => h.source === '/(.*)')?.headers ?? []
  // Niente HSTS: preview gira in http su localhost.
  return Object.fromEntries(all.filter((h) => h.key !== 'Strict-Transport-Security').map((h) => [h.key, h.value]))
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [vue(), devApi(env), pwa],
    preview: { headers: productionHeaders() },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      rolldownOptions: {
        output: {
          /**
           * Librerie condivise in blocchi stabili (restano in cache tra un rilascio e l'altro).
           * La priorità decide chi prende un modulo: Vue per primo, così non finisce dentro i grafici
           * (che altrimenti si scaricherebbero all'avvio). Il resto (pdf.js, PapaParse…) resta con le
           * pagine che lo usano e si scarica solo lì.
           */
          codeSplitting: {
            groups: [
              { name: 'vue', test: /[\\/]node_modules[\\/](?:vue|@vue|vue-router|pinia)[\\/]/, priority: 40 },
              { name: 'db', test: /[\\/]node_modules[\\/]@supabase[\\/]/, priority: 30 },
              { name: 'charts', test: /[\\/]node_modules[\\/](?:chart\.js|vue-chartjs|@kurkle)[\\/]/, priority: 20 },
              { name: 'ui', test: /[\\/]node_modules[\\/](?:reka-ui|@internationalized|@floating-ui|@tanstack|@vueuse)[\\/]/, priority: 10 },
            ],
          },
        },
      },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    },
  }
})
