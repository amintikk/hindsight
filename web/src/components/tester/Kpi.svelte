<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';

  let { label, value, format, sub = '', tone = '' }: { label: string; value: number | null; format: (v: number) => string; sub?: string; tone?: string } = $props();
  const t = new Tween(0, { duration: 700, easing: cubicOut });
  $effect(() => { if (value != null && Number.isFinite(value)) t.target = value; });
</script>

<div class="kpi">
  <span class="label">{label}</span>
  <span class="val num {tone}">{value == null || !Number.isFinite(value) ? '—' : format(t.current)}</span>
  {#if sub}<span class="sub num">{sub}</span>{/if}
</div>

<style>
  .kpi :global(.label) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kpi { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border-radius: 14px; background: var(--surface-2); min-width: 0; }
  .val { font-size: 19px; font-weight: 650; letter-spacing: -0.025em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 11.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
