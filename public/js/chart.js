// Petit graphique en barres SVG, sans bibliothèque.

const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

/**
 * @param {{label: string, sub?: string, value: number, color?: string}[]} bars
 * @param {{title: string, desc: string}} a11y
 */
export function barChart(bars, { title, desc }) {
  const barW = 22;
  const gap = 6;
  const left = 34;
  const top = 12;
  const plotH = 140;
  const width = left + bars.length * (barW + gap) + 4;
  const height = top + plotH + 38;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const id = `c${Math.random().toString(36).slice(2, 8)}`;

  const svg = svgEl('svg', {
    class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-labelledby': `${id}-t ${id}-d`, 'shape-rendering': 'crispEdges'
  });
  svg.append(svgEl('title', { id: `${id}-t` }, title), svgEl('desc', { id: `${id}-d` }, desc));

  const axis = { fill: '#475a66', 'font-size': '10', 'font-family': 'system-ui, sans-serif' };
  svg.append(
    svgEl('line', { x1: left - 4, x2: width, y1: top + plotH, y2: top + plotH, stroke: '#0f2430', 'stroke-width': 2 }),
    svgEl('text', { ...axis, x: left - 8, y: top + 8, 'text-anchor': 'end' }, String(max)),
    svgEl('text', { ...axis, x: left - 8, y: top + plotH, 'text-anchor': 'end' }, '0')
  );

  bars.forEach((b, i) => {
    const x = left + i * (barW + gap);
    const h = Math.round((b.value / max) * plotH);
    if (h > 0) {
      svg.append(svgEl('rect', {
        x, y: top + plotH - h, width: barW, height: h,
        fill: b.color || '#145b85', stroke: '#0f2430', 'stroke-width': 2
      }));
    }
    svg.append(svgEl('text', { ...axis, x: x + barW / 2, y: top + plotH + 14, 'text-anchor': 'middle' }, b.label));
    if (b.sub) svg.append(svgEl('text', { ...axis, x: x + barW / 2, y: top + plotH + 28, 'text-anchor': 'middle' }, b.sub));
  });
  return svg;
}

export function table(headers, rows, numeric = []) {
  const t = document.createElement('table');
  const head = t.createTHead().insertRow();
  headers.forEach((h, i) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = h;
    if (numeric.includes(i)) th.className = 'num';
    head.append(th);
  });
  const body = t.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    r.forEach((v, i) => {
      const td = tr.insertCell();
      td.textContent = v;
      if (numeric.includes(i)) td.className = 'num';
    });
  }
  return t;
}
