import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

/**
 * Icone dell'app installabile, generate da public/favicon.svg con `npm run pwa:icons`.
 * Le versioni per Android («maskable») e iPhone hanno il fondo verde del logo fino ai bordi.
 */
const background = '#299d8f'
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, padding: 0.3, resizeOptions: { background } },
    apple: { ...minimal2023Preset.apple, padding: 0.3, resizeOptions: { background } },
  },
  images: ['public/favicon.svg'],
})
