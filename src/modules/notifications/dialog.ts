import { ref } from 'vue'

/** Finestra «Notifiche»: si apre dalla barra laterale e dal menu «Altro» su mobile. */
export const notifyDialogOpen = ref(false)
export const openNotifyDialog = () => (notifyDialogOpen.value = true)
