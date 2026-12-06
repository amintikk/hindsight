<script lang="ts">
  let { src, label, size = 22 }: { src?: string; label: string; size?: number } = $props();
  let failed = $state(false);
  const hue = $derived([...label].reduce((a, c) => a + c.charCodeAt(0), 0) % 360);
</script>

{#if src && !failed}
  <img {src} alt="" width={size} height={size} style="width:{size}px;height:{size}px" loading="lazy" onerror={() => (failed = true)} />
{:else}
  <span class="fallback" style="width:{size}px;height:{size}px;font-size:{size * 0.42}px;background:hsl({hue} 55% 50% / .18);color:hsl({hue} 70% 62%)">{label.slice(0, 2)}</span>
{/if}

<style>
  img { border-radius: 50%; display: block; flex: none; }
  .fallback { display: inline-grid; place-items: center; border-radius: 50%; font-weight: 700; flex: none; letter-spacing: -0.02em; }
</style>
