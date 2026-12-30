/**
 * Directed Weighted Road Network Graph Model
 *
 * Models intersections as vertices and directed road segments as edges.
 * Supports:
 *   - Edge-based turn penalties (straight / slight / right / left / U-turn)
 *   - Explicit intersection turn restrictions & custom penalty overrides
 *   - Live dynamic traffic multipliers & road closures
 *   - Vehicle profiles (Sedan ICE, Electric Vehicle, Heavy Truck)
 *   - Admissible lower-bound cost parameters for A* heuristic consistency
 */

export const VEHICLE_PROFILES = {
  sedan: {
    id: 'sedan',
    label: 'Sedan (ICE)',
    shortLabel: 'Sedan',
    fuelCostPerKm: 0.14,       // USD per km baseline (fuel)
    co2GramsPerKm: 132,        // g CO2/km baseline
    energyKwhPerKm: 0.0,
    speedFactor: 1.0,
    tollMultiplier: 1.0,
    turnPenaltyFactor: 1.0,
    weightClass: 'light',
    batteryCapacityKwh: null,
    description: 'Standard passenger car with fuel cost and tailpipe CO₂ model.',
  },
  ev: {
    id: 'ev',
    label: 'Electric Vehicle (EV)',
    shortLabel: 'EV',
    fuelCostPerKm: 0.045,      // USD per km electricity
    co2GramsPerKm: 28,         // g CO2e/km grid-average
    energyKwhPerKm: 0.175,     // kWh/km baseline
    speedFactor: 1.0,
    tollMultiplier: 0.5,       // Green-lane / EV toll discount
    turnPenaltyFactor: 0.9,    // Regenerative braking recovers some turn energy
    weightClass: 'light',
    batteryCapacityKwh: 8.5,   // Scaled city-trip demo battery budget for visible stop planning
    description: 'Regenerative braking, 50% toll discount, and kWh energy tracking.',
  },
  truck: {
    id: 'truck',
    label: 'Delivery Truck',
    shortLabel: 'Truck',
    fuelCostPerKm: 0.34,       // USD per km diesel
    co2GramsPerKm: 340,        // g CO2/km diesel heavy
    energyKwhPerKm: 0.0,
    speedFactor: 0.84,         // Slightly lower cruise speed
    tollMultiplier: 2.2,       // Commercial axle toll multiplier
    turnPenaltyFactor: 1.65,   // Wider turning radius & slower acceleration
    weightClass: 'heavy',
    batteryCapacityKwh: null,
    description: 'Heavy logistics vehicle with axle tolls, slower turns, and higher diesel use.',
  },
};

export const TURN_TYPES = {
  START: { key: 'start', label: 'Depart', basePenaltyMin: 0, ecoPenaltyG: 0 },
  STRAIGHT: { key: 'straight', label: 'Continue straight', basePenaltyMin: 0, ecoPenaltyG: 0 },
  SLIGHT_RIGHT: { key: 'slight_right', label: 'Bear right', basePenaltyMin: 0.12, ecoPenaltyG: 4 },
  SLIGHT_LEFT: { key: 'slight_left', label: 'Bear left', basePenaltyMin: 0.18, ecoPenaltyG: 6 },
  RIGHT: { key: 'right', label: 'Turn right', basePenaltyMin: 0.35, ecoPenaltyG: 14 },
  LEFT: { key: 'left', label: 'Turn left', basePenaltyMin: 0.78, ecoPenaltyG: 26 },
  U_TURN: { key: 'u_turn', label: 'Make a U-turn', basePenaltyMin: 2.1, ecoPenaltyG: 52 },
};

export const DEFAULT_CONSTRAINTS = {
  trafficEnabled: true,
  turnPenaltiesEnabled: true,
  avoidTolls: false,
  avoidHighways: false,
  avoidUTurns: true,
  vehicleProfile: 'sedan',
  // Multi-criteria normalized weights (sum normalized automatically inside cost fn)
  weights: {
    time: 0.4,
    distance: 0.15,
    cost: 0.25,
    eco: 0.2,
  },
};

/**
 * Euclidean distance in km between two graph nodes.
 */
export function euclideanKm(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Computes turn angle and classification from incoming edge vector to outgoing edge vector.
 * Returns signed angle in degrees in [-180, 180]:
 *   0° = straight, +90° = right turn (in canvas Y-down coordinates), -90° = left turn, ±180° = U-turn.
 * Note: In standard math Y-up vs screen Y-down, cross product sign flips.
 * We treat node (x, y) in geographic-north-up where +x = East, +y = North.
 */
export function classifyTurn(fromNode, viaNode, toNode, incomingEdge, outgoingEdge) {
  if (!incomingEdge) {
    return { ...TURN_TYPES.START, angleDeg: 0 };
  }
  if (incomingEdge.from === outgoingEdge.to) {
    return { ...TURN_TYPES.U_TURN, angleDeg: 180 };
  }

  // Incoming direction vector: from -> via
  const v1x = viaNode.x - fromNode.x;
  const v1y = viaNode.y - fromNode.y;
  // Outgoing direction vector: via -> to
  const v2x = toNode.x - viaNode.x;
  const v2y = toNode.y - viaNode.y;

  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (mag1 === 0 || mag2 === 0) {
    return { ...TURN_TYPES.STRAIGHT, angleDeg: 0 };
  }

  const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (mag1 * mag2)));
  const cross = v1x * v2y - v1y * v2x;
  // Positive angle = left turn in East(+x)/North(+y) coords; negate so + = right, - = left
  const angleDeg = -Math.atan2(cross, dot * mag1 * mag2) * (180 / Math.PI);
  const absAngle = Math.abs(angleDeg);

  if (absAngle <= 25) return { ...TURN_TYPES.STRAIGHT, angleDeg };
  if (absAngle >= 145) return { ...TURN_TYPES.U_TURN, angleDeg };
  if (absAngle <= 55) {
    return { ...(angleDeg > 0 ? TURN_TYPES.SLIGHT_RIGHT : TURN_TYPES.SLIGHT_LEFT), angleDeg };
  }
  return { ...(angleDeg > 0 ? TURN_TYPES.RIGHT : TURN_TYPES.LEFT), angleDeg };
}

/**
 * Computes road efficiency factor based on speed limit and road type.
 * Urban arteries near 50-70 km/h are typically most fuel/CO2 efficient;
 * very slow stop-and-go or very high highway speeds increase consumption.
 */
function speedEfficiencyFactor(effectiveSpeedKmh) {
  if (effectiveSpeedKmh <= 0) return 2.5;
  if (effectiveSpeedKmh < 25) return 1.55 - (effectiveSpeedKmh / 25) * 0.28;
  if (effectiveSpeedKmh <= 72) return 0.92 + Math.abs(effectiveSpeedKmh - 56) * 0.008;
  // Aerodynamic drag penalty above 72 km/h
  const excess = effectiveSpeedKmh - 72;
  return 1.05 + (excess / 45) * 0.32;
}

/**
 * RoadNetwork encapsulates nodes, directed edges, live traffic/closures,
 * and exact cost/metric evaluation used consistently across all algorithms.
 */
export class RoadNetwork {
  constructor(name = 'MetroGrid') {
    this.name = name;
    /** @type {Map<string, object>} */
    this.nodes = new Map();
    /** @type {Map<string, object>} */
    this.edges = new Map();
    /** @type {Map<string, object[]>} */
    this.adjacency = new Map();
    /** @type {Map<string, object[]>} */
    this.incoming = new Map();
    /** @type {Map<string, { restricted?: boolean, extraPenaltyMin?: number }>} */
    this.turnOverrides = new Map();
    // Live mutable state separate from static topology for instant resets
    /** @type {Map<string, number>} edgeId -> traffic multiplier (>= 1.0) */
    this.traffic = new Map();
    /** @type {Set<string>} */
    this.closedEdges = new Set();
    /** @type {Map<string, boolean>} edgeId -> override hasToll */
    this.tollOverrides = new Map();
    /** @type {Map<string, number>} edgeId -> override tollCost */
    this.tollCostOverrides = new Map();

    // Cached heuristic bounds per vehicle profile (invalidated when graph topology changes)
    this._boundsCache = new Map();
  }

  addNode(node) {
    this.nodes.set(node.id, {
      id: node.id,
      name: node.name || node.id,
      district: node.district || 'Central',
      x: node.x,
      y: node.y,
      elevationM: node.elevationM ?? 0,
      type: node.type || 'intersection', // 'intersection' | 'hub' | 'ev_charger' | 'airport' | 'port'
      hasEvCharger: Boolean(node.hasEvCharger),
      hasTrafficLight: node.hasTrafficLight ?? true,
    });
    if (!this.adjacency.has(node.id)) this.adjacency.set(node.id, []);
    if (!this.incoming.has(node.id)) this.incoming.set(node.id, []);
    this._boundsCache.clear();
  }

  /**
   * Adds a directed road edge. Guarantees distanceKm >= euclideanKm(from, to)
   * so geometric heuristics remain strictly admissible.
   */
  addDirectedEdge(edge) {
    const fromNode = this.nodes.get(edge.from);
    const toNode = this.nodes.get(edge.to);
    if (!fromNode || !toNode) {
      throw new Error(`Cannot add edge ${edge.id}: missing node (${edge.from} -> ${edge.to})`);
    }
    const straightKm = euclideanKm(fromNode, toNode);
    const curvature = edge.curvature ?? 1.04;
    const distanceKm = Math.max(straightKm, edge.distanceKm ?? straightKm * curvature);
    const elevationGainM = edge.elevationGainM ?? Math.max(-35, (toNode.elevationM - fromNode.elevationM));
    const speedLimitKmh = edge.speedLimitKmh ?? 50;

    const record = {
      id: edge.id,
      from: edge.from,
      to: edge.to,
      roadName: edge.roadName || `${edge.from}-${edge.to}`,
      roadType: edge.roadType || 'arterial', // 'highway' | 'arterial' | 'local' | 'parkway' | 'bridge'
      distanceKm: Number(distanceKm.toFixed(4)),
      speedLimitKmh,
      baseTimeMin: (distanceKm / speedLimitKmh) * 60,
      hasToll: Boolean(edge.hasToll),
      tollCost: edge.hasToll ? (edge.tollCost ?? 2.5) : 0,
      ecoFactor: edge.ecoFactor ?? 1.0,
      elevationGainM,
      isOneWay: Boolean(edge.isOneWay),
      lanes: edge.lanes ?? 2,
      noTrucks: Boolean(edge.noTrucks),
      baseTraffic: edge.baseTraffic ?? 1.0,
    };

    this.edges.set(record.id, record);
    this.adjacency.get(record.from).push(record);
    this.incoming.get(record.to).push(record);
    this.traffic.set(record.id, record.baseTraffic);
    this._boundsCache.clear();
    return record;
  }

  /**
   * Adds a bidirectional road (creates two directed edges with reverse elevation gain).
   */
  addRoad(spec) {
    const fwd = this.addDirectedEdge({
      ...spec,
      id: `${spec.id}_fwd`,
      from: spec.from,
      to: spec.to,
      isOneWay: false,
    });
    const rev = this.addDirectedEdge({
      ...spec,
      id: `${spec.id}_rev`,
      from: spec.to,
      to: spec.from,
      elevationGainM: -(spec.elevationGainM ?? 0),
      isOneWay: false,
    });
    return [fwd, rev];
  }

  setTurnOverride(fromEdgeId, toEdgeId, rule) {
    this.turnOverrides.set(`${fromEdgeId}|${toEdgeId}`, rule);
  }

  getNode(id) {
    return this.nodes.get(id);
  }

  getEdge(id) {
    return this.edges.get(id);
  }

  getOutgoingEdges(nodeId) {
    return this.adjacency.get(nodeId) || [];
  }

  /**
   * Finds the paired opposite-direction edge if it exists.
   */
  getOppositeEdge(edgeId) {
    if (edgeId.endsWith('_fwd')) return this.edges.get(edgeId.slice(0, -4) + '_rev');
    if (edgeId.endsWith('_rev')) return this.edges.get(edgeId.slice(0, -4) + '_fwd');
    return undefined;
  }

  getTrafficMultiplier(edgeId) {
    return this.traffic.get(edgeId) ?? 1.0;
  }

  setTraffic(edgeId, multiplier, syncOpposite = false) {
    const clamped = Math.max(1.0, Math.min(4.0, multiplier));
    this.traffic.set(edgeId, clamped);
    if (syncOpposite) {
      const opp = this.getOppositeEdge(edgeId);
      if (opp) this.traffic.set(opp.id, clamped);
    }
  }

  isEdgeClosed(edgeId) {
    return this.closedEdges.has(edgeId);
  }

  setEdgeClosed(edgeId, closed, syncOpposite = true) {
    const apply = (id) => {
      if (closed) this.closedEdges.add(id);
      else this.closedEdges.delete(id);
    };
    apply(edgeId);
    if (syncOpposite) {
      const opp = this.getOppositeEdge(edgeId);
      if (opp) apply(opp.id);
    }
  }

  getEdgeToll(edge) {
    const hasToll = this.tollOverrides.has(edge.id)
      ? this.tollOverrides.get(edge.id)
      : edge.hasToll;
    if (!hasToll) return { hasToll: false, tollCost: 0 };
    const tollCost = this.tollCostOverrides.has(edge.id)
      ? this.tollCostOverrides.get(edge.id)
      : (edge.tollCost || 2.5);
    return { hasToll: true, tollCost };
  }

  setEdgeToll(edgeId, hasToll, tollCost = 3.0, syncOpposite = true) {
    const apply = (id) => {
      this.tollOverrides.set(id, hasToll);
      if (hasToll) this.tollCostOverrides.set(id, tollCost);
    };
    apply(edgeId);
    if (syncOpposite) {
      const opp = this.getOppositeEdge(edgeId);
      if (opp) apply(opp.id);
    }
  }

  resetLiveState() {
    this.closedEdges.clear();
    this.tollOverrides.clear();
    this.tollCostOverrides.clear();
    for (const [id, edge] of this.edges) {
      this.traffic.set(id, edge.baseTraffic);
    }
  }

  /**
   * Computes strictly admissible lower-bound rates per km across all edges
   * for the given vehicle profile, ensuring A* never overestimates true cost.
   */
  getHeuristicBounds(vehicleProfileId = 'sedan') {
    const cached = this._boundsCache.get(vehicleProfileId);
    if (cached) return cached;

    const profile = VEHICLE_PROFILES[vehicleProfileId] || VEHICLE_PROFILES.sedan;
    let maxSpeedKmh = 0;
    let minEcoFactor = Infinity;
    let minElevationFactor = 0.85; // Conservative downhill regenerative/gravity savings bound

    for (const edge of this.edges.values()) {
      const spd = edge.speedLimitKmh * profile.speedFactor;
      if (spd > maxSpeedKmh) maxSpeedKmh = spd;
      if (edge.ecoFactor < minEcoFactor) minEcoFactor = edge.ecoFactor;
    }

    if (maxSpeedKmh <= 0) maxSpeedKmh = 100;
    if (!Number.isFinite(minEcoFactor)) minEcoFactor = 1.0;

    // Lowest possible speedEfficiencyFactor in our formula is ~0.92
    const minSpeedEff = 0.90;
    // Smallest possible fuel cost per km (no traffic, downhill savings, best eco factor)
    const minCostPerKm = profile.fuelCostPerKm * minSpeedEff * minElevationFactor * Math.min(1.0, minEcoFactor);
    const minEcoPerKm = profile.co2GramsPerKm * minSpeedEff * minElevationFactor * minEcoFactor;
    const minTimePerKm = 60 / maxSpeedKmh;

    const bounds = {
      maxSpeedKmPerMin: maxSpeedKmh / 60,
      minTimePerKm,
      minCostPerKm,
      minEcoPerKm,
    };
    this._boundsCache.set(vehicleProfileId, bounds);
    return bounds;
  }

  /**
   * Evaluates all costs/metrics for traversing `outgoingEdge` arriving via `incomingEdge`.
   * Returns null if the transition is prohibited by constraints/closures/turn restrictions.
   */
  evaluateTransition(incomingEdge, outgoingEdge, constraints = DEFAULT_CONSTRAINTS) {
    if (this.closedEdges.has(outgoingEdge.id)) return null;

    const profile = VEHICLE_PROFILES[constraints.vehicleProfile] || VEHICLE_PROFILES.sedan;
    if (profile.weightClass === 'heavy' && outgoingEdge.noTrucks) return null;
    if (constraints.avoidHighways && outgoingEdge.roadType === 'highway') return null;

    const { hasToll, tollCost: rawToll } = this.getEdgeToll(outgoingEdge);
    if (constraints.avoidTolls && hasToll) return null;

    const fromNode = incomingEdge ? this.nodes.get(incomingEdge.from) : null;
    const viaNode = this.nodes.get(outgoingEdge.from);
    const toNode = this.nodes.get(outgoingEdge.to);

    const turn = classifyTurn(fromNode, viaNode, toNode, incomingEdge, outgoingEdge);

    // Check explicit intersection turn override
    const overrideKey = incomingEdge ? `${incomingEdge.id}|${outgoingEdge.id}` : null;
    const override = overrideKey ? this.turnOverrides.get(overrideKey) : null;
    if (override?.restricted) return null;

    // Prevent U-turns when configured
    if (constraints.avoidUTurns && turn.key === 'u_turn') return null;

    // Traffic multiplier (never < 1.0 so baseTimeMin remains an admissible lower bound)
    const trafficMult = constraints.trafficEnabled ? this.getTrafficMultiplier(outgoingEdge.id) : 1.0;

    // Edge travel time
    const freeFlowSpeedKmh = outgoingEdge.speedLimitKmh * profile.speedFactor;
    const effectiveSpeedKmh = freeFlowSpeedKmh / trafficMult;
    const edgeTimeMin = (outgoingEdge.distanceKm / effectiveSpeedKmh) * 60;

    // Turn penalty time (scaled by vehicle type and mild signal delay)
    let turnPenaltyMin = 0;
    let turnEcoG = 0;
    if (constraints.turnPenaltiesEnabled && incomingEdge) {
      const signalMult = viaNode.hasTrafficLight ? 1.0 : 0.65;
      turnPenaltyMin = (turn.basePenaltyMin * signalMult + (override?.extraPenaltyMin ?? 0)) * profile.turnPenaltyFactor;
      turnEcoG = turn.ecoPenaltyG * (profile.weightClass === 'heavy' ? 1.9 : profile.id === 'ev' ? 0.35 : 1.0);
    }

    // Road elevation impact: slight uphill penalty, mild downhill savings (capped >= 0.85 for admissibility)
    const grade = outgoingEdge.distanceKm > 0 ? outgoingEdge.elevationGainM / (outgoingEdge.distanceKm * 1000) : 0;
    const elevFactor = Math.max(0.85, Math.min(1.45, 1.0 + grade * 4.2));

    // Speed + stop-and-go congestion efficiency factor
    const speedEff = speedEfficiencyFactor(effectiveSpeedKmh);
    const congestionFuelPenalty = trafficMult > 1.25 ? 1 + (trafficMult - 1.25) * 0.14 : 1.0;

    // Energy / fuel cost
    const fuelCost = outgoingEdge.distanceKm
      * profile.fuelCostPerKm
      * speedEff
      * elevFactor
      * Math.min(1.25, outgoingEdge.ecoFactor)
      * congestionFuelPenalty;

    const tollCost = hasToll ? rawToll * profile.tollMultiplier : 0;
    const totalCost = fuelCost + tollCost;

    // Emissions (g CO2e)
    const co2Grams = outgoingEdge.distanceKm
      * profile.co2GramsPerKm
      * speedEff
      * elevFactor
      * outgoingEdge.ecoFactor
      * congestionFuelPenalty
      + turnEcoG;

    // EV energy consumption (kWh)
    const energyKwh = profile.id === 'ev'
      ? outgoingEdge.distanceKm * profile.energyKwhPerKm * speedEff * elevFactor * outgoingEdge.ecoFactor
      : 0;

    return {
      edge: outgoingEdge,
      turn,
      isRestrictedOverride: false,
      trafficMult,
      hasToll,
      tollCost,
      fuelCost,
      totalCost,
      distanceKm: outgoingEdge.distanceKm,
      edgeTimeMin,
      turnPenaltyMin,
      totalTimeMin: edgeTimeMin + turnPenaltyMin,
      co2Grams,
      energyKwh,
      effectiveSpeedKmh,
      turnExtraPenalty: override?.extraPenaltyMin ?? 0,
    };
  }

  /**
   * Normalizes multi-criteria objective weights so they sum to 1.
   */
  normalizeWeights(weights = DEFAULT_CONSTRAINTS.weights) {
    const t = Math.max(0, weights.time ?? 0);
    const d = Math.max(0, weights.distance ?? 0);
    const c = Math.max(0, weights.cost ?? 0);
    const e = Math.max(0, weights.eco ?? 0);
    const sum = t + d + c + e;
    if (sum <= 0) return { time: 0.4, distance: 0.15, cost: 0.25, eco: 0.2 };
    return { time: t / sum, distance: d / sum, cost: c / sum, eco: e / sum };
  }

  /**
   * Scalar edge objective value for the selected routing objective.
   * Multi-criteria normalizes each metric to approximate per-km scale so sliders behave intuitively.
   */
  getScalarCost(transition, objective, weights) {
    switch (objective) {
      case 'fastest':
        return transition.totalTimeMin;
      case 'shortest':
        return transition.distanceKm;
      case 'cheapest':
        return transition.totalCost;
      case 'eco':
        return transition.co2Grams;
      case 'multi': {
        const w = this.normalizeWeights(weights);
        // Scale to roughly comparable units (~1 unit per km under typical urban driving)
        const nTime = transition.totalTimeMin / 1.15;     // ~1.15 min/km typical
        const nDist = transition.distanceKm;               // 1.0 km/km
        const nCost = transition.totalCost / 0.28;         // ~$0.28/km typical
        const nEco = transition.co2Grams / 150;            // ~150 g/km typical
        return w.time * nTime + w.distance * nDist + w.cost * nCost + w.eco * nEco;
      }
      default:
        return transition.totalTimeMin;
    }
  }

  /**
   * Admissible & consistent heuristic h(node, goal) for A* search.
   * Guaranteed <= exact remaining cost under all traffic multipliers and turn penalties.
   */
  getHeuristic(nodeId, goalId, objective, constraints = DEFAULT_CONSTRAINTS) {
    if (nodeId === goalId) return 0;
    const node = this.nodes.get(nodeId);
    const goal = this.nodes.get(goalId);
    if (!node || !goal) return 0;

    const distKm = euclideanKm(node, goal);
    const bounds = this.getHeuristicBounds(constraints.vehicleProfile);

    switch (objective) {
      case 'fastest':
        return distKm * bounds.minTimePerKm;
      case 'shortest':
        return distKm;
      case 'cheapest':
        return distKm * bounds.minCostPerKm;
      case 'eco':
        return distKm * bounds.minEcoPerKm;
      case 'multi': {
        const w = this.normalizeWeights(constraints.weights);
        const hTime = (distKm * bounds.minTimePerKm) / 1.15;
        const hDist = distKm;
        const hCost = (distKm * bounds.minCostPerKm) / 0.28;
        const hEco = (distKm * bounds.minEcoPerKm) / 150;
        return w.time * hTime + w.distance * hDist + w.cost * hCost + w.eco * hEco;
      }
      default:
        return distKm * bounds.minTimePerKm;
    }
  }

  /**
   * Returns aggregate graph statistics.
   */
  getStats() {
    let highwayCount = 0;
    let tollCount = 0;
    let closedCount = this.closedEdges.size;
    let congestedCount = 0;
    for (const edge of this.edges.values()) {
      if (edge.roadType === 'highway') highwayCount += 1;
      if (this.getEdgeToll(edge).hasToll) tollCount += 1;
      if (this.getTrafficMultiplier(edge.id) >= 1.6) congestedCount += 1;
    }
    return {
      nodes: this.nodes.size,
      directedEdges: this.edges.size,
      turnRestrictions: this.turnOverrides.size,
      highwayEdges: highwayCount,
      tollEdges: tollCount,
      closedEdges: closedCount,
      congestedEdges: congestedCount,
    };
  }
}
