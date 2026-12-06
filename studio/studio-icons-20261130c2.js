const symbols = {
  aperture: '<circle cx="12" cy="12" r="9"/><path d="m14.3 3.3 3.2 5.5M20.7 9.3h-6.4M18.4 18.4l-3.2-5.6M9.7 20.7l-3.2-5.5M3.3 14.7h6.4M5.6 5.6l3.2 5.6"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  ray: '<path d="M3 5h6l6 7h6M3 12h18M3 19h6l6-7M9 3v18"/>',
  spark: '<path d="M12 2.5 14.6 9.4 21.5 12l-6.9 2.6-2.6 6.9-2.6-6.9L2.5 12l6.9-2.6L12 2.5Z"/>',
  chart: '<path d="M4 4v16h16M7 14l4-5 4 4 5-6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  book: '<path d="M12 6.5C9 4 5.7 4 3 5v14c3-.9 6.5-.9 9 1 2.5-1.9 6-1.9 9-1V5c-2.7-1-6-1-9 1.5Zm0 0V20"/>',
  file: '<path d="M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6"/>',
  export: '<path d="M12 3v12m-4-4 4 4 4-4M5 15v5h14v-5"/>',
  pin: '<path d="m8 3 8 2-2 5 2 5-5-1-4 3 1-5-3-3 5-1 2-5m-5 13-3 5"/>',
  search: '<circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 4 4"/>',
  arrow: '<path d="M6 18 18 6M9 6h9v9"/>',
  history: '<path d="M3 12a9 9 0 1 1 2.7 6.4M3 7v5h5m4-5v5l3 2"/>',
  compare: '<path d="M4 4h6v16H4V4Zm10 0h6v16h-6V4Z"/>',
  tune: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="17" r="2" fill="white"/>',
  check: '<path d="m5 12 4 4 10-10"/>'
};

export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (symbols[name] || symbols.aperture) + '</svg>';
}
