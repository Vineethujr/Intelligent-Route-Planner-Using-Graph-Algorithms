import { RoadNetwork } from '../core/graph.js';

/**
 * Generates synthetic urban grid road networks for scaling & benchmarking
 * Dijkstra vs A* across different graph sizes (V, E).
 * Uses a seeded PRNG (Mulberry32) so benchmarks are reproducible.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateGridNetwork(rows = 10, cols = 10, seed = 42) {
  const rand = mulberry32(seed);
  const net = new RoadNetwork(`Synthetic ${rows}×${cols} Grid`);
  const spacingKm = 1.5;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const id = `r${r}c${c}`;
      // Slight organic jitter while keeping coordinates well-separated
      const jx = (rand() - 0.5) * 0.35;
      const jy = (rand() - 0.5) * 0.35;
      net.addNode({
        id,
        name: `Jct (${r + 1},${c + 1})`,
        district: r < rows / 2 ? 'South Sector' : 'North Sector',
        x: c * spacingKm + jx,
        y: r * spacingKm + jy,
        elevationM: Math.round(rand() * 45),
        hasTrafficLight: rand() > 0.25,
        hasEvCharger: rand() < 0.12,
      });
    }
  }

  let roadIdx = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const u = `r${r}c${c}`;
      // Horizontal road
      if (c + 1 < cols) {
        const v = `r${r}c${c + 1}`;
        const isHighway = r === Math.floor(rows * 0.75) || r === Math.floor(rows * 0.2);
        const isParkway = r === Math.floor(rows * 0.45);
        net.addRoad({
          id: `g_${roadIdx++}`,
          from: u,
          to: v,
          roadName: isHighway ? `Ring Hwy ${r}` : isParkway ? `Eco Pkwy ${r}` : `Ave ${r}`,
          roadType: isHighway ? 'highway' : isParkway ? 'parkway' : rand() > 0.4 ? 'arterial' : 'local',
          speedLimitKmh: isHighway ? 105 : isParkway ? 60 : 42 + Math.round(rand() * 20),
          curvature: 1.01 + rand() * 0.1,
          hasToll: isHighway && rand() < 0.45,
          tollCost: 1.25 + Math.round(rand() * 3) * 0.5,
          ecoFactor: isParkway ? 0.8 : isHighway ? 1.12 : 0.96 + rand() * 0.16,
          baseTraffic: 1.0 + rand() * (isHighway ? 0.45 : 0.95),
        });
      }
      // Vertical road
      if (r + 1 < rows) {
        const v = `r${r + 1}c${c}`;
        const isMajor = c === Math.floor(cols * 0.5) || c === Math.floor(cols * 0.15) || c === Math.floor(cols * 0.85);
        net.addRoad({
          id: `g_${roadIdx++}`,
          from: u,
          to: v,
          roadName: isMajor ? `Main St ${c}` : `Cross St ${c}`,
          roadType: isMajor ? 'arterial' : 'local',
          speedLimitKmh: isMajor ? 68 : 38 + Math.round(rand() * 18),
          curvature: 1.01 + rand() * 0.1,
          hasToll: isMajor && rand() < 0.15,
          tollCost: 1.5,
          ecoFactor: 0.94 + rand() * 0.18,
          baseTraffic: 1.0 + rand() * 0.85,
        });
      }
      // Occasional diagonal shortcut arterial
      if (r + 1 < rows && c + 1 < cols && rand() < 0.18) {
        const v = `r${r + 1}c${c + 1}`;
        net.addRoad({
          id: `g_${roadIdx++}`,
          from: u,
          to: v,
          roadName: `Diag Connector ${roadIdx}`,
          roadType: 'arterial',
          speedLimitKmh: 72,
          curvature: 1.02 + rand() * 0.06,
          hasToll: false,
          ecoFactor: 0.95,
          baseTraffic: 1.0 + rand() * 0.5,
        });
      }
    }
  }

  return {
    network: net,
    startId: 'r0c0',
    goalId: `r${rows - 1}c${cols - 1}`,
    altStartId: `r${rows - 1}c0`,
    altGoalId: `r0c${cols - 1}`,
  };
}
