/**
 * Controllo automatico del codice (`npm run lint`): solo regole che trovano errori veri
 * (Vue «essential» e TypeScript «recommended»), niente regole di solo stile.
 */
import pluginVue from 'eslint-plugin-vue'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'

export default defineConfigWithVueTs(
  { name: 'app/files', files: ['**/*.{ts,mts,vue}'] },
  { name: 'app/ignores', ignores: ['dist/**', 'dev-dist/**', 'node_modules/**', '2026/**', 'docs/**', '.vercel/**'] },
  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,
  {
    name: 'app/rules',
    rules: {
      // Nomi dei componenti di pagina e layout di una sola parola (es. «App»): voluti.
      'vue/multi-word-component-names': 'off',
      // Variabili non usate: le segnala già TypeScript (noUnusedLocals); qui solo «_» per ignorarle.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
    },
  },
  {
    // Nei test i finti server leggono JSON senza tipi: `any` lì è accettabile.
    name: 'app/tests',
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
