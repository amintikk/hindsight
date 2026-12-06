<script lang="ts">
  let { data, width = 96, height = 30 }: { data: number[]; width?: number; height?: number } = $props();
  const path = $derived.by(() => {
    if (!data || data.length < 2) return '';
    const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
    return data.map((v, i) => `${i ? 'L' : 'M'}${((i / (data.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`).join('');
  });
  const up = $derived(data && data.length > 1 ? data[data.length - 1] >= data[0] : true);
</script>

<svg {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true">
  {#if path}
    <path d={path} fill="none" stroke={up ? 'var(--up)' : 'var(--down)'} stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" />
  {:else}
    <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="var(--hairline-strong)" stroke-dasharray="3 3" />
  {/if}
</svg>
