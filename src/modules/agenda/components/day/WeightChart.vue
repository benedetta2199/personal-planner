<script setup lang="ts">
/** Andamento del peso: una linea sui giorni del periodo, i giorni senza pesata sono saltati (linea continua). */
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { baseOptions, useChartTheme } from '@/core/charts/useChartTheme'
import { fmtDayMonth, type IsoDay } from '@/core/utils/dates'
import { fmtWeight } from '../../domain/daylog'

const props = defineProps<{ days: IsoDay[]; values: (number | null)[] }>()
const theme = useChartTheme()

const data = computed(() => {
  const c = theme.value.color('--series-5')
  return {
    labels: props.days.map(fmtDayMonth),
    datasets: [
      {
        label: 'Peso',
        data: props.values,
        borderColor: c,
        backgroundColor: c,
        borderWidth: 2,
        pointRadius: props.days.length > 40 ? 0 : 3,
        pointHoverRadius: 5,
        spanGaps: true,
        tension: 0.25,
      },
    ],
  }
})

const options = computed(() => {
  const base = baseOptions(theme.value, (v) => fmtWeight(v, false))
  return {
    ...base,
    // Niente zero sull'asse: le variazioni di peso sono piccole rispetto al valore.
    scales: { x: base.scales.x, y: { ...base.scales.y, beginAtZero: false, grace: 1 } },
    plugins: {
      ...base.plugins,
      legend: { display: false },
      tooltip: {
        ...base.plugins.tooltip,
        callbacks: { label: (ctx: { parsed: { y: number | null } }) => (ctx.parsed.y === null ? ' —' : ` Peso: ${fmtWeight(ctx.parsed.y)}`) },
      },
    },
  }
})
</script>

<template>
  <div class="wc"><Line :data="data" :options="options" aria-label="Andamento del peso" role="img" /></div>
</template>

<style scoped>
.wc { height: 200px; position: relative; }
</style>
