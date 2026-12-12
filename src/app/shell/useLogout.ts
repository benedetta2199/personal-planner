import { useRouter } from 'vue-router'
import { useAuthStore } from '../auth/authStore'

/** Esce (elimina il token da questo dispositivo) e torna alla pagina di login. */
export function useLogout() {
  const auth = useAuthStore()
  const router = useRouter()
  return async () => {
    auth.logout()
    await router.replace({ name: 'login' })
  }
}
