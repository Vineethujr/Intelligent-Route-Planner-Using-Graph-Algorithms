/**
 * Clean Responsive SVG Chart Builders
 * - Pareto Frontier Scatter Plot (Time vs Cost, bubble color = CO2e)
 * - Benchmark Grouped Bar Charts (Dijkstra vs A* states & runtime ms)
 */

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

function ecoColor(co2, minCo2, maxCo2) {
  const span = Math.max(1, maxCo2 - minCo2);
  const t = Math.max(0, Math.min(1, (co2 - minCo2) / span));
  // Emerald (#059669) -> Amber (#d97706) -> Rose (#e11d48)
  const r = Math.round(t < 0.5 ? 5 + t * 2 * (217 - 5) : 217 + (t - 0.5) * 2 * (225 - 217));
  const g = Math.round(t < 0.5 ? 150 + t * 2 * (119 - 150) : 119 + (t - 0.5) * 2 * (29 - 119));
  const b = Math.round(t < 0.5 ? 105 + t * 2 * (6 - 105) : 6 + (t - 0.5) * 2 * (72 - 6));
  return `rgb(${r}, ${g}, ${b})`;
}

export function renderParetoChart(container, paretoData, selectedId, onSelect) {
  const { routes, dominatedSamples } = paretoData;
  if (!routes || routes.length === 0) {
    container.innerHTML = '<p class="helper-text">No feasible Pareto routes found under the active constraints.</p>';
    return;
  }

  const W = 680;
  const H = 380;
  const pad = { top: 28, right: 32, bottom: 52, left: 64 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const allPts = [
    ...routes.map((r) => ({ time: r.totalTimeMin, cost: r.totalCost, co2: r.co2Grams })),
    ...dominatedSamples.slice(0, 24),
  ];

  const minTime = Math.max(0, Math.min(...allPts.map((p) => p.time)) * 0.9);
  const maxTime = Math.max(minTime + 1, Math.max(...allPts.map((p) => p.time)) * 1.08);
  const minCost = Math.max(0, Math.min(...allPts.map((p) => p.cost)) * 0.85);
  const maxCost = Math.max(minCost + 1, Math.max(...allPts.map((p) => p.cost)) * 1.12);

  const co2Vals = routes.map((r) => r.co2Grams);
  const minCo2 = Math.min(...co2Vals);
  const maxCo2 = Math.max(...co2Vals);

  const sx = (t) => pad.left + ((t - minTime) / (maxTime - minTime)) * plotW;
  const sy = (c) => pad.top + plotH - ((c - minCost) / (maxCost - minCost)) * plotH;

  // Axis ticks
  const ticks = 5;
  let gridLines = '';
  for (let i = 0; i <= ticks; i += 1) {
    const tv = minTime + (i / ticks) * (maxTime - minTime);
    const x = sx(tv);
    gridLines += `
      <line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${x}" y="${pad.top + plotH + 18}" text-anchor="middle" fill="var(--ink-muted)" font-size="11" font-family="var(--font-mono)">${tv.toFixed(1)}m</text>`;

    const cv = minCost + (i / ticks) * (maxCost - minCost);
    const y = sy(cv);
    gridLines += `
      <line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" fill="var(--ink-muted)" font-size="11" font-family="var(--font-mono)">$${cv.toFixed(2)}</text>`;
  }

  // Frontier connecting polyline (sorted by time)
  const sorted = [...routes].sort((a, b) => a.totalTimeMin - b.totalTimeMin);
  const linePath = sorted.map((r, i) => `${i === 0 ? 'M' : 'L'}${sx(r.totalTimeMin).toFixed(1)},${sy(r.totalCost).toFixed(1)}`).join(' ');

  const domDots = dominatedSamples.slice(0, 24).map((d) => `
    <circle cx="${sx(d.time).toFixed(1)}" cy="${sy(d.cost).toFixed(1)}" r="4.5" fill="var(--ink-subtle)" opacity="0.32">
      <title>Dominated sample: ${d.time.toFixed(1)} min, $${d.cost.toFixed(2)}, ${d.eco.toFixed(0)} g CO₂</title>
    </circle>
  `).join('');

  const paretoDots = sorted.map((r) => {
    const cx = sx(r.totalTimeMin);
    const cy = sy(r.totalCost);
    const color = ecoColor(r.co2Grams, minCo2, maxCo2);
    const isSel = r.id === selectedId;
    const rad = isSel ? 12 : 9;
    return `
      <g class="pareto-dot-group" data-pareto-id="${escapeHtml(r.id)}" style="cursor:pointer">
        ${isSel ? `<circle cx="${cx}" cy="${cy}" r="17" fill="${color}" opacity="0.24" />` : ''}
        <circle cx="${cx}" cy="${cy}" r="${rad}" fill="${color}" stroke="#ffffff" stroke-width="2.2">
          <title>#${r.rank} ${escapeHtml(r.tags.join(' / '))}: ${r.totalTimeMin.toFixed(1)} min · $${r.totalCost.toFixed(2)} · ${r.co2Grams.toFixed(0)} g CO₂</title>
        </circle>
        <text x="${cx}" y="${cy + 3.5}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="800">${r.rank}</text>
      </g>`;
  }).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pareto frontier plotting travel time in minutes versus monetary cost in dollars, colored by CO2 emissions">
      ${gridLines}
      <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="var(--border-strong)" stroke-width="1.5" />
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="var(--border-strong)" stroke-width="1.5" />
      <path d="${linePath}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="6 4" opacity="0.85" />
      ${domDots}
      ${paretoDots}
      <text x="${pad.left + plotW / 2}" y="${H - 10}" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="600">Travel Time (min) — lower is better ←</text>
      <text transform="rotate(-90)" x="${-(pad.top + plotH / 2)}" y="18" text-anchor="middle" fill="var(--ink)" font-size="12" font-weight="600">Monetary Cost ($) — lower is better ←</text>
      <g transform="translate(${pad.left + plotW - 195}, ${pad.top + 4})">
        <rect x="0" y="0" width="190" height="44" rx="6" fill="var(--bg-surface)" stroke="var(--border)" />
        <circle cx="14" cy="14" r="5" fill="#059669" />
        <text x="24" y="18" fill="var(--ink-muted)" font-size="10.5">Low CO₂ (${Math.round(minCo2)}g)</text>
        <circle cx="114" cy="14" r="5" fill="#e11d48" />
        <text x="124" y="18" fill="var(--ink-muted)" font-size="10.5">High (${Math.round(maxCo2)}g)</text>
        <circle cx="14" cy="31" r="4" fill="var(--ink-subtle)" opacity="0.4" />
        <text x="24" y="35" fill="var(--ink-muted)" font-size="10.5">Dominated path samples</text>
      </g>
    </svg>`;

  container.querySelectorAll('.pareto-dot-group').forEach((g) => {
    g.addEventListener('click', () => {
      const id = g.getAttribute('data-pareto-id');
      onSelect?.(id);
    });
  });
}

function buildGroupedBarSvg(title, rows, keyD, keyA, unitSuffix) {
  const W = 480;
  const H = 240;
  const pad = { top: 24, right: 20, bottom: 48, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxVal = Math.max(1, ...rows.flatMap((r) => [r[keyD], r[keyA]])) * 1.15;
  const groupW = plotW / Math.max(1, rows.length);
  const barW = Math.min(24, groupW * 0.34);

  let bars = '';
  rows.forEach((r, idx) => {
    const cx = pad.left + idx * groupW + groupW / 2;
    const hD = (r[keyD] / maxVal) * plotH;
    const hA = (r[keyA] / maxVal) * plotH;
    const yD = pad.top + plotH - hD;
    const yA = pad.top + plotH - hA;
    bars += `
      <rect x="${cx - barW - 2}" y="${yD}" width="${barW}" height="${Math.max(1, hD)}" rx="3" fill="#64748b">
        <title>Dijkstra (${escapeHtml(r.label)}): ${r[keyD]}${unitSuffix}</title>
      </rect>
      <rect x="${cx + 2}" y="${yA}" width="${barW}" height="${Math.max(1, hA)}" rx="3" fill="#2563eb">
        <title>A* (${escapeHtml(r.label)}): ${r[keyA]}${unitSuffix}</title>
      </rect>
      <text x="${cx}" y="${pad.top + plotH + 16}" text-anchor="middle" fill="var(--ink-muted)" font-size="10">${escapeHtml(r.shortLabel)}</text>
      <text x="${cx}" y="${pad.top + plotH + 29}" text-anchor="middle" fill="var(--ink-subtle)" font-size="9">${escapeHtml(r.subLabel || '')}</text>`;
  });

  let yTicks = '';
  for (let i = 0; i <= 4; i += 1) {
    const val = (i / 4) * maxVal;
    const y = pad.top + plotH - (i / 4) * plotH;
    const txt = val >= 100 ? Math.round(val) : val.toFixed(1);
    yTicks += `
      <line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${pad.left - 7}" y="${y + 3.5}" text-anchor="end" fill="var(--ink-muted)" font-size="10" font-family="var(--font-mono)">${txt}</text>`;
  }

  return `
    <div class="bench-chart-panel">
      <h3>${escapeHtml(title)}</h3>
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escapeHtml(title)}">
        ${yTicks}
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="var(--border-strong)" />
        ${bars}
        <g transform="translate(${pad.left}, 4)">
          <rect x="0" y="0" width="10" height="10" rx="2" fill="#64748b" />
          <text x="14" y="9" fill="var(--ink-muted)" font-size="10.5">Dijkstra</text>
          <rect x="68" y="0" width="10" height="10" rx="2" fill="#2563eb" />
          <text x="82" y="9" fill="var(--ink-muted)" font-size="10.5">A* Search</text>
        </g>
      </svg>
    </div>`;
}

export function renderBenchmarkCharts(container, results) {
  if (!results.length) {
    container.innerHTML = '';
    return;
  }
  const rows = results.slice(-8).map((r) => ({
    label: `${r.gridLabel} ${r.objective}`,
    shortLabel: r.objective,
    subLabel: r.gridLabel,
    dStates: r.dijkstraStates,
    aStates: r.astarStates,
    dMs: Number(r.dijkstraMs.toFixed(2)),
    aMs: Number(r.astarMs.toFixed(2)),
  }));

  container.innerHTML =
    buildGroupedBarSvg('States Explored (Lower = Better)', rows, 'dStates', 'aStates', '') +
    buildGroupedBarSvg('Mean Runtime in ms (Lower = Better)', rows, 'dMs', 'aMs', ' ms');
}
