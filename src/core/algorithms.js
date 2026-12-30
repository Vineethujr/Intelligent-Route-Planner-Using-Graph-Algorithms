import { MinHeap } from './priorityQueue.js';
import { DEFAULT_CONSTRAINTS, VEHICLE_PROFILES } from './graph.js';

/**
 * Routing Algorithms Engine
 *
 * Implements classical and multi-criteria shortest-path algorithms over an
 * edge-based state graph `(nodeId, incomingEdgeId)` so turn penalties and
 * turn restrictions are modeled EXACTLY and optimally:
 *
 *   1. Dijkstra's Algorithm  — O((E_state) log V_state) optimal baseline
 *   2. A* Search             — Goal-directed search with strictly admissible
 *                              & consistent heuristics h(n) <= h*(n)
 *   3. Multi-Criteria Pareto — Martins' Label-Setting Algorithm computing the
 *      Label-Setting Search    non-dominated frontier across (time, cost, eco)
 *   4. Waypoint Chaining     — Composes Start -> Via -> Goal legs cleanly
 */

export const OBJECTIVE_META = {
  fastest: {
    id: 'fastest',
    label: 'Fastest',
    shortLabel: 'Fastest',
    unit: 'min',
    color: '#2563eb',
    description: 'Minimizes live ETA including traffic delays and turn penalties.',
  },
  shortest: {
    id: 'shortest',
    label: 'Shortest',
    shortLabel: 'Shortest',
    unit: 'km',
    color: '#7c3aed',
    description: 'Minimizes physical travel distance regardless of speed or tolls.',
  },
  cheapest: {
    id: 'cheapest',
    label: 'Cheapest',
    shortLabel: 'Cheapest',
    unit: '$',
    color: '#d97706',
    description: 'Minimizes total monetary cost (fuel/energy + toll plazas).',
  },
  eco: {
    id: 'eco',
    label: 'Eco-Friendly',
    shortLabel: 'Eco',
    unit: 'g CO₂',
    color: '#059669',
    description: 'Minimizes carbon emissions accounting for grade, speed, stops, and turns.',
  },
  multi: {
    id: 'multi',
    label: 'Multi-Criteria',
    shortLabel: 'Multi',
    unit: 'score',
    color: '#0891b2',
    description: 'Balances time, distance, cost, and emissions using custom weights.',
  },
};

const EPS = 1e-9;

function makeStateKey(nodeId, prevEdgeId) {
  return prevEdgeId ? `${nodeId}|${prevEdgeId}` : `${nodeId}|START`;
}

/**
 * Generates human-readable turn-by-turn directions from a sequence of transitions.
 */
function buildDirections(network, startId, goalId, steps) {
  const startNode = network.getNode(startId);
  const goalNode = network.getNode(goalId);
  if (!steps.length) {
    return [
      {
        index: 0,
        action: 'depart',
        turnKey: 'start',
        instruction: `Already at ${goalNode?.name || goalId}`,
        roadName: '',
        distanceKm: 0,
        timeMin: 0,
        turnPenaltyMin: 0,
        tollCost: 0,
        trafficMult: 1,
        co2Grams: 0,
        nodeId: startId,
        edgeId: null,
        evCharger: Boolean(startNode?.hasEvCharger),
      },
    ];
  }

  const directions = [];
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    const fromNode = network.getNode(s.edge.from);
    const toNode = network.getNode(s.edge.to);
    const isStart = i === 0;
    const instruction = isStart
      ? `Depart ${fromNode.name} onto ${s.edge.roadName}`
      : `${s.turn.label} onto ${s.edge.roadName}`;

    directions.push({
      index: i + 1,
      action: isStart ? 'depart' : s.turn.key,
      turnKey: s.turn.key,
      instruction,
      roadName: s.edge.roadName,
      roadType: s.edge.roadType,
      fromName: fromNode.name,
      toName: toNode.name,
      distanceKm: s.distanceKm,
      timeMin: s.totalTimeMin,
      edgeTimeMin: s.edgeTimeMin,
      turnPenaltyMin: s.turnPenaltyMin,
      tollCost: s.tollCost,
      hasToll: s.hasToll,
      trafficMult: s.trafficMult,
      co2Grams: s.co2Grams,
      energyKwh: s.energyKwh,
      effectiveSpeedKmh: s.effectiveSpeedKmh,
      nodeId: s.edge.from,
      toNodeId: s.edge.to,
      edgeId: s.edge.id,
      evCharger: Boolean(toNode?.hasEvCharger),
    });
  }

  directions.push({
    index: steps.length + 1,
    action: 'arrive',
    turnKey: 'arrive',
    instruction: `Arrive at ${goalNode?.name || goalId}`,
    roadName: '',
    distanceKm: 0,
    timeMin: 0,
    turnPenaltyMin: 0,
    tollCost: 0,
    trafficMult: 1,
    co2Grams: 0,
    nodeId: goalId,
    edgeId: null,
    evCharger: Boolean(goalNode?.hasEvCharger),
  });

  return directions;
}

/**
 * Summarizes path totals and EV battery stop guidance.
 */
function summarizePath(network, startId, goalId, steps, vehicleProfileId = 'sedan') {
  const profile = VEHICLE_PROFILES[vehicleProfileId] || VEHICLE_PROFILES.sedan;
  let totalDistanceKm = 0;
  let totalTimeMin = 0;
  let drivingTimeMin = 0;
  let turnPenaltyMin = 0;
  let totalToll = 0;
  let tollCount = 0;
  let fuelCost = 0;
  let co2Grams = 0;
  let energyKwh = 0;
  let maxTraffic = 1;
  let turnCount = 0;
  let evChargeStops = [];
  let batteryRemaining = profile.batteryCapacityKwh;
  let minBatteryReached = profile.batteryCapacityKwh;

  const nodes = [startId];
  const edges = [];

  for (const s of steps) {
    totalDistanceKm += s.distanceKm;
    totalTimeMin += s.totalTimeMin;
    drivingTimeMin += s.edgeTimeMin;
    turnPenaltyMin += s.turnPenaltyMin;
    totalToll += s.tollCost;
    if (s.hasToll) tollCount += 1;
    fuelCost += s.fuelCost;
    co2Grams += s.co2Grams;
    energyKwh += s.energyKwh;
    if (s.trafficMult > maxTraffic) maxTraffic = s.trafficMult;
    if (s.turn.key !== 'start' && s.turn.key !== 'straight') turnCount += 1;

    nodes.push(s.edge.to);
    edges.push(s.edge.id);

    if (profile.batteryCapacityKwh !== null) {
      batteryRemaining -= s.energyKwh;
      const toNode = network.getNode(s.edge.to);
      // Recommend charging top-up if passing an EV station below 45% SoC
      if (toNode?.hasEvCharger && batteryRemaining < profile.batteryCapacityKwh * 0.45 && s.edge.to !== goalId) {
        evChargeStops.push({
          nodeId: toNode.id,
          name: toNode.name,
          socBeforePct: Math.max(0, Math.round((batteryRemaining / profile.batteryCapacityKwh) * 100)),
          addedKwh: Number((profile.batteryCapacityKwh - batteryRemaining).toFixed(2)),
        });
        batteryRemaining = profile.batteryCapacityKwh;
      }
      if (batteryRemaining < minBatteryReached) {
        minBatteryReached = batteryRemaining;
      }
    }
  }

  return {
    nodes,
    edges,
    steps,
    directions: buildDirections(network, startId, goalId, steps),
    totalDistanceKm,
    totalTimeMin,
    drivingTimeMin,
    turnPenaltyMin,
    totalToll,
    tollCount,
    fuelCost,
    totalCost: fuelCost + totalToll,
    co2Grams,
    energyKwh,
    maxTraffic,
    turnCount,
    evChargeStops,
    evLowBattery: profile.batteryCapacityKwh !== null && minBatteryReached < 0,
    evEndSocPct: profile.batteryCapacityKwh !== null
      ? Math.max(0, Math.round((batteryRemaining / profile.batteryCapacityKwh) * 100))
      : null,
  };
}

/**
 * Core single-source shortest path solver supporting both Dijkstra (`useHeuristic: false`)
 * and A* (`useHeuristic: true`).
 *
 * @param {import('./graph.js').RoadNetwork} network
 * @param {string} startId
 * @param {string} goalId
 * @param {'fastest'|'shortest'|'cheapest'|'eco'|'multi'} objective
 * @param {object} constraints
 * @param {{ useHeuristic?: boolean, recordTrace?: boolean, maxExpansions?: number }} options
 */
export function runShortestPath(
  network,
  startId,
  goalId,
  objective = 'fastest',
  constraints = DEFAULT_CONSTRAINTS,
  options = {},
) {
  const {
    useHeuristic = false,
    recordTrace = false,
    maxExpansions = 100000,
  } = options;

  const t0 = performance.now();
  const algorithm = useHeuristic ? 'astar' : 'dijkstra';

  if (!network.getNode(startId) || !network.getNode(goalId)) {
    return {
      found: false,
      algorithm,
      objective,
      error: 'Start or destination node does not exist.',
      metrics: {
        exploredStates: 0,
        uniqueNodesSettled: 0,
        relaxedEdges: 0,
        heapPushes: 0,
        heapPops: 0,
        heapComparisons: 0,
        maxHeapSize: 0,
        runtimeMs: performance.now() - t0,
        objectiveCost: Infinity,
      },
      trace: [],
    };
  }

  if (startId === goalId) {
    return {
      found: true,
      algorithm,
      objective,
      ...summarizePath(network, startId, goalId, [], constraints.vehicleProfile),
      metrics: {
        exploredStates: 1,
        uniqueNodesSettled: 1,
        relaxedEdges: 0,
        heapPushes: 1,
        heapPops: 1,
        heapComparisons: 0,
        maxHeapSize: 1,
        runtimeMs: performance.now() - t0,
        objectiveCost: 0,
      },
      trace: recordTrace ? [{ nodeId: startId, edgeId: null, g: 0, h: 0, f: 0 }] : [],
    };
  }

  // Edge-based state space when turn penalties or U-turn restrictions apply
  const useEdgeState = Boolean(constraints.turnPenaltiesEnabled || constraints.avoidUTurns || network.turnOverrides.size > 0);
  const stateKey = useEdgeState ? makeStateKey : (nodeId) => nodeId;

  const dist = new Map();
  const parent = new Map(); // stateKey -> { prevKey, transition }
  const settled = new Set();
  const uniqueNodes = new Set();
  const trace = [];
  let relaxedEdges = 0;

  // Deterministic tie-break on g (prefer larger g when f ties -> fewer expansions)
  const pq = new MinHeap((a, b) => {
    if (Math.abs(a.f - b.f) > EPS) return a.f - b.f;
    return b.g - a.g;
  });

  const h0 = useHeuristic ? network.getHeuristic(startId, goalId, objective, constraints) : 0;
  const startKey = stateKey(startId, null);
  dist.set(startKey, 0);
  pq.push({
    key: startKey,
    nodeId: startId,
    prevEdgeId: null,
    g: 0,
    h: h0,
    f: h0,
  });

  let goalKey = null;
  let goalCost = Infinity;
  let exploredStates = 0;

  while (!pq.isEmpty()) {
    const current = pq.pop();
    if (settled.has(current.key)) continue;
    settled.add(current.key);
    uniqueNodes.add(current.nodeId);
    exploredStates += 1;

    if (recordTrace) {
      trace.push({
        nodeId: current.nodeId,
        edgeId: current.prevEdgeId,
        g: current.g,
        h: current.h,
        f: current.f,
      });
    }

    if (current.nodeId === goalId) {
      goalKey = current.key;
      goalCost = current.g;
      break;
    }

    if (exploredStates >= maxExpansions) break;

    const incomingEdge = current.prevEdgeId ? network.getEdge(current.prevEdgeId) : null;
    const outgoing = network.getOutgoingEdges(current.nodeId);

    for (let i = 0; i < outgoing.length; i += 1) {
      const edge = outgoing[i];
      const transition = network.evaluateTransition(incomingEdge, edge, constraints);
      if (!transition) continue;

      const stepCost = network.getScalarCost(transition, objective, constraints.weights);
      const nextG = current.g + stepCost;
      const nextKey = stateKey(edge.to, edge.id);

      const bestKnown = dist.get(nextKey);
      if (bestKnown === undefined || nextG + EPS < bestKnown) {
        dist.set(nextKey, nextG);
        parent.set(nextKey, { prevKey: current.key, transition });
        const h = useHeuristic ? network.getHeuristic(edge.to, goalId, objective, constraints) : 0;
        pq.push({
          key: nextKey,
          nodeId: edge.to,
          prevEdgeId: edge.id,
          g: nextG,
          h,
          f: nextG + h,
        });
        relaxedEdges += 1;
      }
    }
  }

  const runtimeMs = performance.now() - t0;

  if (!goalKey) {
    return {
      found: false,
      algorithm,
      objective,
      error: 'No feasible route found under the active constraints (check closures, tolls, or truck restrictions).',
      metrics: {
        exploredStates,
        uniqueNodesSettled: uniqueNodes.size,
        relaxedEdges,
        heapPushes: pq.pushes,
        heapPops: pq.pops,
        heapComparisons: pq.comparisons,
        maxHeapSize: pq.maxSize,
        runtimeMs,
        objectiveCost: Infinity,
      },
      trace,
    };
  }

  // Reconstruct optimal edge sequence
  const steps = [];
  let cursor = goalKey;
  while (parent.has(cursor)) {
    const entry = parent.get(cursor);
    steps.push(entry.transition);
    cursor = entry.prevKey;
  }
  steps.reverse();

  return {
    found: true,
    algorithm,
    objective,
    ...summarizePath(network, startId, goalId, steps, constraints.vehicleProfile),
    metrics: {
      exploredStates,
      uniqueNodesSettled: uniqueNodes.size,
      relaxedEdges,
      heapPushes: pq.pushes,
      heapPops: pq.pops,
      heapComparisons: pq.comparisons,
      maxHeapSize: pq.maxSize,
      runtimeMs,
      objectiveCost: goalCost,
    },
    trace,
  };
}

export function dijkstra(network, startId, goalId, objective = 'fastest', constraints = DEFAULT_CONSTRAINTS, options = {}) {
  return runShortestPath(network, startId, goalId, objective, constraints, { ...options, useHeuristic: false });
}

export function astar(network, startId, goalId, objective = 'fastest', constraints = DEFAULT_CONSTRAINTS, options = {}) {
  return runShortestPath(network, startId, goalId, objective, constraints, { ...options, useHeuristic: true });
}

/**
 * Supports an optional intermediate waypoint (Start -> Via -> Goal).
 */
export function routeWithWaypoint(
  network,
  startId,
  viaId,
  goalId,
  algorithm = 'astar',
  objective = 'fastest',
  constraints = DEFAULT_CONSTRAINTS,
  options = {},
) {
  const runner = algorithm === 'dijkstra' ? dijkstra : astar;
  if (!viaId || viaId === startId || viaId === goalId) {
    return runner(network, startId, goalId, objective, constraints, options);
  }

  const leg1 = runner(network, startId, viaId, objective, constraints, options);
  if (!leg1.found) return leg1;
  const leg2 = runner(network, viaId, goalId, objective, constraints, options);
  if (!leg2.found) return leg2;

  const combinedSteps = [...leg1.steps, ...leg2.steps];
  const summary = summarizePath(network, startId, goalId, combinedSteps, constraints.vehicleProfile);
  return {
    found: true,
    algorithm,
    objective,
    viaId,
    ...summary,
    metrics: {
      exploredStates: leg1.metrics.exploredStates + leg2.metrics.exploredStates,
      uniqueNodesSettled: leg1.metrics.uniqueNodesSettled + leg2.metrics.uniqueNodesSettled,
      relaxedEdges: leg1.metrics.relaxedEdges + leg2.metrics.relaxedEdges,
      heapPushes: leg1.metrics.heapPushes + leg2.metrics.heapPushes,
      heapPops: leg1.metrics.heapPops + leg2.metrics.heapPops,
      heapComparisons: leg1.metrics.heapComparisons + leg2.metrics.heapComparisons,
      maxHeapSize: Math.max(leg1.metrics.maxHeapSize, leg2.metrics.maxHeapSize),
      runtimeMs: leg1.metrics.runtimeMs + leg2.metrics.runtimeMs,
      objectiveCost: leg1.metrics.objectiveCost + leg2.metrics.objectiveCost,
    },
    trace: options.recordTrace ? [...leg1.trace, ...leg2.trace] : [],
  };
}

/**
 * Checks whether vector a dominates vector b across (time, cost, eco).
 * a dominates b iff a[i] <= b[i] for all i and strictly < for at least one i.
 */
function dominates(a, b) {
  const le =
    a.time <= b.time + 1e-6 &&
    a.cost <= b.cost + 1e-6 &&
    a.eco <= b.eco + 1e-4;
  if (!le) return false;
  return (
    a.time < b.time - 1e-6 ||
    a.cost < b.cost - 1e-6 ||
    a.eco < b.eco - 1e-4
  );
}

/**
 * Multi-Criteria Label-Setting Search (Martins' Algorithm)
 *
 * Finds the exact (bounded) Pareto-optimal frontier of non-dominated paths across
 * 3 conflicting criteria simultaneously: (totalTimeMin, totalCost, co2Grams).
 *
 * Each settled label represents a unique trade-off that cannot be beaten on
 * all three metrics simultaneously by any other route.
 */
export function paretoSearch(
  network,
  startId,
  goalId,
  constraints = DEFAULT_CONSTRAINTS,
  options = {},
) {
  const { maxLabelsPerState = 6, maxResults = 12, maxExpansions = 3500 } = options;
  const t0 = performance.now();

  if (!network.getNode(startId) || !network.getNode(goalId) || startId === goalId) {
    return { routes: [], dominatedSamples: [], exploredLabels: 0, runtimeMs: 0 };
  }

  // Normalize priority queue scalar slightly for balanced frontier exploration
  const pq = new MinHeap((a, b) => {
    const scoreA = a.time / 1.2 + a.cost / 0.3 + a.eco / 160;
    const scoreB = b.time / 1.2 + b.cost / 0.3 + b.eco / 160;
    return scoreA - scoreB;
  });

  const nonDominatedByState = new Map(); // stateKey -> label[]
  const goalLabels = [];
  const dominatedSamples = [];
  const startKey = makeStateKey(startId, null);

  pq.push({
    nodeId: startId,
    prevEdgeId: null,
    time: 0,
    cost: 0,
    eco: 0,
    dist: 0,
    steps: [],
    visitedNodes: new Set([startId]),
  });

  let exploredLabels = 0;

  while (!pq.isEmpty() && exploredLabels < maxExpansions) {
    const label = pq.pop();
    const sKey = makeStateKey(label.nodeId, label.prevEdgeId);

    // Check against already-settled goal labels (global pruning!)
    if (goalLabels.some((g) => dominates(g, label))) {
      if (dominatedSamples.length < 30 && label.nodeId === goalId) {
        dominatedSamples.push(label);
      }
      continue;
    }

    // Check dominance within this state
    const existing = nonDominatedByState.get(sKey) || [];
    if (existing.some((ex) => dominates(ex, label))) {
      continue;
    }

    if (existing.length >= maxLabelsPerState && label.nodeId !== goalId) {
      continue;
    }

    // Keep state frontier pruned
    const pruned = existing.filter((ex) => !dominates(label, ex));
    pruned.push(label);
    nonDominatedByState.set(sKey, pruned);
    exploredLabels += 1;

    if (label.nodeId === goalId) {
      const keptGoals = [];
      for (const g of goalLabels) {
        if (dominates(label, g)) {
          if (dominatedSamples.length < 30) dominatedSamples.push(g);
        } else {
          keptGoals.push(g);
        }
      }
      goalLabels.length = 0;
      goalLabels.push(...keptGoals, label);
      if (goalLabels.length >= maxResults * 2) continue;
      continue;
    }

    const incomingEdge = label.prevEdgeId ? network.getEdge(label.prevEdgeId) : null;
    const outgoing = network.getOutgoingEdges(label.nodeId);

    for (let i = 0; i < outgoing.length; i += 1) {
      const edge = outgoing[i];
      if (label.visitedNodes.has(edge.to)) continue; // Simple paths only

      const transition = network.evaluateTransition(incomingEdge, edge, constraints);
      if (!transition) continue;

      const nextLabel = {
        nodeId: edge.to,
        prevEdgeId: edge.id,
        time: label.time + transition.totalTimeMin,
        cost: label.cost + transition.totalCost,
        eco: label.eco + transition.co2Grams,
        dist: label.dist + transition.distanceKm,
        steps: [...label.steps, transition],
        visitedNodes: new Set(label.visitedNodes).add(edge.to),
      };

      // Quick prune against existing goal solutions
      if (goalLabels.some((g) => dominates(g, nextLabel))) continue;

      // Quick prune against existing labels at target state
      const targetKey = makeStateKey(edge.to, edge.id);
      const targetExisting = nonDominatedByState.get(targetKey);
      if (targetExisting && targetExisting.some((ex) => dominates(ex, nextLabel))) continue;

      pq.push(nextLabel);
    }
  }

  // Final exact non-dominated filter + deduplicate identical node sequences
  const finalLabels = [];
  const seenPaths = new Set();
  goalLabels.sort((a, b) => a.time - b.time);

  for (const cand of goalLabels) {
    if (goalLabels.some((other) => other !== cand && dominates(other, cand))) {
      if (dominatedSamples.length < 30) dominatedSamples.push(cand);
      continue;
    }
    const sig = cand.steps.map((s) => s.edge.id).join('>');
    if (seenPaths.has(sig)) continue;
    seenPaths.add(sig);
    finalLabels.push(cand);
    if (finalLabels.length >= maxResults) break;
  }

  // Tag notable Pareto extreme/balanced labels
  const minTime = Math.min(...finalLabels.map((l) => l.time));
  const minCost = Math.min(...finalLabels.map((l) => l.cost));
  const minEco = Math.min(...finalLabels.map((l) => l.eco));

  const routes = finalLabels.map((lbl, idx) => {
    const tags = [];
    if (Math.abs(lbl.time - minTime) < 1e-4) tags.push('Fastest');
    if (Math.abs(lbl.cost - minCost) < 1e-4) tags.push('Cheapest');
    if (Math.abs(lbl.eco - minEco) < 1e-2) tags.push('Greenest');
    if (!tags.length) tags.push('Balanced Trade-off');

    return {
      id: `pareto_${idx + 1}`,
      rank: idx + 1,
      tags,
      ...summarizePath(network, startId, goalId, lbl.steps, constraints.vehicleProfile),
    };
  });

  // Also include slightly sub-optimal single-objective references if helpful
  const dominatedPoints = dominatedSamples.map((d) => ({
    time: d.time,
    cost: d.cost,
    eco: d.eco,
    dist: d.dist,
  }));

  return {
    routes,
    dominatedSamples: dominatedPoints,
    exploredLabels,
    runtimeMs: performance.now() - t0,
  };
}

/**
 * Computes all 5 objective routes (Fastest, Shortest, Cheapest, Eco, Multi-Criteria)
 * for direct side-by-side comparison.
 */
export function compareAllObjectives(network, startId, viaId, goalId, constraints = DEFAULT_CONSTRAINTS) {
  const objectives = ['fastest', 'shortest', 'cheapest', 'eco', 'multi'];
  return objectives.map((obj) => {
    const result = routeWithWaypoint(network, startId, viaId, goalId, 'astar', obj, constraints);
    return {
      objective: obj,
      meta: OBJECTIVE_META[obj],
      result,
    };
  });
}

/**
 * Runs both A* and Dijkstra side-by-side on the exact same query to measure
 * optimality equivalence and heuristic search-space savings.
 */
export function compareAlgorithms(network, startId, viaId, goalId, objective = 'fastest', constraints = DEFAULT_CONSTRAINTS, recordTrace = true) {
  const astarRes = routeWithWaypoint(network, startId, viaId, goalId, 'astar', objective, constraints, { recordTrace });
  const dijkstraRes = routeWithWaypoint(network, startId, viaId, goalId, 'dijkstra', objective, constraints, { recordTrace });

  const costDiff = astarRes.found && dijkstraRes.found
    ? Math.abs(astarRes.metrics.objectiveCost - dijkstraRes.metrics.objectiveCost)
    : 0;
  const optimalMatch = astarRes.found === dijkstraRes.found && costDiff < 1e-4;

  const statesSavedPct = dijkstraRes.metrics.exploredStates > 0
    ? ((dijkstraRes.metrics.exploredStates - astarRes.metrics.exploredStates) / dijkstraRes.metrics.exploredStates) * 100
    : 0;

  const speedupRatio = astarRes.metrics.runtimeMs > 0
    ? dijkstraRes.metrics.runtimeMs / astarRes.metrics.runtimeMs
    : 1;

  return {
    astar: astarRes,
    dijkstra: dijkstraRes,
    optimalMatch,
    costDiff,
    statesSavedPct,
    speedupRatio,
  };
}
