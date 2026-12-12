<script setup lang="ts">
import UiTabNav from '@/core/ui/UiTabNav.vue'
import { manageTabs } from '../../routes'
</script>

<template>
  <div class="ml">
    <UiTabNav variant="secondary" :tabs="manageTabs" label="Sezioni di gestione" />
    <RouterView />
  </div>
</template>

<style scoped>
.ml { display: flex; flex-direction: column; gap: 18px; }
</style>
