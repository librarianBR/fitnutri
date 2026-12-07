const PATHS = {
  day: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3c-2 1-3 4-3 7v3h3M17 3v18"/>',
  food: '<path d="M12 7c-2-2-7-2-8 3-1 6 4 11 6 11 1 0 1-.6 2-.6s1 .6 2 .6c2 0 7-5 6-11-1-5-6-5-8-3zM12 7c0-2 1-4 3-5"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.500 4.400 1.100 6.200L12 17.300 6.400 20.200l1.100-6.200L3 9.600l6.200-.9z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  scan: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M14 9v6M16.500 9v6"/>',
  body: '<circle cx="12" cy="5" r="2.500"/><path d="M5 10c4 1.500 10 1.500 14 0M12 11v5M12 16l-3 6M12 16l3 6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  save: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',
};
export const icon = (name) => `<svg class="ico ico-${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
