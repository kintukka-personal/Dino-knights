// The campaign star: ten bevelled facets, so it catches light at any size without a gradient or an image.
const points = (outer: number, inner: number): [number, number][] =>
  Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return [12 + Math.cos(a) * r, 12.8 + Math.sin(a) * r];
  });
const at = ([x, y]: [number, number]): string => `${x.toFixed(2)},${y.toFixed(2)}`;
const RIM = points(11.6, 5.2);
const outline = RIM.map(at).join(' ');
const facets = RIM.map((p, i) => `<polygon class="${i % 2 === 0 ? 'hi' : 'lo'}" points="12,12.8 ${at(p)} ${at(RIM[(i + 1) % 10] as [number, number])}"/>`).join('');

export function starSvg(lit: boolean): string {
  return `<svg class="dk-star ${lit ? 'is-lit' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${lit ? facets : ''}<polygon class="rim" points="${outline}"/></svg>`;
}

/** One decorative star. Give the element around it the words. */
export function starEl(lit = true): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = 'dk-star-wrap';
  s.innerHTML = starSvg(lit);
  return s;
}
