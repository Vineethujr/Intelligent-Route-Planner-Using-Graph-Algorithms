import { DEFAULT_CONSTRAINTS, VEHICLE_PROFILES } from '../core/graph.js';
import {
  OBJECTIVE_META,
  compareAlgorithms,
  compareAllObjectives,
  paretoSearch,
} from '../core/algorithms.js';
import {
  createMetroGridNetwork,
  applyTrafficScenario,
  randomizeTraffic,
} from '../data/cityNetwork.js';
import { generateGridNetwork } from '../data/networkGenerator.js';
import { MapRenderer } from './mapRenderer.js';
import { renderParetoChart, renderBenchmarkCharts } from './charts.js';

const TURN_ICONS = {
  depart: 'A',
  arrive: 'B',
  straight: '↑',
  slight_right: '↗',
  slight_left: '↖',
  right: '↱',
  left: '↰',
  u_turn: '↺',
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

function formatTime(min) {
  if (!Number.isFinite(min)) return '--';
  const totalSec = Math.round(min * 60);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatMoney(v) {
  if (!Number.isFinite(v)) return '--';
  return `$${v.toFixed(2)}`;
}

// ==================== App State ====================
const network = createMetroGridNetwork();
applyTrafficScenario(network, 'morning_rush');

const state = {
  startId: 'AIR',
  viaId: null,
  goalId: 'TEC',
  clickMode: 'start', // 'start' | 'via' | 'goal'
  objective: 'fastest',
  algorithm: 'astar', // 'astar' | 'dijkstra' | 'compare'
  constraints: {
    ...DEFAULT_CONSTRAINTS,
    weights: { ...DEFAULT_CONSTRAINTS.weights },
  },
  selectedEdgeId: null,
  activeComparison: null,
  allObjectives: [],
  paretoData: null,
  selectedParetoId: null,
  paretoPreviewRoute: null,
  // Trace playback
  traceIndex: 0,
  isPlaying: false,
  playTimer: null,
  revealAnimFrame: null,
  traceVisible: false,
  activeView: 'planner',
};

// ==================== DOM Elements ====================
const $ = (id) => document.getElementById(id);

const els = {
  tabBtns: [...document.querySelectorAll('.tab-btn')],
  panels: {
    planner: $('panel-planner'),
    pareto: $('panel-pareto'),
    benchmark: $('panel-benchmark'),
  },
  scenarioSelect: $('scenario-select'),
  btnRandomTraffic: $('btn-randomize-traffic'),
  btnThemeToggle: $('btn-theme-toggle'),

  selectStart: $('select-start'),
  selectVia: $('select-via'),
  selectGoal: $('select-goal'),
  btnSwap: $('btn-swap-endpoints'),
  clickModeBtns: [...document.querySelectorAll('[data-click-mode]')],

  objCards: [...document.querySelectorAll('[data-objective]')],
  multiWeightsBox: $('multi-weights-box'),
  wTime: $('w-time'),
  wDist: $('w-distance'),
  wCost: $('w-cost'),
  wEco: $('w-eco'),
  wTimeVal: $('w-time-val'),
  wDistVal: $('w-distance-val'),
  wCostVal: $('w-cost-val'),
  wEcoVal: $('w-eco-val'),

  selectAlgo: $('select-algorithm'),
  vehicleBtns: [...document.querySelectorAll('[data-vehicle]')],
  vehicleDesc: $('vehicle-desc'),

  chkTraffic: $('chk-traffic'),
  chkTurns: $('chk-turns'),
  chkAvoidTolls: $('chk-avoid-tolls'),
  chkAvoidHwys: $('chk-avoid-hwys'),
  chkAvoidUTurns: $('chk-avoid-uturns'),
  btnResetNetwork: $('btn-reset-network'),

  kpiTime: $('kpi-time'),
  kpiTurnSub: $('kpi-turn-sub'),
  kpiDist: $('kpi-dist'),
  kpiTurnsCount: $('kpi-turns-count'),
  kpiCost: $('kpi-cost'),
  kpiTollSub: $('kpi-toll-sub'),
  kpiEcoLabel: $('kpi-eco-label'),
  kpiEco: $('kpi-eco'),
  kpiEcoSub: $('kpi-eco-sub'),

  btnPlay: $('btn-play'),
  btnPlayLabel: $('btn-play-label'),
  btnStep: $('btn-step'),
  btnShowFull: $('btn-show-full'),
  btnClearTrace: $('btn-clear-trace'),
  traceProgress: $('trace-progress'),
  btnZoomIn: $('btn-zoom-in'),
  btnZoomOut: $('btn-zoom-out'),
  btnResetView: $('btn-reset-view'),

  canvas: $('map-canvas'),
  tooltip: $('map-tooltip'),
  routeAlert: $('route-alert'),

  edgeEditor: $('edge-editor'),
  eeName: $('ee-name'),
  eeMeta: $('ee-meta'),
  eeClose: $('ee-close'),
  eeTraffic: $('ee-traffic'),
  eeTrafficVal: $('ee-traffic-val'),
  eeClosed: $('ee-closed'),
  eeToll: $('ee-toll'),
  eeTollCostRow: $('ee-toll-cost-row'),
  eeTollCost: $('ee-toll-cost'),

  objectivesTbody: $('objectives-tbody'),
  optimalBadge: $('optimal-badge'),
  algoMetricsBody: $('algo-metrics-body'),
  dirStepCount: $('dir-step-count'),
  evBanner: $('ev-banner'),
  directionsList: $('directions-list'),

  btnRecomputePareto: $('btn-recompute-pareto'),
  paretoSummaryBar: $('pareto-summary-bar'),
  paretoChart: $('pareto-chart'),
  paretoCards: $('pareto-cards'),

  benchGridSize: $('bench-grid-size'),
  btnRunBench: $('btn-run-bench'),
  benchCharts: $('bench-charts'),
  benchTbody: $('bench-tbody'),
  benchStatus: $('bench-status'),
};

// ==================== Populate Node Selectors ====================
function populateEndpointSelects() {
  const sortedNodes = [...network.nodes.values()].sort((a, b) => a.name.localeCompare(b.name));
  const opts = sortedNodes.map((n) => `<option value="${esc(n.id)}">${esc(n.name)} (${esc(n.id)})</option>`).join('');
  els.selectStart.innerHTML = opts;
  els.selectGoal.innerHTML = opts;
  els.selectVia.innerHTML = `<option value="">None (direct trip)</option>${opts}`;

  els.selectStart.value = state.startId;
  els.selectGoal.value = state.goalId;
  els.selectVia.value = state.viaId || '';
}

// ==================== Map Renderer ====================
const mapRenderer = new MapRenderer(els.canvas, network, {
  onNodeClick(node) {
    if (state.clickMode === 'start') {
      state.startId = node.id;
      if (state.goalId === node.id) state.goalId = 'TEC';
    } else if (state.clickMode === 'via') {
      state.viaId = state.viaId === node.id ? null : node.id;
    } else {
      state.goalId = node.id;
      if (state.startId === node.id) state.startId = 'AIR';
    }
    syncEndpointControls();
    recomputeAll();
  },
  onEdgeClick(edge) {
    openEdgeEditor(edge);
  },
  onBackgroundClick() {
    closeEdgeEditor();
  },
  onHover(hit, pos) {
    if (!hit) {
      els.tooltip.hidden = true;
      return;
    }
    const wrapRect = els.canvas.parentElement.getBoundingClientRect();
    let html = '';
    if (hit.type === 'node') {
      const n = hit.item;
      html = `<strong>${esc(n.name)} (${esc(n.id)})</strong>`
        + `${esc(n.district)} · Elev ${n.elevationM} m`
        + `${n.hasEvCharger ? '<br>EV Fast Charger available' : ''}`
        + `${n.hasTrafficLight ? '<br>Signalized intersection' : '<br>Free-flow interchange'}`;
    } else {
      const e = hit.item;
      const mult = network.getTrafficMultiplier(e.id);
      const closed = network.isEdgeClosed(e.id);
      const toll = network.getEdgeToll(e);
      html = `<strong>${esc(e.roadName)}</strong>`
        + `${esc(e.roadType)} · ${e.distanceKm.toFixed(2)} km · ${e.speedLimitKmh} km/h`
        + (closed ? '<br><span style="color:#ef4444;font-weight:700">CLOSED (click to reopen)</span>'
          : `<br>Traffic: ${mult.toFixed(1)}× · Eco factor: ${e.ecoFactor.toFixed(2)}`)
        + (toll.hasToll ? `<br>Toll: $${toll.tollCost.toFixed(2)}` : '')
        + (e.noTrucks ? '<br>No heavy trucks' : '');
    }
    els.tooltip.innerHTML = html;
    els.tooltip.hidden = false;

    const left = Math.min(wrapRect.width - 230, Math.max(8, pos.x + 14));
    const top = Math.min(wrapRect.height - 95, Math.max(8, pos.y + 14));
    els.tooltip.style.left = `${left}px`;
    els.tooltip.style.top = `${top}px`;
  },
});

function syncEndpointControls() {
  els.selectStart.value = state.startId;
  els.selectGoal.value = state.goalId;
  els.selectVia.value = state.viaId || '';
}

// ==================== Floating Live Edge Editor ====================
function openEdgeEditor(edge) {
  state.selectedEdgeId = edge.id;
  mapRenderer.setState({ selectedEdgeId: edge.id });

  const mult = network.getTrafficMultiplier(edge.id);
  const closed = network.isEdgeClosed(edge.id);
  const toll = network.getEdgeToll(edge);

  els.eeName.textContent = edge.roadName;
  els.eeMeta.textContent = `${edge.roadType} · ${edge.distanceKm.toFixed(2)} km · ${edge.speedLimitKmh} km/h${edge.isOneWay ? ' · 1-way' : ''}`;
  els.eeTraffic.value = String(mult.toFixed(1));
  els.eeTrafficVal.textContent = `${mult.toFixed(1)}×`;
  els.eeClosed.checked = closed;
  els.eeToll.checked = toll.hasToll;
  els.eeTollCostRow.hidden = !toll.hasToll;
  els.eeTollCost.value = (toll.tollCost || 3.0).toFixed(2);
  els.edgeEditor.hidden = false;
}

function closeEdgeEditor() {
  state.selectedEdgeId = null;
  els.edgeEditor.hidden = true;
  mapRenderer.setState({ selectedEdgeId: null });
}

// ==================== Routing Computation & Rendering ====================
function getActivePrimaryRoute() {
  if (state.paretoPreviewRoute) return state.paretoPreviewRoute;
  if (!state.activeComparison) return null;
  return state.algorithm === 'dijkstra'
    ? state.activeComparison.dijkstra
    : state.activeComparison.astar;
}

function getActiveTraceMaxLen() {
  if (!state.activeComparison) return 0;
  const aLen = state.activeComparison.astar.trace?.length || 0;
  const dLen = state.activeComparison.dijkstra.trace?.length || 0;
  if (state.algorithm === 'astar') return aLen;
  if (state.algorithm === 'dijkstra') return dLen;
  return Math.max(aLen, dLen);
}

function setPlayButtonVisual(playing) {
  els.btnPlayLabel.textContent = playing ? 'Pause' : 'Animate';
  const svg = els.btnPlay.querySelector('svg');
  if (svg) {
    svg.innerHTML = playing
      ? '<rect x="4" y="3.5" width="3.6" height="11" rx="0.8"/><rect x="10.4" y="3.5" width="3.6" height="11" rx="0.8"/>'
      : '<path d="M5 3.5l10 5.5-10 5.5V3.5z"/>';
  }
}

function cancelRouteReveal() {
  if (state.revealAnimFrame) {
    cancelAnimationFrame(state.revealAnimFrame);
    state.revealAnimFrame = null;
  }
}

function animateRouteReveal(durationMs = 650) {
  cancelRouteReveal();
  const start = performance.now();
  mapRenderer.setState({ isAnimatingTrace: false, routeRevealProgress: 0 });
  const tick = (now) => {
    const t = Math.min(1, (now - start) / durationMs);
    // Smooth ease-out cubic
    const eased = 1 - Math.pow(1 - t, 3);
    mapRenderer.setState({ routeRevealProgress: eased });
    if (t < 1) {
      state.revealAnimFrame = requestAnimationFrame(tick);
    } else {
      state.revealAnimFrame = null;
    }
  };
  state.revealAnimFrame = requestAnimationFrame(tick);
}

function stopPlayback() {
  state.isPlaying = false;
  if (state.playTimer) {
    clearTimeout(state.playTimer);
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  cancelRouteReveal();
  setPlayButtonVisual(false);
}

function advanceIndexToNextVisualChange(fromIndex, maxLen) {
  const aTrace = state.activeComparison?.astar.trace || [];
  const dTrace = state.activeComparison?.dijkstra.trace || [];
  const seenAEdges = new Set();
  const seenANodes = new Set();
  const seenDEdges = new Set();
  const seenDNodes = new Set();

  for (let i = 0; i < fromIndex; i += 1) {
    if ((state.algorithm === 'astar' || state.algorithm === 'compare') && aTrace[i]) {
      seenANodes.add(aTrace[i].nodeId);
      if (aTrace[i].edgeId) seenAEdges.add(aTrace[i].edgeId);
    }
    if ((state.algorithm === 'dijkstra' || state.algorithm === 'compare') && dTrace[i]) {
      seenDNodes.add(dTrace[i].nodeId);
      if (dTrace[i].edgeId) seenDEdges.add(dTrace[i].edgeId);
    }
  }

  for (let j = fromIndex; j < maxLen; j += 1) {
    let changed = false;
    if ((state.algorithm === 'astar' || state.algorithm === 'compare') && aTrace[j]) {
      if (!seenANodes.has(aTrace[j].nodeId) || (aTrace[j].edgeId && !seenAEdges.has(aTrace[j].edgeId))) {
        changed = true;
      }
    }
    if ((state.algorithm === 'dijkstra' || state.algorithm === 'compare') && dTrace[j]) {
      if (!seenDNodes.has(dTrace[j].nodeId) || (dTrace[j].edgeId && !seenDEdges.has(dTrace[j].edgeId))) {
        changed = true;
      }
    }
    if (changed) return j + 1;
  }
  return maxLen;
}

function updateTraceOverlay(forceComplete = false, deferReveal = false) {
  const maxLen = getActiveTraceMaxLen();
  if (!state.traceVisible || !state.activeComparison) {
    mapRenderer.setState({
      showTraceMode: 'none',
      astarExplored: [],
      dijkstraExplored: [],
      isAnimatingTrace: false,
      routeRevealProgress: 1,
    });
    els.traceProgress.textContent = `0 / ${maxLen}`;
    return;
  }

  const aTrace = state.activeComparison.astar.trace || [];
  const dTrace = state.activeComparison.dijkstra.trace || [];
  const idx = Math.min(state.traceIndex, maxLen);
  const done = forceComplete || idx >= maxLen;

  els.traceProgress.textContent = `${idx} / ${maxLen}`;

  mapRenderer.setState({
    showTraceMode: state.algorithm,
    astarExplored: aTrace.slice(0, idx),
    dijkstraExplored: dTrace.slice(0, idx),
    isAnimatingTrace: !done,
    ...(done && !deferReveal ? { routeRevealProgress: 1 } : {}),
    ...(!done ? { routeRevealProgress: 0 } : {}),
  });
}

function recomputeAll(clearPreview = true) {
  if (clearPreview) {
    state.paretoPreviewRoute = null;
    state.selectedParetoId = null;
  }
  stopPlayback();

  state.activeComparison = compareAlgorithms(
    network,
    state.startId,
    state.viaId,
    state.goalId,
    state.objective,
    state.constraints,
    true,
  );
  state.allObjectives = compareAllObjectives(
    network,
    state.startId,
    state.viaId,
    state.goalId,
    state.constraints,
  );

  // Clamp or reset trace
  const maxLen = getActiveTraceMaxLen();
  state.traceIndex = state.traceVisible ? maxLen : 0;

  const primary = getActivePrimaryRoute();
  const secondary = state.algorithm === 'compare' && !state.paretoPreviewRoute
    ? state.activeComparison.dijkstra
    : null;

  mapRenderer.setState({
    startId: state.startId,
    viaId: state.viaId,
    goalId: state.goalId,
    objective: state.objective,
    activeRoute: primary,
    secondaryRoute: secondary,
    trafficEnabled: state.constraints.trafficEnabled,
    turnPenaltiesEnabled: state.constraints.turnPenaltiesEnabled,
  });

  updateTraceOverlay();
  renderKPIs(primary);
  renderObjectivesTable();
  renderAlgoMetrics();
  renderDirections(primary);

  if (state.activeView === 'pareto') {
    computeAndRenderPareto();
  }
}

function renderKPIs(route) {
  if (!route || !route.found) {
    els.routeAlert.hidden = false;
    els.routeAlert.textContent = route?.error || 'No feasible route found under the current constraints.';
    els.kpiTime.textContent = '--';
    els.kpiTurnSub.textContent = 'Unreachable';
    els.kpiDist.textContent = '--';
    els.kpiTurnsCount.textContent = '--';
    els.kpiCost.textContent = '--';
    els.kpiTollSub.textContent = '--';
    els.kpiEco.textContent = '--';
    els.kpiEcoSub.textContent = '--';
    return;
  }

  els.routeAlert.hidden = true;
  const isEv = state.constraints.vehicleProfile === 'ev';
  els.kpiTime.textContent = formatTime(route.totalTimeMin);
  els.kpiTurnSub.textContent = state.constraints.turnPenaltiesEnabled
    ? `incl. ${Math.round(route.turnPenaltyMin * 60)}s turn delay`
    : 'turn penalties off';

  els.kpiDist.textContent = `${route.totalDistanceKm.toFixed(2)} km`;
  els.kpiTurnsCount.textContent = `${route.turnCount} turn${route.turnCount === 1 ? '' : 's'} · ${route.edges.length} segs`;

  els.kpiCost.textContent = formatMoney(route.totalCost);
  els.kpiTollSub.textContent = route.tollCount > 0
    ? `${formatMoney(route.totalToll)} toll (${route.tollCount}) + ${formatMoney(route.fuelCost)}`
    : `${formatMoney(route.fuelCost)} energy · $0 toll`;

  if (isEv) {
    els.kpiEcoLabel.textContent = 'Energy / CO₂e';
    els.kpiEco.textContent = `${route.energyKwh.toFixed(2)} kWh`;
    els.kpiEcoSub.textContent = `${Math.round(route.co2Grams)} g CO₂e · ${route.evEndSocPct}% SoC left`;
  } else {
    els.kpiEcoLabel.textContent = 'Emissions (CO₂e)';
    els.kpiEco.textContent = `${(route.co2Grams / 1000).toFixed(2)} kg`;
    els.kpiEcoSub.textContent = `${Math.round(route.co2Grams)} g (${Math.round(route.co2Grams / Math.max(0.1, route.totalDistanceKm))} g/km)`;
  }
}

function renderObjectivesTable() {
  const valid = state.allObjectives.filter((o) => o.result.found);
  const minTime = valid.length ? Math.min(...valid.map((o) => o.result.totalTimeMin)) : Infinity;
  const minDist = valid.length ? Math.min(...valid.map((o) => o.result.totalDistanceKm)) : Infinity;
  const minCost = valid.length ? Math.min(...valid.map((o) => o.result.totalCost)) : Infinity;
  const minEco = valid.length ? Math.min(...valid.map((o) => o.result.co2Grams)) : Infinity;

  els.objectivesTbody.innerHTML = state.allObjectives.map(({ objective, meta, result }) => {
    const active = objective === state.objective && !state.paretoPreviewRoute;
    if (!result.found) {
      return `<tr data-row-obj="${objective}" class="${active ? 'active-row' : ''}">
        <td><span class="obj-cell"><span class="obj-dot" style="--c:${meta.color};margin:0"></span>${esc(meta.label)}</span></td>
        <td colspan="7" class="num">No feasible path</td>
      </tr>`;
    }
    const isEv = state.constraints.vehicleProfile === 'ev';
    const fuelCell = isEv ? `${result.energyKwh.toFixed(2)} kWh` : formatMoney(result.fuelCost);
    return `<tr data-row-obj="${objective}" class="${active ? 'active-row' : ''}">
      <td><span class="obj-cell"><span class="obj-dot" style="--c:${meta.color};margin:0"></span>${esc(meta.label)}</span></td>
      <td class="num">${formatTime(result.totalTimeMin)}${Math.abs(result.totalTimeMin - minTime) < 1e-3 ? '<span class="best-pill">BEST</span>' : ''}</td>
      <td class="num">+${Math.round(result.turnPenaltyMin * 60)}s</td>
      <td class="num">${result.totalDistanceKm.toFixed(2)} km${Math.abs(result.totalDistanceKm - minDist) < 1e-3 ? '<span class="best-pill">BEST</span>' : ''}</td>
      <td class="num">${fuelCell}</td>
      <td class="num">${formatMoney(result.totalToll)}</td>
      <td class="num">${formatMoney(result.totalCost)}${Math.abs(result.totalCost - minCost) < 1e-3 ? '<span class="best-pill">BEST</span>' : ''}</td>
      <td class="num">${Math.round(result.co2Grams)} g${Math.abs(result.co2Grams - minEco) < 0.5 ? '<span class="best-pill">BEST</span>' : ''}</td>
    </tr>`;
  }).join('');

  els.objectivesTbody.querySelectorAll('tr[data-row-obj]').forEach((row) => {
    row.addEventListener('click', () => {
      setObjective(row.getAttribute('data-row-obj'));
    });
  });
}

function renderAlgoMetrics() {
  const cmp = state.activeComparison;
  if (!cmp) return;

  els.optimalBadge.textContent = cmp.optimalMatch ? 'Optimal Match' : 'Cost Diff';
  els.optimalBadge.classList.toggle('warn', !cmp.optimalMatch);

  const a = cmp.astar.metrics;
  const d = cmp.dijkstra.metrics;
  const maxStates = Math.max(1, a.exploredStates, d.exploredStates);
  const aPct = Math.round((a.exploredStates / maxStates) * 100);
  const dPct = Math.round((d.exploredStates / maxStates) * 100);

  els.algoMetricsBody.innerHTML = `
    <div class="savings-bar-wrap">
      <div class="bar-line">
        <strong>A* Search</strong>
        <div class="bar-track"><div class="bar-fill astar" style="width:${aPct}%"></div></div>
        <span style="text-align:right;font-family:var(--font-mono)">${a.exploredStates}</span>
      </div>
      <div class="bar-line">
        <span>Dijkstra</span>
        <div class="bar-track"><div class="bar-fill dijkstra" style="width:${dPct}%"></div></div>
        <span style="text-align:right;font-family:var(--font-mono)">${d.exploredStates}</span>
      </div>
      <div class="micro-label" style="display:flex;justify-content:space-between;margin-top:0.15rem">
        <span>Search space pruned by A*</span>
        <strong style="color:var(--accent-ink);font-family:var(--font-mono)">${cmp.statesSavedPct.toFixed(1)}%</strong>
      </div>
    </div>
    <div class="algo-stat-grid">
      <div class="stat-tile"><span>A* Runtime</span><strong>${a.runtimeMs.toFixed(2)} ms</strong></div>
      <div class="stat-tile"><span>Dijkstra Runtime</span><strong>${d.runtimeMs.toFixed(2)} ms</strong></div>
      <div class="stat-tile"><span>Edges Relaxed (A*)</span><strong>${a.relaxedEdges}</strong></div>
      <div class="stat-tile"><span>Heap Ops (A* / D)</span><strong>${a.heapPushes + a.heapPops} / ${d.heapPushes + d.heapPops}</strong></div>
    </div>
  `;
}

function renderDirections(route) {
  if (!route || !route.found) {
    els.dirStepCount.textContent = '0 steps';
    els.evBanner.hidden = true;
    els.directionsList.innerHTML = '<li class="helper-text" style="padding:0.5rem">Adjust road closures or constraints to compute a valid route.</li>';
    return;
  }

  const dirs = route.directions;
  els.dirStepCount.textContent = `${dirs.length} steps`;

  if (state.constraints.vehicleProfile === 'ev') {
    els.evBanner.hidden = false;
    if (route.evLowBattery) {
      els.evBanner.classList.add('warn');
      els.evBanner.textContent = `EV Battery Alert: Route exceeds demo 8.5 kWh budget. Consider passing an EV charger node.`;
    } else if (route.evChargeStops?.length) {
      els.evBanner.classList.remove('warn');
      els.evBanner.textContent = `EV Top-Up Suggested at: ${route.evChargeStops.map((s) => `${s.name} (+${s.addedKwh} kWh)`).join(', ')}.`;
    } else {
      els.evBanner.classList.remove('warn');
      els.evBanner.textContent = `EV Trip OK: Uses ${route.energyKwh.toFixed(2)} kWh · Arrives with ${route.evEndSocPct}% charge.`;
    }
  } else {
    els.evBanner.hidden = true;
  }

  els.directionsList.innerHTML = dirs.map((d) => {
    const icon = TURN_ICONS[d.action] || '•';
    const iconCls = d.action === 'depart' ? 'start' : d.action === 'arrive' ? 'arrive' : '';
    const chips = [];
    if (d.turnPenaltyMin >= 0.08 && state.constraints.turnPenaltiesEnabled) {
      chips.push(`<span class="chip chip-turn">+${Math.round(d.turnPenaltyMin * 60)}s turn</span>`);
    }
    if (d.trafficMult >= 1.5 && state.constraints.trafficEnabled) {
      chips.push(`<span class="chip chip-jam">${d.trafficMult.toFixed(1)}× traffic</span>`);
    }
    if (d.hasToll) {
      chips.push(`<span class="chip chip-toll">Toll ${formatMoney(d.tollCost)}</span>`);
    }
    if (d.evCharger && d.action !== 'depart') {
      chips.push('<span class="chip chip-ev">EV ⚡</span>');
    }

    const detail = d.distanceKm > 0
      ? `${d.distanceKm.toFixed(2)} km · ${formatTime(d.timeMin)} · ${Math.round(d.effectiveSpeedKmh)} km/h`
      : 'Endpoint';

    return `<li class="dir-step" data-edge-id="${esc(d.edgeId || '')}">
      <span class="dir-icon ${iconCls}" aria-hidden="true">${icon}</span>
      <div class="dir-text">
        <div class="dir-title">${esc(d.instruction)}</div>
        <div class="dir-meta">
          <span>${detail}</span>
          ${chips.join('')}
        </div>
      </div>
    </li>`;
  }).join('');

  els.directionsList.querySelectorAll('.dir-step').forEach((li) => {
    const edgeId = li.getAttribute('data-edge-id');
    if (!edgeId) return;
    li.addEventListener('pointerenter', () => mapRenderer.setState({ highlightEdgeId: edgeId }));
    li.addEventListener('pointerleave', () => mapRenderer.setState({ highlightEdgeId: null }));
    li.addEventListener('click', () => {
      const e = network.getEdge(edgeId);
      if (e) openEdgeEditor(e);
    });
  });
}

// ==================== Pareto Lab ====================
function computeAndRenderPareto() {
  state.paretoData = paretoSearch(network, state.startId, state.goalId, state.constraints, {
    maxLabelsPerState: 7,
    maxResults: 12,
    maxExpansions: 4000,
  });

  const { routes, exploredLabels, runtimeMs } = state.paretoData;
  els.paretoSummaryBar.innerHTML = `
    <span class="summary-pill"><strong>${routes.length}</strong> Pareto-optimal routes</span>
    <span class="summary-pill"><strong>${exploredLabels}</strong> labels settled</span>
    <span class="summary-pill"><strong>${runtimeMs.toFixed(2)} ms</strong> runtime</span>
    <span class="summary-pill">${esc(network.getNode(state.startId)?.name)} → ${esc(network.getNode(state.goalId)?.name)}</span>
  `;

  if (!state.selectedParetoId && routes.length) {
    state.selectedParetoId = routes[0].id;
  }

  const selectParetoRoute = (id) => {
    state.selectedParetoId = id;
    const found = state.paretoData.routes.find((r) => r.id === id);
    if (!found) return;
    renderParetoChart(els.paretoChart, state.paretoData, id, selectParetoRoute);
    els.paretoCards.querySelectorAll('.pareto-card').forEach((c) => {
      c.classList.toggle('active', c.getAttribute('data-pareto-id') === id);
    });
  };

  renderParetoChart(els.paretoChart, state.paretoData, state.selectedParetoId, selectParetoRoute);

  els.paretoCards.innerHTML = routes.map((r) => `
    <button type="button" class="pareto-card ${r.id === state.selectedParetoId ? 'active' : ''}" data-pareto-id="${esc(r.id)}">
      <div class="pareto-card-head">
        <strong>#${r.rank} · ${esc(r.tags.join(' / '))}</strong>
        <span class="chip chip-turn">Preview on Map →</span>
      </div>
      <div class="pareto-card-metrics">
        <span>${formatTime(r.totalTimeMin)}</span>
        <span>${r.totalDistanceKm.toFixed(1)} km</span>
        <span>${formatMoney(r.totalCost)}</span>
        <span>${Math.round(r.co2Grams)} g</span>
      </div>
      <div class="pareto-path-line">${esc(r.nodes.join(' → '))}</div>
    </button>
  `).join('');

  els.paretoCards.querySelectorAll('.pareto-card').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-pareto-id');
      const chosen = state.paretoData.routes.find((r) => r.id === id);
      if (!chosen) return;
      state.selectedParetoId = id;
      state.paretoPreviewRoute = {
        found: true,
        algorithm: 'pareto',
        objective: 'multi',
        ...chosen,
      };
      switchView('planner');
      mapRenderer.setState({
        activeRoute: state.paretoPreviewRoute,
        secondaryRoute: null,
        objective: 'multi',
      });
      renderKPIs(state.paretoPreviewRoute);
      renderDirections(state.paretoPreviewRoute);
      renderObjectivesTable();
    });
  });
}

// ==================== Benchmark Studio ====================
function runBenchmark() {
  const mode = els.benchGridSize.value;
  const sizes = mode === 'all' ? [6, 10, 14, 18] : [Number(mode)];
  const objectives = ['fastest', 'shortest', 'cheapest', 'eco'];
  const results = [];

  els.benchStatus.textContent = 'Running...';

  for (const n of sizes) {
    const { network: synth, startId, goalId } = generateGridNetwork(n, n, 42 + n);
    const stats = synth.getStats();
    for (const obj of objectives) {
      // Warm up
      compareAlgorithms(synth, startId, null, goalId, obj, DEFAULT_CONSTRAINTS, false);
      const runs = 3;
      let dMs = 0;
      let aMs = 0;
      let cmp;
      for (let i = 0; i < runs; i += 1) {
        cmp = compareAlgorithms(synth, startId, null, goalId, obj, DEFAULT_CONSTRAINTS, false);
        dMs += cmp.dijkstra.metrics.runtimeMs;
        aMs += cmp.astar.metrics.runtimeMs;
      }
      results.push({
        gridLabel: `${n}×${n}`,
        v: stats.nodes,
        e: stats.directedEdges,
        objective: obj,
        dijkstraStates: cmp.dijkstra.metrics.exploredStates,
        astarStates: cmp.astar.metrics.exploredStates,
        savedPct: cmp.statesSavedPct,
        dijkstraMs: dMs / runs,
        astarMs: aMs / runs,
        astarHeapOps: cmp.astar.metrics.heapPushes + cmp.astar.metrics.heapPops,
        optimalMatch: cmp.optimalMatch,
      });
    }
  }

  renderBenchmarkCharts(els.benchCharts, results);
  els.benchTbody.innerHTML = results.map((r) => `
    <tr>
      <td><strong>${esc(r.gridLabel)}</strong></td>
      <td class="num">${r.v} / ${r.e}</td>
      <td><span class="obj-cell"><span class="obj-dot" style="--c:${OBJECTIVE_META[r.objective].color};margin:0"></span>${esc(OBJECTIVE_META[r.objective].label)}</span></td>
      <td class="num">${r.dijkstraStates}</td>
      <td class="num">${r.astarStates}</td>
      <td class="num"><strong style="color:var(--accent-ink)">${r.savedPct.toFixed(1)}%</strong></td>
      <td class="num">${r.dijkstraMs.toFixed(2)}</td>
      <td class="num">${r.astarMs.toFixed(2)}</td>
      <td class="num">${r.astarHeapOps}</td>
      <td><span class="status-badge">${r.optimalMatch ? 'YES' : 'DIFF'}</span></td>
    </tr>
  `).join('');

  els.benchStatus.textContent = `Completed ${results.length} runs`;
}

// ==================== View Tabs & Theme ====================
function switchView(viewName) {
  state.activeView = viewName;
  els.tabBtns.forEach((btn) => {
    const active = btn.getAttribute('data-view') === viewName;
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  });
  Object.entries(els.panels).forEach(([key, panel]) => {
    panel.hidden = key !== viewName;
  });
  if (viewName === 'planner') {
    requestAnimationFrame(() => mapRenderer.resize());
  } else if (viewName === 'pareto') {
    computeAndRenderPareto();
  } else if (viewName === 'benchmark' && !els.benchTbody.children.length) {
    runBenchmark();
  }
}

function setObjective(obj) {
  state.objective = obj;
  els.objCards.forEach((c) => {
    const active = c.getAttribute('data-objective') === obj;
    c.classList.toggle('active', active);
    c.setAttribute('aria-checked', String(active));
  });
  els.multiWeightsBox.hidden = obj !== 'multi';
  recomputeAll();
}

function updateWeightsFromSliders() {
  const t = Number(els.wTime.value);
  const d = Number(els.wDist.value);
  const c = Number(els.wCost.value);
  const e = Number(els.wEco.value);
  const sum = Math.max(1, t + d + c + e);
  els.wTimeVal.textContent = `${Math.round((t / sum) * 100)}%`;
  els.wDistVal.textContent = `${Math.round((d / sum) * 100)}%`;
  els.wCostVal.textContent = `${Math.round((c / sum) * 100)}%`;
  els.wEcoVal.textContent = `${Math.round((e / sum) * 100)}%`;
  state.constraints.weights = { time: t, distance: d, cost: c, eco: e };
  recomputeAll();
}

function setupThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const STORAGE_KEY = 'pathwise-color-scheme';

  els.btnThemeToggle.addEventListener('click', () => {
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const currentRendered = meta.content === 'dark' || (meta.content === 'light dark' && sysDark) ? 'dark' : 'light';
    const target = currentRendered === 'dark' ? 'light' : 'dark';
    const sysScheme = sysDark ? 'dark' : 'light';

    if (target === sysScheme) {
      try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
      meta.content = 'light dark';
    } else {
      try { localStorage.setItem(STORAGE_KEY, target); } catch (_) {}
      meta.content = target;
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
    }
  });
}

// ==================== Event Bindings ====================
function bindEvents() {
  // Tabs with arrow-key navigation
  els.tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + els.tabBtns.length) % els.tabBtns.length;
        els.tabBtns[nextIdx].focus();
        switchView(els.tabBtns[nextIdx].getAttribute('data-view'));
      }
    });
  });

  // Scenario & Randomize
  els.scenarioSelect.addEventListener('change', () => {
    applyTrafficScenario(network, els.scenarioSelect.value);
    closeEdgeEditor();
    recomputeAll();
  });
  els.btnRandomTraffic.addEventListener('click', () => {
    randomizeTraffic(network);
    closeEdgeEditor();
    recomputeAll();
  });

  // Endpoints
  els.selectStart.addEventListener('change', () => {
    state.startId = els.selectStart.value;
    recomputeAll();
  });
  els.selectVia.addEventListener('change', () => {
    state.viaId = els.selectVia.value || null;
    recomputeAll();
  });
  els.selectGoal.addEventListener('change', () => {
    state.goalId = els.selectGoal.value;
    recomputeAll();
  });
  els.btnSwap.addEventListener('click', () => {
    const tmp = state.startId;
    state.startId = state.goalId;
    state.goalId = tmp;
    syncEndpointControls();
    recomputeAll();
  });

  els.clickModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.clickMode = btn.getAttribute('data-click-mode');
      els.clickModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  // Objectives & Weights
  els.objCards.forEach((card) => {
    card.addEventListener('click', () => setObjective(card.getAttribute('data-objective')));
  });
  [els.wTime, els.wDist, els.wCost, els.wEco].forEach((s) => {
    s.addEventListener('input', updateWeightsFromSliders);
  });

  // Algorithm & Vehicle
  els.selectAlgo.addEventListener('change', () => {
    state.algorithm = els.selectAlgo.value;
    recomputeAll();
  });
  els.vehicleBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-vehicle');
      state.constraints.vehicleProfile = id;
      els.vehicleBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      els.vehicleDesc.textContent = VEHICLE_PROFILES[id].description;
      recomputeAll();
    });
  });

  // Constraints checkboxes
  els.chkTraffic.addEventListener('change', () => {
    state.constraints.trafficEnabled = els.chkTraffic.checked;
    recomputeAll();
  });
  els.chkTurns.addEventListener('change', () => {
    state.constraints.turnPenaltiesEnabled = els.chkTurns.checked;
    recomputeAll();
  });
  els.chkAvoidTolls.addEventListener('change', () => {
    state.constraints.avoidTolls = els.chkAvoidTolls.checked;
    recomputeAll();
  });
  els.chkAvoidHwys.addEventListener('change', () => {
    state.constraints.avoidHighways = els.chkAvoidHwys.checked;
    recomputeAll();
  });
  els.chkAvoidUTurns.addEventListener('change', () => {
    state.constraints.avoidUTurns = els.chkAvoidUTurns.checked;
    recomputeAll();
  });
  els.btnResetNetwork.addEventListener('click', () => {
    applyTrafficScenario(network, els.scenarioSelect.value);
    closeEdgeEditor();
    recomputeAll();
  });

  // Map Playback Controls
  els.btnPlay.addEventListener('click', () => {
    if (state.isPlaying) {
      stopPlayback();
      return;
    }
    if (!state.activeComparison) return;
    const maxLen = getActiveTraceMaxLen();
    if (maxLen === 0) return;

    state.paretoPreviewRoute = null;
    state.selectedParetoId = null;
    mapRenderer.setState({
      activeRoute: getActivePrimaryRoute(),
      secondaryRoute: state.algorithm === 'compare' ? state.activeComparison.dijkstra : null,
      objective: state.objective,
    });

    cancelRouteReveal();
    state.traceVisible = true;
    if (state.traceIndex >= maxLen) state.traceIndex = 0;
    state.isPlaying = true;
    setPlayButtonVisual(true);

    // Ensure first frame immediately highlights the starting node
    if (state.traceIndex === 0) {
      state.traceIndex = 1;
    }
    updateTraceOverlay();

    // Count visual steps so animation stays brisk (~2.8–4.2s) regardless of state multiplicity
    const scheduleNextTick = () => {
      if (!state.isPlaying) return;
      const nextIdx = advanceIndexToNextVisualChange(state.traceIndex, maxLen);
      state.traceIndex = nextIdx;
      const finished = state.traceIndex >= maxLen;
      updateTraceOverlay(false, finished);

      if (finished) {
        state.isPlaying = false;
        state.playTimer = null;
        setPlayButtonVisual(false);
        animateRouteReveal(680);
      } else {
        // Slightly snappier pace when many steps remain
        const delayMs = maxLen > 70 ? 75 : maxLen > 35 ? 105 : 145;
        state.playTimer = setTimeout(scheduleNextTick, delayMs);
      }
    };

    const firstDelay = maxLen > 70 ? 85 : maxLen > 35 ? 115 : 155;
    state.playTimer = setTimeout(scheduleNextTick, firstDelay);
  });

  els.btnStep.addEventListener('click', () => {
    stopPlayback();
    if (!state.activeComparison) return;
    const maxLen = getActiveTraceMaxLen();
    if (maxLen === 0) return;
    state.traceVisible = true;
    if (state.traceIndex >= maxLen) state.traceIndex = 0;
    state.traceIndex = state.traceIndex === 0 ? 1 : advanceIndexToNextVisualChange(state.traceIndex, maxLen);
    const finished = state.traceIndex >= maxLen;
    updateTraceOverlay(false, finished);
    if (finished) {
      animateRouteReveal(520);
    }
  });

  els.btnShowFull.addEventListener('click', () => {
    stopPlayback();
    if (!state.activeComparison) return;
    const maxLen = getActiveTraceMaxLen();
    state.traceVisible = true;
    state.traceIndex = maxLen;
    updateTraceOverlay(true);
    mapRenderer.setState({ isAnimatingTrace: false, routeRevealProgress: 1 });
  });

  els.btnClearTrace.addEventListener('click', () => {
    stopPlayback();
    state.traceVisible = false;
    state.traceIndex = 0;
    updateTraceOverlay(true);
  });

  // Zoom Controls
  els.btnZoomIn.addEventListener('click', () => mapRenderer.zoomBy(1.18));
  els.btnZoomOut.addEventListener('click', () => mapRenderer.zoomBy(0.84));
  els.btnResetView.addEventListener('click', () => mapRenderer.resetView());

  // Edge Editor Controls
  els.eeClose.addEventListener('click', closeEdgeEditor);
  els.eeTraffic.addEventListener('input', () => {
    if (!state.selectedEdgeId) return;
    const mult = Number(els.eeTraffic.value);
    els.eeTrafficVal.textContent = `${mult.toFixed(1)}×`;
    network.setTraffic(state.selectedEdgeId, mult, true);
    recomputeAll();
  });
  els.edgeEditor.querySelectorAll('[data-traffic-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.selectedEdgeId) return;
      const mult = Number(btn.getAttribute('data-traffic-preset'));
      els.eeTraffic.value = String(mult);
      els.eeTrafficVal.textContent = `${mult.toFixed(1)}×`;
      network.setTraffic(state.selectedEdgeId, mult, true);
      recomputeAll();
    });
  });
  els.eeClosed.addEventListener('change', () => {
    if (!state.selectedEdgeId) return;
    network.setEdgeClosed(state.selectedEdgeId, els.eeClosed.checked, true);
    recomputeAll();
  });
  els.eeToll.addEventListener('change', () => {
    if (!state.selectedEdgeId) return;
    const on = els.eeToll.checked;
    els.eeTollCostRow.hidden = !on;
    network.setEdgeToll(state.selectedEdgeId, on, Number(els.eeTollCost.value) || 3.0, true);
    recomputeAll();
  });
  els.eeTollCost.addEventListener('change', () => {
    if (!state.selectedEdgeId || !els.eeToll.checked) return;
    network.setEdgeToll(state.selectedEdgeId, true, Math.max(0.5, Number(els.eeTollCost.value) || 3.0), true);
    recomputeAll();
  });

  // Pareto & Benchmark buttons
  els.btnRecomputePareto.addEventListener('click', computeAndRenderPareto);
  els.btnRunBench.addEventListener('click', runBenchmark);
}

// ==================== Boot ====================
setupThemeToggle();
populateEndpointSelects();
bindEvents();
recomputeAll();
