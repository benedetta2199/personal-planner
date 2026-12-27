import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Su Vercel le funzioni girano in Node puro, che non inventa un export predefinito per i pacchetti ESM
 * che non ce l'hanno (Vite e Vitest sì: per questo l'errore si vede solo dopo il deploy, come HTTP 500).
 * Qui ogni `import x from 'pacchetto'` del codice server e degli script viene provato con Node vero.
 */
const root = join(__dirname, '..')
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => ext.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => join(dir, f))

const sources = [...files('server', /\.ts$/), ...files('api', /\.ts$/), ...files('scripts', /\.mjs$/)]
const defaultImports = new Map<string, string>()
for (const file of sources) {
  const text = readFileSync(join(root, file), 'utf8')
  for (const m of text.matchAll(/^import\s+(?!type\b)[A-Za-z_$][\w$]*\s*(?:,\s*\{[^}]*\})?\s+from\s+'([^'./][^']*)'/gm)) {
    if (!m[1].startsWith('node:')) defaultImports.set(m[1], file)
  }
}

describe('import predefiniti dei pacchetti (come su Vercel)', () => {
  it('trova i file da controllare', () => {
    expect(sources.some((f) => f.endsWith('notifications.ts'))).toBe(true)
  })

  it.each([...defaultImports])('%s ha un export predefinito (usato in %s)', (pkg) => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pkg)}); process.stdout.write(String('default' in m))`], {
      cwd: root,
      encoding: 'utf8',
    })
    expect(out, `«import x from '${pkg}'» fallisce in Node: usa «import * as x» o gli export con nome`).toBe('true')
  })
})
