<script setup lang="ts">
/** Un solo indicatore del sonno per giorno (ore o punteggio): barre, nessun doppio asse. */
import { computed } from 'vue'
import { Bar } from 'vue-chartjs'
import { baseOptions, useChartTheme } from '@/core/charts/useChartTheme'
import { fmtDayMonth, type IsoDay } from '@/core/utils/dates'

const props = defineProps<{ days: IsoDay[]; values: (number | null)[]; color: string; format: (v: number) => string; max?: number; label: string }>()
const theme = useChartTheme()

const data = computed(() => ({
  labels: props.days.map(fmtDayMonth),
  datasets: [
    {
      label: props.label,
      data: props.values,
      backgroundColor: theme.value.color(props.color),
      borderColor: theme.value.surface,
      borderWidth: { top: 2 },
      borderSkipped: 'start' as const,
      borderRadius: 4,
      maxBarThickness: 18,
      categoryPercentage: 0.8,
      barPercentage: 0.9,
    },
  ],
}))

const options = computed(() => {
  const base = baseOptions(theme.value, props.format)
  return {
    ...base,
    scales: { x: base.scales.x, y: { ...base.scales.y, beginAtZero: true, suggestedMax: props.max } },
    plugins: {
      ...base.plugins,
      legend: { display: false },
      tooltip: {
        ...base.plugins.tooltip,
        callbacks: { label: (ctx: { parsed: { y: number | null } }) => (ctx.parsed.y === null ? ' —' : ` ${props.label}: ${props.format(ctx.parsed.y)}`) },
      },
    },
  }
})
</script>

<template>
  <div class="sc"><Bar :data="data" :options="options" :aria-label="label" role="img" /></div>
</template>

<style scoped>
.sc { height: 180px; position: relative; }
</style>
