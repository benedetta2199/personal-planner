// Genera le chiavi per le notifiche push (Web Push / VAPID) e il segreto degli invii programmati.
//
// Uso: npm run push:keys
// Le righe stampate vanno in .env.local e nelle variabili d'ambiente su Vercel; CRON_SECRET va
// anche nel Vault di Supabase (vedi supabase/migrations/20261222120000_notifiche_push.sql).
// Rigenerare le chiavi VAPID obbliga a riattivare le notifiche su ogni dispositivo.
import { randomBytes } from 'node:crypto'
import * as webpush from 'web-push'

const { publicKey, privateKey } = webpush.generateVAPIDKeys()
console.log('Aggiungi queste righe a .env.local e alle variabili d’ambiente su Vercel:\n')
console.log(`VAPID_PUBLIC_KEY=${publicKey}`)
console.log(`VAPID_PRIVATE_KEY=${privateKey}`)
console.log(`CRON_SECRET=${randomBytes(32).toString('hex')}\n`)
