import test from 'node:test';
import assert from 'node:assert/strict';

import { MinHeap } from '../src/core/priorityQueue.js';
import { DEFAULT_CONSTRAINTS, euclideanKm } from '../src/core/graph.js';
import {
  dijkstra,
  astar,
  paretoSearch,
  compareAlgorithms,
  compareAllObjectives,
  routeWithWaypoint,
} from '../src/core/algorithms.js';
import { createMetroGridNetwork, applyTrafficScenario } from '../src/data/cityNetwork.js';
import { generateGridNetwork } from '../src/data/networkGenerator.js';

test('MinHeap maintains strict ascending order and tracks metrics', () => {
  const heap = new MinHeap((a, b) => a.f - b.f);
  const inputs = [12, 4, 19, 1, 7, 3, 15, 2, 2, 9];
  for (const val of inputs) {
    heap.push({ f: val });
  }
  const popped = [];
  while (!heap.isEmpty()) {
    popped.push(heap.pop().f);
  }
  assert.deepEqual(popped, [...inputs].sort((a, b) => a - b));
  assert.equal(heap.pushes, inputs.length);
  assert.equal(heap.pops, inputs.length);
  assert.ok(heap.maxSize >= 1 && heap.maxSize <= inputs.length);
});

test('Heuristic admissibility: h(u, v) <= true Dijkstra optimal cost for all objectives', () => {
  const net = createMetroGridNetwork();
  const objectives = ['fastest', 'shortest', 'cheapest', 'eco', 'multi'];
  const profiles = ['sedan', 'ev', 'truck'];
  const samplePairs = [
    ['AIR', 'TEC'],
    ['AIR', 'H3'],
    ['W4', 'N4'],
    ['N1', 'R4'],
    ['D1', 'E2'],
  ];

  for (const profile of profiles) {
    const constraints = { ...DEFAULT_CONSTRAINTS, vehicleProfile: profile };
    for (const obj of objectives) {
      for (const [start, goal] of samplePairs) {
        const optimal = dijkstra(net, start, goal, obj, constraints);
        assert.ok(optimal.found, `Expected path ${start}->${goal} (${profile}, ${obj})`);
        const h = net.getHeuristic(start, goal, obj, constraints);
        assert.ok(
          h <= optimal.metrics.objectiveCost + 1e-6,
          `Inadmissible heuristic for ${profile}/${obj} ${start}->${goal}: h=${h.toFixed(4)} > opt=${optimal.metrics.objectiveCost.toFixed(4)}`,
        );
      }
    }
  }
});

test('A* and Dijkstra return identical optimal costs across all objectives and scenarios', () => {
  const net = createMetroGridNetwork();
  const scenarios = ['free_flow', 'morning_rush', 'highway_incident', 'evening_gridlock'];
  const objectives = ['fastest', 'shortest', 'cheapest', 'eco', 'multi'];

  for (const scenario of scenarios) {
    applyTrafficScenario(net, scenario);
    for (const obj of objectives) {
      const cmp = compareAlgorithms(net, 'AIR', null, 'TEC', obj, DEFAULT_CONSTRAINTS, false);
      assert.ok(cmp.astar.found && cmp.dijkstra.found, `Path missing in ${scenario}/${obj}`);
      assert.ok(
        cmp.optimalMatch,
        `Cost mismatch in ${scenario}/${obj}: A*=${cmp.astar.metrics.objectiveCost} vs Dijkstra=${cmp.dijkstra.metrics.objectiveCost}`,
      );
      assert.ok(
        cmp.astar.metrics.exploredStates <= cmp.dijkstra.metrics.exploredStates,
        `A* expanded more states than Dijkstra in ${scenario}/${obj}: ${cmp.astar.metrics.exploredStates} > ${cmp.dijkstra.metrics.exploredStates}`,
      );
    }
  }
});

test('MetroGrid exhibits real trade-offs between Fastest, Shortest, Cheapest, and Eco routes', () => {
  const net = createMetroGridNetwork();
  applyTrafficScenario(net, 'morning_rush');

  const results = Object.fromEntries(
    compareAllObjectives(net, 'AIR', null, 'TEC', DEFAULT_CONSTRAINTS).map((x) => [x.objective, x.result]),
  );

  // Fastest beats Shortest on ETA during morning rush
  assert.ok(results.fastest.totalTimeMin <= results.shortest.totalTimeMin);
  // Shortest has minimum distance
  assert.ok(results.shortest.totalDistanceKm <= results.fastest.totalDistanceKm);
  assert.ok(results.shortest.totalDistanceKm <= results.eco.totalDistanceKm);
  // Cheapest has lower/equal monetary cost than Fastest (avoids expressway tolls)
  assert.ok(results.cheapest.totalCost <= results.fastest.totalCost);
  // Eco emits less/equal CO2 than Fastest
  assert.ok(results.eco.co2Grams <= results.fastest.co2Grams);
});

test('Avoid tolls constraint produces zero-toll route', () => {
  const net = createMetroGridNetwork();
  const res = astar(net, 'AIR', 'TEC', 'fastest', {
    ...DEFAULT_CONSTRAINTS,
    avoidTolls: true,
  });
  assert.ok(res.found);
  assert.equal(res.tollCount, 0);
  assert.equal(res.totalToll, 0);
});

test('Road closure forces dynamic rerouting around closed Skyway Bridge', () => {
  const net = createMetroGridNetwork();
  applyTrafficScenario(net, 'free_flow');
  const openRoute = astar(net, 'AIR', 'TEC', 'fastest', DEFAULT_CONSTRAINTS);
  assert.ok(openRoute.edges.includes('hwy_n2n3_fwd'));

  net.setEdgeClosed('hwy_n2n3_fwd', true, true);
  const rerouted = astar(net, 'AIR', 'TEC', 'fastest', DEFAULT_CONSTRAINTS);
  assert.ok(rerouted.found);
  assert.ok(!rerouted.edges.includes('hwy_n2n3_fwd'));
  assert.ok(rerouted.totalTimeMin > openRoute.totalTimeMin);
});

test('Truck profile respects no-truck downtown streets', () => {
  const net = createMetroGridNetwork();
  const res = astar(net, 'AIR', 'TEC', 'shortest', {
    ...DEFAULT_CONSTRAINTS,
    vehicleProfile: 'truck',
  });
  assert.ok(res.found);
  for (const edgeId of res.edges) {
    assert.equal(net.getEdge(edgeId).noTrucks, false, `Truck routed on restricted edge ${edgeId}`);
  }
});

test('Turn penalties strictly increase or keep ETA and avoid prohibited turns', () => {
  const net = createMetroGridNetwork();
  const noTurn = astar(net, 'AIR', 'TEC', 'fastest', {
    ...DEFAULT_CONSTRAINTS,
    turnPenaltiesEnabled: false,
  });
  const withTurn = astar(net, 'AIR', 'TEC', 'fastest', {
    ...DEFAULT_CONSTRAINTS,
    turnPenaltiesEnabled: true,
  });
  assert.ok(withTurn.totalTimeMin >= noTurn.totalTimeMin - 1e-6);

  // Verify prohibited left turn (dt_d1d2_ow -> dt_m2d2_rev) never occurs
  const throughDT = astar(net, 'D1', 'M2', 'shortest', DEFAULT_CONSTRAINTS);
  assert.ok(throughDT.found);
  for (let i = 0; i < throughDT.edges.length - 1; i += 1) {
    assert.ok(!(throughDT.edges[i] === 'dt_d1d2_ow' && throughDT.edges[i + 1] === 'dt_m2d2_rev'));
  }
});

test('Waypoint routing visits intermediate node in exact sequence', () => {
  const net = createMetroGridNetwork();
  const res = routeWithWaypoint(net, 'AIR', 'R2', 'TEC', 'astar', 'fastest', DEFAULT_CONSTRAINTS);
  assert.ok(res.found);
  assert.equal(res.nodes[0], 'AIR');
  assert.ok(res.nodes.includes('R2'));
  assert.equal(res.nodes[res.nodes.length - 1], 'TEC');
});

test('Pareto multi-criteria search returns non-dominated trade-off frontier', () => {
  const net = createMetroGridNetwork();
  applyTrafficScenario(net, 'morning_rush');
  const pareto = paretoSearch(net, 'AIR', 'TEC', DEFAULT_CONSTRAINTS, { maxResults: 10 });
  assert.ok(pareto.routes.length >= 2, `Expected multiple Pareto trade-offs, got ${pareto.routes.length}`);

  for (let i = 0; i < pareto.routes.length; i += 1) {
    for (let j = 0; j < pareto.routes.length; j += 1) {
      if (i === j) continue;
      const a = pareto.routes[i];
      const b = pareto.routes[j];
      const aDominatesB =
        a.totalTimeMin <= b.totalTimeMin + 1e-5 &&
        a.totalCost <= b.totalCost + 1e-5 &&
        a.co2Grams <= b.co2Grams + 1e-3 &&
        (a.totalTimeMin < b.totalTimeMin - 1e-5 ||
          a.totalCost < b.totalCost - 1e-5 ||
          a.co2Grams < b.co2Grams - 1e-3);
      assert.equal(aDominatesB, false, `Route ${i} dominates route ${j} in Pareto frontier!`);
    }
  }
});

test('A* significantly reduces explored states on a 14x14 synthetic grid', () => {
  const { network, startId, goalId } = generateGridNetwork(14, 14, 99);
  const cmp = compareAlgorithms(network, startId, null, goalId, 'shortest', DEFAULT_CONSTRAINTS, false);
  assert.ok(cmp.optimalMatch);
  assert.ok(
    cmp.statesSavedPct > 25,
    `Expected A* to prune >25% of states on 14x14 grid, got ${cmp.statesSavedPct.toFixed(1)}%`,
  );
  // Check straight-line triangle bound
  assert.ok(euclideanKm(network.getNode(startId), network.getNode(goalId)) <= cmp.astar.totalDistanceKm);
});
