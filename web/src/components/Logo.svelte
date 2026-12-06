<script lang="ts">
  let { size = 26 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
  <rect width="64" height="64" rx="12" fill="#141413" />
  <rect x="13" y="13" width="8" height="38" fill="#ece8de" />
  <rect x="43" y="13" width="8" height="38" fill="#ece8de" />
  <path d="M10 42 L26 30 L35 36 L54 21" fill="none" stroke="#141413" stroke-width="12" />
  <path d="M10 42 L26 30 L35 36 L54 21" fill="none" stroke="#8b7dff" stroke-width="6" />
</svg>
