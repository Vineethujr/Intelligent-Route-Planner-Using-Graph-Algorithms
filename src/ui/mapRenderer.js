import { OBJECTIVE_META } from '../core/algorithms.js';

/**
 * Interactive HiDPI Cartographic Canvas Renderer for MetroGrid City.
 *
 * Coordinate transform:
 *   Graph space: x ∈ [0, 18.4] km (East), y ∈ [0, 11.4] km (North)
 *   Canvas space: origin top-left, +y down, auto-fit with pan/zoom.
 */

const WORLD_BOUNDS = {
  minX: -0.2,
  maxX: 18.6,
  minY: -0.2,
  maxY: 11.5,
};

function isDarkMode() {
  const meta = document.querySelector('meta[name="color-scheme"]')?.content;
  if (meta === 'dark') return true;
  if (meta === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function getPalette() {
  const dark = isDarkMode();
  return {
    dark,
    bg: dark ? '#0b1322' : '#edf3f9',
    grid: dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(71, 85, 105, 0.08)',
    water: dark ? 'rgba(14, 116, 144, 0.24)' : 'rgba(125, 211, 252, 0.38)',
    waterBank: dark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(56, 189, 248, 0.45)',
    park: dark ? 'rgba(16, 185, 129, 0.12)' : 'rgba(134, 239, 172, 0.26)',
    downtownZone: dark ? 'rgba(148, 163, 184, 0.07)' : 'rgba(100, 116, 139, 0.075)',
    districtLabel: dark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(71, 85, 105, 0.45)',
    roadCasing: dark ? '#0f172a' : '#ffffff',
    roadHwy: dark ? '#475569' : '#94a3b8',
    roadArterial: dark ? '#334155' : '#cbd5e1',
    roadLocal: dark ? '#293548' : '#d5dde7',
    roadParkway: dark ? '#166534' : '#86efac',
    nodeFill: dark ? '#1e293b' : '#ffffff',
    nodeStroke: dark ? '#64748b' : '#475569',
    nodeLabelBg: dark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.90)',
    nodeLabelInk: dark ? '#e2e8f0' : '#0f172a',
    tollBg: dark ? '#422006' : '#fef3c7',
    tollBorder: dark ? '#f59e0b' : '#d97706',
    tollInk: dark ? '#fde68a' : '#92400e',
  };
}

function trafficColor(mult) {
  if (mult >= 2.6) return '#ef4444'; // severe jam
  if (mult >= 1.9) return '#f97316'; // heavy
  if (mult >= 1.45) return '#f59e0b'; // moderate
  return null; // free-flow uses normal road color
}

function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { dist: Math.hypot(px - x1, py - y1), t: 0 };
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return {
    dist: Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)),
    t,
  };
}

export class MapRenderer {
  constructor(canvas, network, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.network = network;
    this.callbacks = callbacks;

    this.width = 800;
    this.height = 500;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;

    // Render state supplied by controller
    this.state = {
      startId: 'AIR',
      viaId: null,
      goalId: 'TEC',
      objective: 'fastest',
      activeRoute: null,
      secondaryRoute: null, // Optional Dijkstra comparison overlay
      highlightEdgeId: null,
      selectedEdgeId: null,
      hoveredNodeId: null,
      hoveredEdgeId: null,
      trafficEnabled: true,
      turnPenaltiesEnabled: true,
      astarExplored: [],
      dijkstraExplored: [],
      showTraceMode: 'none', // 'none' | 'astar' | 'dijkstra' | 'compare'
      isAnimatingTrace: false,
      routeRevealProgress: 1, // 0..1 progressive reveal of optimal route
      traceHeadTime: 0,
    };

    this._animFrame = null;
    this._animTime = 0;
    this._dragging = false;
    this._dragMoved = false;
    this._lastPointer = { x: 0, y: 0 };

    this._bindEvents();
    this.resize();
    this._startLoop();
  }

  setState(patch) {
    Object.assign(this.state, patch);
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
  }

  zoomBy(factor) {
    this.zoom = Math.max(0.75, Math.min(3.5, this.zoom * factor));
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  _getTransform() {
    const padX = 46;
    const padY = 40;
    const worldW = WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX;
    const worldH = WORLD_BOUNDS.maxY - WORLD_BOUNDS.minY;
    const baseScale = Math.min(
      (this.width - padX * 2) / worldW,
      (this.height - padY * 2) / worldH,
    );
    const scale = baseScale * this.zoom;
    const centerX = (WORLD_BOUNDS.minX + WORLD_BOUNDS.maxX) / 2;
    const centerY = (WORLD_BOUNDS.minY + WORLD_BOUNDS.maxY) / 2;
    return { scale, centerX, centerY };
  }

  worldToScreen(wx, wy) {
    const { scale, centerX, centerY } = this._getTransform();
    return {
      x: this.width / 2 + (wx - centerX) * scale + this.panX,
      y: this.height / 2 - (wy - centerY) * scale + this.panY,
    };
  }

  _getPointerPos(evt) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top,
    };
  }

  _hitTest(sx, sy) {
    // Nodes have hit priority
    let bestNode = null;
    let bestNodeDist = 17;
    for (const node of this.network.nodes.values()) {
      const p = this.worldToScreen(node.x, node.y);
      const d = Math.hypot(sx - p.x, sy - p.y);
      if (d < bestNodeDist) {
        bestNodeDist = d;
        bestNode = node;
      }
    }
    if (bestNode) return { type: 'node', item: bestNode };

    // Edges — deduplicate bidirectional pairs preferring the _fwd edge or active-route edge
    const activeEdgeSet = new Set(this.state.activeRoute?.edges || []);
    let bestEdge = null;
    let bestEdgeDist = 10;

    for (const edge of this.network.edges.values()) {
      if (edge.id.endsWith('_rev') && !activeEdgeSet.has(edge.id)) continue;
      const a = this.worldToScreen(this.network.getNode(edge.from).x, this.network.getNode(edge.from).y);
      const b = this.worldToScreen(this.network.getNode(edge.to).x, this.network.getNode(edge.to).y);
      const { dist } = pointToSegmentDistance(sx, sy, a.x, a.y, b.x, b.y);
      if (dist < bestEdgeDist) {
        bestEdgeDist = dist;
        bestEdge = edge;
      }
    }
    if (bestEdge) return { type: 'edge', item: bestEdge };
    return null;
  }

  _bindEvents() {
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.canvas.parentElement);

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this._dragging = true;
      this._dragMoved = false;
      this._lastPointer = this._getPointerPos(e);
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = this._getPointerPos(e);
      if (this._dragging) {
        const dx = pos.x - this._lastPointer.x;
        const dy = pos.y - this._lastPointer.y;
        if (Math.hypot(dx, dy) > 3) this._dragMoved = true;
        if (this._dragMoved) {
          this.panX += dx;
          this.panY += dy;
          this._lastPointer = pos;
          this.callbacks.onHover?.(null, pos);
          return;
        }
      }

      const hit = this._hitTest(pos.x, pos.y);
      this.state.hoveredNodeId = hit?.type === 'node' ? hit.item.id : null;
      this.state.hoveredEdgeId = hit?.type === 'edge' ? hit.item.id : null;
      this.canvas.style.cursor = hit ? 'pointer' : this._dragging ? 'grabbing' : 'grab';
      this.callbacks.onHover?.(hit, pos);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const pos = this._getPointerPos(e);
      const wasDrag = this._dragMoved;
      this._dragging = false;
      this._dragMoved = false;
      if (!wasDrag) {
        const hit = this._hitTest(pos.x, pos.y);
        if (hit?.type === 'node') {
          this.callbacks.onNodeClick?.(hit.item);
        } else if (hit?.type === 'edge') {
          this.callbacks.onEdgeClick?.(hit.item);
        } else {
          this.callbacks.onBackgroundClick?.();
        }
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      this._dragging = false;
      this.state.hoveredNodeId = null;
      this.state.hoveredEdgeId = null;
      this.callbacks.onHover?.(null, { x: 0, y: 0 });
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoomBy(factor);
    }, { passive: false });
  }

  _startLoop() {
    let last = performance.now();
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      this._animTime += dt;
      this.render();
      this._animFrame = requestAnimationFrame(tick);
    };
    this._animFrame = requestAnimationFrame(tick);
  }

  destroy() {
    if (this._animFrame) cancelAnimationFrame(this._animFrame);
    this._ro?.disconnect();
  }

  render() {
    const ctx = this.ctx;
    const p = getPalette();

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Background
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Cartographic km grid
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= 19; gx += 2) {
      const a = this.worldToScreen(gx, -1);
      const b = this.worldToScreen(gx, 12);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let gy = 0; gy <= 12; gy += 2) {
      const a = this.worldToScreen(-1, gy);
      const b = this.worldToScreen(20, gy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // 3. Stylized Terrain / Zones (River + Eco Greenway + Downtown block)
    this._drawBackdropFeatures(ctx, p);

    // 4. Base Road Network (Casing + Fill + Traffic + One-Way Arrows)
    this._drawRoads(ctx, p);

    // 5. Algorithm exploration frontier waves (drawn OVER base roads so settled edges & frontier are clearly visible)
    this._drawExplorationWaves(ctx, p);

    // 6. Optional secondary route overlay (for A* vs Dijkstra comparison)
    if (this.state.secondaryRoute?.found && !this.state.isAnimatingTrace) {
      this._drawRoutePath(ctx, this.state.secondaryRoute, '#64748b', true, this.state.routeRevealProgress);
    }

    // 7. Primary Active Optimal Route (hidden while actively searching, draws in smoothly on completion)
    const objColor = OBJECTIVE_META[this.state.objective]?.color || '#2563eb';
    if (this.state.activeRoute?.found && !this.state.isAnimatingTrace && this.state.routeRevealProgress > 0) {
      this._drawRoutePath(ctx, this.state.activeRoute, objColor, false, this.state.routeRevealProgress);
    }

    // 8. Highlighted single step edge from Directions list hover/click
    if (this.state.highlightEdgeId) {
      const he = this.network.getEdge(this.state.highlightEdgeId);
      if (he) {
        const a = this.worldToScreen(this.network.getNode(he.from).x, this.network.getNode(he.from).y);
        const b = this.worldToScreen(this.network.getNode(he.to).x, this.network.getNode(he.to).y);
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 9. Toll badges, closed road markers, and turn penalty callouts
    this._drawRoadBadges(ctx, p);
    if (this.state.activeRoute?.found && this.state.turnPenaltiesEnabled && !this.state.isAnimatingTrace && this.state.routeRevealProgress >= 0.99) {
      this._drawTurnPenaltyMarkers(ctx, p, this.state.activeRoute);
    }

    // 10. Nodes (Intersections, EV Chargers, Start/Via/Goal pins)
    this._drawNodes(ctx, p);

    ctx.restore();
  }

  _drawBackdropFeatures(ctx, p) {
    // Downtown subtle district polygon
    const dt1 = this.worldToScreen(5.0, 6.2);
    const dt2 = this.worldToScreen(12.6, 3.4);
    ctx.save();
    ctx.fillStyle = p.downtownZone;
    ctx.beginPath();
    ctx.roundRect(dt1.x, dt1.y, dt2.x - dt1.x, dt2.y - dt1.y, 18);
    ctx.fill();

    // Riverfront green park strip
    const parkPts = [
      [2.2, 2.9], [5.8, 2.6], [8.8, 2.5], [11.8, 2.6], [15.0, 3.0],
      [15.0, 1.5], [11.6, 1.3], [8.5, 1.2], [5.5, 1.3], [2.2, 1.7],
    ].map(([x, y]) => this.worldToScreen(x, y));
    ctx.fillStyle = p.park;
    ctx.beginPath();
    ctx.moveTo(parkPts[0].x, parkPts[0].y);
    for (let i = 1; i < parkPts.length; i += 1) ctx.lineTo(parkPts[i].x, parkPts[i].y);
    ctx.closePath();
    ctx.fill();

    // Flowing River curve between Riverfront and Harbor Port
    const rv = [
      [-0.5, 1.85], [3.0, 1.75], [6.5, 1.45], [10.2, 1.38], [14.2, 1.72], [19.0, 2.05],
    ].map(([x, y]) => this.worldToScreen(x, y));
    ctx.strokeStyle = p.water;
    ctx.lineWidth = Math.max(18, 26 * this.zoom);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(rv[0].x, rv[0].y);
    for (let i = 1; i < rv.length - 1; i += 1) {
      const mx = (rv[i].x + rv[i + 1].x) / 2;
      const my = (rv[i].y + rv[i + 1].y) / 2;
      ctx.quadraticCurveTo(rv[i].x, rv[i].y, mx, my);
    }
    ctx.lineTo(rv[rv.length - 1].x, rv[rv.length - 1].y);
    ctx.stroke();

    ctx.strokeStyle = p.waterBank;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Subtle District Labels
    ctx.fillStyle = p.districtLabel;
    ctx.font = `700 ${Math.max(10, Math.round(10.5 * Math.min(this.zoom, 1.3)))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const labels = [
      ['NORTHGATE SUBURBS', 9.2, 11.15],
      ['DOWNTOWN CORE', 8.9, 6.55],
      ['RIVERFRONT ECO ZONE', 9.9, 2.95],
      ['HARBOR PORT', 9.8, 0.15],
      ['TECH CORRIDOR', 15.8, 7.6],
      ['AIRPORT HUB', 1.4, 7.25],
    ];
    for (const [text, wx, wy] of labels) {
      const pt = this.worldToScreen(wx, wy);
      ctx.fillText(text, pt.x, pt.y);
    }
    ctx.restore();
  }

  _drawExplorationWaves(ctx, p) {
    const mode = this.state.showTraceMode;
    if (mode === 'none') return;

    const drawWave = (traceList, opts) => {
      if (!traceList || traceList.length === 0) return;

      const drawnEdges = new Set();
      const drawnNodes = new Set();

      // 1. Draw all settled edges first (crisp tree showing explored branches)
      ctx.save();
      ctx.strokeStyle = opts.edgeColor;
      ctx.lineWidth = opts.edgeWidth;
      ctx.lineCap = 'round';
      for (let i = 0; i < traceList.length; i += 1) {
        const item = traceList[i];
        if (!item.edgeId || drawnEdges.has(item.edgeId)) continue;
        drawnEdges.add(item.edgeId);
        const edge = this.network.getEdge(item.edgeId);
        if (!edge) continue;
        const fromNode = this.network.getNode(edge.from);
        const toNode = this.network.getNode(edge.to);
        if (!fromNode || !toNode) continue;
        const a = this.worldToScreen(fromNode.x, fromNode.y);
        const b = this.worldToScreen(toNode.x, toNode.y);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Draw settled node halos with stable radius (never shrinks when list grows)
      const baseR = opts.nodeRadius * Math.min(this.zoom, 1.3);
      for (let i = 0; i < traceList.length; i += 1) {
        const item = traceList[i];
        if (drawnNodes.has(item.nodeId)) continue;
        drawnNodes.add(item.nodeId);
        const node = this.network.getNode(item.nodeId);
        if (!node) continue;
        const pos = this.worldToScreen(node.x, node.y);

        ctx.save();
        ctx.fillStyle = opts.fillColor;
        ctx.strokeStyle = opts.strokeColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, baseR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 3. Highlight the active frontier head (latest settled edge + pulsing node ring)
      if (this.state.isAnimatingTrace) {
        const head = traceList[traceList.length - 1];
        const headNode = head ? this.network.getNode(head.nodeId) : null;
        if (headNode) {
          const pos = this.worldToScreen(headNode.x, headNode.y);
          const pulse = 1 + 0.35 * Math.sin(this._animTime * 9);

          // Highlight latest settled edge brightly
          if (head.edgeId) {
            const he = this.network.getEdge(head.edgeId);
            if (he) {
              const fn = this.network.getNode(he.from);
              const tn = this.network.getNode(he.to);
              if (fn && tn) {
                const a = this.worldToScreen(fn.x, fn.y);
                const b = this.worldToScreen(tn.x, tn.y);
                ctx.save();
                ctx.strokeStyle = opts.headColor;
                ctx.lineWidth = opts.edgeWidth + 2.4;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          // Pulsing expanding ring on frontier head
          ctx.save();
          ctx.strokeStyle = opts.headColor;
          ctx.fillStyle = opts.headFill;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, (baseR + 5) * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    if (mode === 'dijkstra' || mode === 'compare') {
      drawWave(this.state.dijkstraExplored, {
        fillColor: p.dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.22)',
        strokeColor: p.dark ? 'rgba(148, 163, 184, 0.72)' : 'rgba(71, 85, 105, 0.65)',
        edgeColor: p.dark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(71, 85, 105, 0.36)',
        edgeWidth: 3.0,
        nodeRadius: 19,
        headColor: p.dark ? '#cbd5e1' : '#475569',
        headFill: p.dark ? 'rgba(203, 213, 225, 0.22)' : 'rgba(71, 85, 105, 0.18)',
      });
    }
    if (mode === 'astar' || mode === 'compare') {
      drawWave(this.state.astarExplored, {
        fillColor: p.dark ? 'rgba(59, 130, 246, 0.28)' : 'rgba(37, 99, 235, 0.24)',
        strokeColor: p.dark ? 'rgba(96, 165, 250, 0.85)' : 'rgba(37, 99, 235, 0.78)',
        edgeColor: p.dark ? 'rgba(96, 165, 250, 0.58)' : 'rgba(37, 99, 235, 0.52)',
        edgeWidth: 3.4,
        nodeRadius: 13.5,
        headColor: p.dark ? '#60a5fa' : '#1d4ed8',
        headFill: p.dark ? 'rgba(59, 130, 246, 0.32)' : 'rgba(37, 99, 235, 0.24)',
      });
    }
  }

  _drawRoads(ctx, p) {
    const drawnPairs = new Set();
    const roadBaseWidth = {
      highway: 6.2,
      bridge: 6.2,
      arterial: 4.5,
      parkway: 4.5,
      local: 3.3,
    };

    for (const edge of this.network.edges.values()) {
      const pairKey = edge.id.endsWith('_fwd') || edge.id.endsWith('_rev')
        ? edge.id.slice(0, -4)
        : edge.id;
      if (drawnPairs.has(pairKey)) continue;
      drawnPairs.add(pairKey);

      const from = this.network.getNode(edge.from);
      const to = this.network.getNode(edge.to);
      const a = this.worldToScreen(from.x, from.y);
      const b = this.worldToScreen(to.x, to.y);

      const opp = this.network.getOppositeEdge(edge.id);
      const closed = this.network.isEdgeClosed(edge.id);
      const multA = this.network.getTrafficMultiplier(edge.id);
      const multB = opp ? this.network.getTrafficMultiplier(opp.id) : multA;
      const peakMult = this.state.trafficEnabled ? Math.max(multA, multB) : 1.0;

      const isSelected = this.state.selectedEdgeId === edge.id || (opp && this.state.selectedEdgeId === opp.id);
      const isHovered = this.state.hoveredEdgeId === edge.id || (opp && this.state.hoveredEdgeId === opp.id);

      const w = (roadBaseWidth[edge.roadType] || 4) * Math.min(1.25, Math.max(0.9, this.zoom * 0.92));

      ctx.save();
      ctx.lineCap = 'round';

      // Casing
      ctx.strokeStyle = isSelected ? '#2563eb' : isHovered ? '#38bdf8' : p.roadCasing;
      ctx.lineWidth = w + (isSelected || isHovered ? 4.5 : 2.6);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Road core fill
      if (closed) {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = w;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        let color = p.roadArterial;
        if (edge.roadType === 'highway' || edge.roadType === 'bridge') color = p.roadHwy;
        else if (edge.roadType === 'parkway') color = p.roadParkway;
        else if (edge.roadType === 'local') color = p.roadLocal;

        const tColor = trafficColor(peakMult);
        if (tColor) color = tColor;

        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Subtle animated traffic pulse on heavy/severe jams
        if (peakMult >= 1.9) {
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 10]);
          ctx.lineDashOffset = -this._animTime * 22;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // One-way subtle direction arrow
      if (edge.isOneWay && !closed) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.fillStyle = p.dark ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.58)';
        ctx.beginPath();
        ctx.moveTo(4.5, 0);
        ctx.lineTo(-3.5, -3);
        ctx.lineTo(-3.5, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  _drawRoutePath(ctx, route, color, isSecondary, revealProgress = 1) {
    if (!route?.nodes || route.nodes.length < 2) return;
    const rawPts = route.nodes.map((id) => {
      const n = this.network.getNode(id);
      return this.worldToScreen(n.x, n.y);
    });

    // Clip polyline smoothly along cumulative length for draw-in reveal animation
    const clampedProgress = Math.max(0, Math.min(1, revealProgress));
    let pts = rawPts;
    if (clampedProgress < 0.999) {
      let totalLen = 0;
      const segLens = [];
      for (let i = 0; i < rawPts.length - 1; i += 1) {
        const l = Math.hypot(rawPts[i + 1].x - rawPts[i].x, rawPts[i + 1].y - rawPts[i].y);
        segLens.push(l);
        totalLen += l;
      }
      const targetLen = totalLen * clampedProgress;
      let acc = 0;
      pts = [rawPts[0]];
      for (let i = 0; i < segLens.length; i += 1) {
        if (acc + segLens[i] >= targetLen) {
          const frac = segLens[i] > 0 ? (targetLen - acc) / segLens[i] : 0;
          pts.push({
            x: rawPts[i].x + (rawPts[i + 1].x - rawPts[i].x) * frac,
            y: rawPts[i].y + (rawPts[i + 1].y - rawPts[i].y) * frac,
          });
          break;
        }
        pts.push(rawPts[i + 1]);
        acc += segLens[i];
      }
      if (pts.length < 2) return;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isSecondary) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Outer glow casing
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();

    // Crisp white inner outline
    ctx.globalAlpha = 0.96;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7.5;
    ctx.stroke();

    // Main route stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Animated flowing chevron dashes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([8, 16]);
    ctx.lineDashOffset = -this._animTime * 42;
    ctx.stroke();

    ctx.restore();
  }

  _drawRoadBadges(ctx, p) {
    const drawn = new Set();
    for (const edge of this.network.edges.values()) {
      const pairKey = edge.id.endsWith('_fwd') || edge.id.endsWith('_rev')
        ? edge.id.slice(0, -4)
        : edge.id;
      if (drawn.has(pairKey)) continue;
      drawn.add(pairKey);

      const from = this.network.getNode(edge.from);
      const to = this.network.getNode(edge.to);
      const a = this.worldToScreen(from.x, from.y);
      const b = this.worldToScreen(to.x, to.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;

      if (this.network.isEdgeClosed(edge.id)) {
        ctx.save();
        ctx.fillStyle = '#dc2626';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(mx, my, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(mx - 3.5, my - 3.5);
        ctx.lineTo(mx + 3.5, my + 3.5);
        ctx.moveTo(mx + 3.5, my - 3.5);
        ctx.lineTo(mx - 3.5, my + 3.5);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const toll = this.network.getEdgeToll(edge);
      if (toll.hasToll) {
        ctx.save();
        ctx.fillStyle = p.tollBg;
        ctx.strokeStyle = p.tollBorder;
        ctx.lineWidth = 1.2;
        const label = `$${toll.tollCost.toFixed(toll.tollCost % 1 === 0 ? 0 : 2)}`;
        ctx.font = '700 9.5px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 8;
        const ph = 15;
        ctx.beginPath();
        ctx.roundRect(mx - pw / 2, my - ph / 2 - 9, pw, ph, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = p.tollInk;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, mx, my - 9);
        ctx.restore();
      }
    }
  }

  _drawTurnPenaltyMarkers(ctx, p, route) {
    if (!route?.steps) return;
    for (let i = 1; i < route.steps.length; i += 1) {
      const step = route.steps[i];
      if (step.turnPenaltyMin < 0.25) continue;
      const node = this.network.getNode(step.edge.from);
      if (!node || node.id === this.state.startId || node.id === this.state.goalId) continue;
      const pos = this.worldToScreen(node.x, node.y);
      const sec = Math.round(step.turnPenaltyMin * 60);
      const prefix = step.turn.key === 'left' ? 'L' : step.turn.key === 'u_turn' ? 'U' : 'R';
      const label = `${prefix} +${sec}s`;

      ctx.save();
      ctx.font = '700 9px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = p.dark ? '#1e3a8a' : '#dbeafe';
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pos.x - tw / 2 - 4, pos.y + 10, tw + 8, 14, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = p.dark ? '#bfdbfe' : '#1e3a8a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pos.x, pos.y + 17);
      ctx.restore();
    }
  }

  _drawNodes(ctx, p) {
    const activeNodes = new Set();
    if (this.state.activeRoute?.nodes && !this.state.isAnimatingTrace) {
      const nodes = this.state.activeRoute.nodes;
      const reveal = Math.max(0, Math.min(1, this.state.routeRevealProgress));
      const maxNodeIdx = reveal >= 0.999 ? nodes.length - 1 : Math.floor(reveal * (nodes.length - 1));
      for (let i = 0; i <= maxNodeIdx; i += 1) {
        activeNodes.add(nodes[i]);
      }
    }

    for (const node of this.network.nodes.values()) {
      const pos = this.worldToScreen(node.x, node.y);
      const isStart = node.id === this.state.startId;
      const isGoal = node.id === this.state.goalId;
      const isVia = node.id === this.state.viaId;
      const isHovered = node.id === this.state.hoveredNodeId;
      const onRoute = activeNodes.has(node.id);

      // Pulsing ring for Start / Goal pins
      if (isStart || isGoal || isVia) {
        const pulse = 1 + Math.sin(this._animTime * 3.8) * 0.14;
        const ringColor = isStart ? '#10b981' : isGoal ? '#ef4444' : '#f59e0b';
        ctx.save();
        ctx.fillStyle = ringColor;
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 16 * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.fillStyle = ringColor;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 10.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isStart ? 'A' : isGoal ? 'B' : 'W', pos.x, pos.y + 0.5);
        ctx.restore();
      } else {
        const baseR = node.type === 'hub' || node.type === 'airport' || node.type === 'port' ? 6.2 : 4.8;
        const r = isHovered ? baseR + 2 : baseR;

        ctx.save();
        ctx.fillStyle = node.hasEvCharger
          ? '#10b981'
          : onRoute
            ? OBJECTIVE_META[this.state.objective]?.color || '#2563eb'
            : p.nodeFill;
        ctx.strokeStyle = isHovered ? '#2563eb' : node.hasEvCharger ? '#ffffff' : onRoute ? '#ffffff' : p.nodeStroke;
        ctx.lineWidth = isHovered ? 2.6 : 1.8;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // EV bolt glyph
        if (node.hasEvCharger && !onRoute) {
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 7.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚡', pos.x, pos.y + 0.5);
        }
        ctx.restore();
      }

      // Draw crisp label for key hubs, endpoints, or hovered node
      const showLabel =
        isStart || isGoal || isVia || isHovered ||
        node.type === 'airport' || node.type === 'port' ||
        (node.type === 'hub' && this.zoom >= 0.95) ||
        this.zoom >= 1.45;

      if (showLabel) {
        const label = isStart || isGoal || isVia || isHovered ? node.name : node.id;
        ctx.save();
        ctx.font = `${isStart || isGoal || isVia || isHovered ? '700 10.5px' : '600 9.5px'} Inter, system-ui, sans-serif`;
        const tw = ctx.measureText(label).width;
        const ly = isStart || isGoal || isVia ? pos.y - 20 : pos.y - 13;
        ctx.fillStyle = p.nodeLabelBg;
        ctx.beginPath();
        ctx.roundRect(pos.x - tw / 2 - 4, ly - 7, tw + 8, 14, 4);
        ctx.fill();
        ctx.fillStyle = p.nodeLabelInk;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pos.x, ly);
        ctx.restore();
      }
    }
  }
}
