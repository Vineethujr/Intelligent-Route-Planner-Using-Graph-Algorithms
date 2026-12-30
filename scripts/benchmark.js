import { DEFAULT_CONSTRAINTS } from '../src/core/graph.js';
import { compareAlgorithms } from '../src/core/algorithms.js';
import { generateGridNetwork } from '../src/data/networkGenerator.js';

const SIZES = [6, 10, 14, 18];
const OBJECTIVES = ['fastest', 'shortest', 'cheapest', 'eco'];

console.log('=== PathWise Routing Engine — Empirical Benchmark ===\n');
console.log(
  ['Grid', 'V', 'E (dir)', 'Objective', 'Dijkstra States', 'A* States', 'Saved %', 'Dijk ms', 'A* ms', 'Optimal']
    .map((h) => h.padEnd(11))
    .join(' | '),
);
console.log('-'.repeat(132));

for (const n of SIZES) {
  const { network, startId, goalId } = generateGridNetwork(n, n, 42 + n);
  const stats = network.getStats();
  for (const obj of OBJECTIVES) {
    // Warm up once for JIT fairness
    compareAlgorithms(network, startId, null, goalId, obj, DEFAULT_CONSTRAINTS, false);
    const runs = 5;
    let dMs = 0;
    let aMs = 0;
    let cmp;
    for (let i = 0; i < runs; i += 1) {
      cmp = compareAlgorithms(network, startId, null, goalId, obj, DEFAULT_CONSTRAINTS, false);
      dMs += cmp.dijkstra.metrics.runtimeMs;
      aMs += cmp.astar.metrics.runtimeMs;
    }
    console.log(
      [
        `${n}x${n}`,
        String(stats.nodes),
        String(stats.directedEdges),
        obj,
        String(cmp.dijkstra.metrics.exploredStates),
        String(cmp.astar.metrics.exploredStates),
        `${cmp.statesSavedPct.toFixed(1)}%`,
        (dMs / runs).toFixed(2),
        (aMs / runs).toFixed(2),
        cmp.optimalMatch ? 'YES' : 'DIFF',
      ]
        .map((c) => c.padEnd(11))
        .join(' | '),
    );
  }
}
