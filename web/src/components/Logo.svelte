<script lang="ts">
  let { size = 26 }: { size?: number } = $props();
  const id = Math.random().toString(36).slice(2, 8);
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
  <defs>
    <linearGradient id="bg-{id}" x1="8" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7B6CFF" /><stop offset="0.55" stop-color="#4F5BFF" /><stop offset="1" stop-color="#0A84FF" />
    </linearGradient>
    <linearGradient id="sh-{id}" x1="32" y1="0" x2="32" y2="40" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff" stop-opacity=".22" /><stop offset="1" stop-color="#fff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#bg-{id})" />
  <rect width="64" height="64" rx="15" fill="url(#sh-{id})" />
  <rect x="15" y="35" width="8" height="15" rx="4" fill="#fff" fill-opacity=".55" />
  <rect x="28" y="28" width="8" height="22" rx="4" fill="#fff" fill-opacity=".78" />
  <rect x="41" y="21" width="8" height="29" rx="4" fill="#fff" />
  <path d="M47 14.5C40 8.6 27.6 8.4 19.6 16.2" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" />
  <path d="M18.3 9.6l.6 7.5 7.4-.9" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
</svg>
