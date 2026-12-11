/* Tiny dependency-free SVG column charts with hover tooltips and a table view. */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= v);
}

const shortNum = n => Math.abs(n) >= 100000 ? (n / 100000).toFixed(1) + 'L'
  : Math.abs(n) >= 1000 ? (n / 1000).toFixed(Math.abs(n) % 1000 ? 1 : 0) + 'k' : String(Math.round(n));

/* data: [{label, <key>:number}], series: [{key,name,color}] ; negative values are supported */
function columnChart({ data, series, unit = '', title = '', width = 560, height = 250 }) {
  if (!data.length) return '<p class="muted">No data yet.</p>';
  const L = 46, R = 8, T = 10, B = 26, w = width - L - R, h = height - T - B;
  const all = data.flatMap(d => series.map(s => d[s.key] ?? 0));
  const max = Math.max(...all, 0), min = Math.min(...all, 0);
  const step = niceMax((max - min) / 4);                 // round gridline spacing, zero always on a line
  const hi = Math.ceil(max / step) * step || step, lo = Math.floor(min / step) * step;
  const y = v => T + h * (hi - v) / (hi - lo);
  const slot = w / data.length, gap = 2;
  const bw = Math.min(22, (slot * 0.72 - gap * (series.length - 1)) / series.length);
  let out = '';
  for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
    const v = lo + step * i;
    out += `<line class="grid-line" x1="${L}" x2="${width - R}" y1="${y(v)}" y2="${y(v)}"/>
            <text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${shortNum(v)}</text>`;
  }
  const every = Math.ceil(data.length / 13);
  data.forEach((d, i) => {
    const x0 = L + slot * i + (slot - bw * series.length - gap * (series.length - 1)) / 2;
    series.forEach((s, j) => {
      const v = d[s.key] ?? 0, x = x0 + j * (bw + gap), z = y(0), top = y(v);
      const len = Math.abs(z - top), r = Math.min(4, len, bw / 2), dir = v >= 0 ? 1 : -1;
      out += `<path fill="${s.color}" d="M${x} ${z}V${top + dir * r}Q${x} ${top} ${x + r} ${top}H${x + bw - r}Q${x + bw} ${top} ${x + bw} ${top + dir * r}V${z}Z"/>`;
    });
    if (i % every === 0) out += `<text x="${L + slot * (i + .5)}" y="${height - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    const tip = d.label + '\n' + series.map(s => `${s.name}: ${Math.round(d[s.key] ?? 0).toLocaleString('en-IN')} ${unit}`).join('\n');
    out += `<rect class="hit" tabindex="0" x="${L + slot * i}" y="${T}" width="${slot}" height="${h}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"/>`;
  });
  out += `<line class="axis" x1="${L}" x2="${width - R}" y1="${y(0)}" y2="${y(0)}"/>`;
  const legend = series.length > 1
    ? `<div class="legend">${series.map(s => `<span style="--c:${s.color}">${esc(s.name)}</span>`).join('')}</div>` : '';
  const table = `<details><summary>View as table</summary><div class="scroll"><table><tr><th>Period</th>${series.map(s => `<th>${esc(s.name)} (${esc(unit)})</th>`).join('')}</tr>
    ${data.map(d => `<tr><td>${esc(d.label)}</td>${series.map(s => `<td>${Math.round(d[s.key] ?? 0).toLocaleString('en-IN')}</td>`).join('')}</tr>`).join('')}</table></div></details>`;
  return `${legend}<svg class="chart" viewBox="0 0 ${width} ${height}" role="group" aria-label="${esc(title)}">${out}</svg>${table}`;
}

(() => {
  const show = (el, x, y) => {
    const tip = document.getElementById('tip');
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    tip.style.left = Math.min(x + 14, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.max(8, y - tip.offsetHeight - 10) + 'px';
  };
  const hide = () => { document.getElementById('tip').hidden = true; };
  document.addEventListener('pointermove', e => e.target.dataset?.tip ? show(e.target, e.clientX, e.clientY) : hide());
  document.addEventListener('focusin', e => {
    if (e.target.dataset?.tip) { const r = e.target.getBoundingClientRect(); show(e.target, r.left, r.top + 30); }
  });
  document.addEventListener('focusout', hide);
  addEventListener('scroll', hide, { passive: true });
})();
