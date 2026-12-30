# PathWise — Intelligent Route Planner

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-informational.svg)](#project-structure)

An interactive, constraint-aware route planner built with **zero-dependency JavaScript (ES Modules)**. PathWise models an urban road network as a directed weighted graph and compares **Dijkstra**, **A\* Search**, and **Multi-Criteria Pareto Search** under live traffic, tolls, road closures, and turn penalties.

![PathWise Route Planner showing A* exploration wave, live constraints, KPIs, and turn-by-turn directions](./Screenshot/01_Route_Planner.png)

---

## Quick Start

Only **Node.js ≥ 18** is required — no `npm install`, `venv`, or build step needed.

```bash
git clone https://github.com/<your-username>/<repo-name>.git
cd "<repo-name>"
npm start
```

`npm start` launches a local server and automatically opens **http://127.0.0.1:4173** in your browser. Press `Ctrl + C` to stop.

| Command | Description |
| :--- | :--- |
| `npm start` | Start the web app and open it in your browser |
| `npm run start:all` | Run syntax checks, tests, benchmark, and launch the app |
| `npm run check` | Syntax-check all JavaScript modules |
| `npm test` | Run all 11 unit & optimality tests |
| `npm run bench` | Run the Dijkstra vs A\* CLI benchmark |

---

## Screenshots

### Pareto Lab
Multi-criteria **Martins' Label-Setting Algorithm** plotting non-dominated trade-off routes across `(Time, Cost, CO₂)` simultaneously. Click any point or card to preview the route on the map.

![PathWise Pareto Lab scatter chart and non-dominated trade-off routes](./Screenshot/02_Pareto_Lab.png)

### Benchmark Studio
Synthetic urban grid benchmarks (`6×6` to `18×18`) comparing Dijkstra vs A\* explored states, heap operations, runtime, and optimality equivalence.

![PathWise Benchmark Studio grouped bar charts and metrics table](./Screenshot/03_Benchmark.png)

---

## Key Features

- **5 Routing Objectives**: **Fastest** (live ETA), **Shortest** (km), **Cheapest** (fuel/energy + tolls), **Eco-Friendly** (CO₂e), and **Multi-Criteria** (weighted sliders).
- **Exact Turn Penalties & Restrictions**: Edge-based state expansion `(nodeId, incomingEdgeId)` models straight, right, left, U-turn penalties, and prohibited turns optimally.
- **Live Constraints**: Traffic presets (*Free Flow*, *Morning Rush*, *Highway Incident*, *Evening Gridlock*), random traffic updates, road closures, and editable toll plazas.
- **Vehicle Profiles**: **Sedan (ICE)**, **Electric Vehicle (EV)** (50% toll discount, kWh & charge-stop guidance), and **Delivery Truck** (axle toll multiplier, no-truck streets).
- **Algorithm Playback**: Step-by-step animation comparing **A\*** and **Dijkstra** search frontiers with progressive route reveal from `A → B`.
- **Light & Dark Theme**: Automatically follows system preference with a manual header toggle.

---

## Algorithms & Complexity

| Algorithm | Data Structure | Time Complexity | Guarantee |
| :--- | :--- | :--- | :--- |
| **Dijkstra** | Binary Min-Heap | $O((V_s + E_s) \log V_s)$ | Exact global optimum |
| **A\* Search** | Binary Min-Heap + Admissible $h(n)$ | $O((V_s + E_s) \log V_s)$ worst-case | Exact global optimum |
| **Pareto Label-Setting** | Binary Min-Heap + Dominance Pruning | Bounded multi-objective frontier | Non-dominated trade-off set |

### Benchmark Highlights (`100%` Optimal Match)

| Grid | `V / E (dir)` | Objective | Dijkstra States | A\* States | States Saved |
| :--- | ---: | :--- | ---: | ---: | ---: |
| `6×6` | `36 / 126` | `shortest` | 112 | 27 | **75.9%** |
| `10×10` | `100 / 380` | `shortest` | 374 | 164 | **56.1%** |
| `14×14` | `196 / 798` | `shortest` | 793 | 329 | **58.5%** |
| `18×18` | `324 / 1332` | `shortest` | 1,329 | 793 | **40.3%** |

*Euclidean distance is tightly aligned with physical road distance (`shortest`), while admissible bounds for traffic-weighted time, cost, and emissions assume best-case highway speed, zero tolls, and free-flow traffic to stay 100% optimal.*

---

## Project Structure

```text
├── .github/
│   ├── ISSUE_TEMPLATE/         # Bug report & feature request templates
│   └── workflows/              # CI tests & GitHub Pages deployment
├── Screenshot/                 # App screenshots used in README
├── scripts/
│   ├── start.js                # Zero-dependency single-command server
│   └── benchmark.js            # CLI benchmark runner
├── src/
│   ├── core/
│   │   ├── priorityQueue.js    # Binary Min-Heap with operation counters
│   │   ├── graph.js            # Directed graph, turn model, cost & heuristic bounds
│   │   └── algorithms.js       # Dijkstra, A*, waypoint & Pareto search
│   ├── data/
│   │   ├── cityNetwork.js      # MetroGrid City (30 nodes, 113 directed edges)
│   │   └── networkGenerator.js # Seeded synthetic grid generator
│   └── ui/
│       ├── mapRenderer.js      # HiDPI interactive Canvas renderer & playback
│       ├── charts.js           # Responsive SVG Pareto & benchmark charts
│       └── app.js              # UI controller & live constraint editor
├── tests/
│   └── router.test.js          # 11 Node.js unit & optimality tests
├── index.html                  # App shell (Route Planner, Pareto Lab, Benchmark)
├── styles.css                  # Light/Dark semantic theme & responsive layout
├── package.json                # npm scripts
├── CONTRIBUTING.md             # Contribution guidelines
└── LICENSE                     # MIT License
```

---

## Deploying to GitHub Pages

1. Push this repository to the `main` branch on GitHub.
2. Go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. The workflow at [`.github/workflows/pages.yml`](./.github/workflows/pages.yml) deploys the app automatically.

## Contributing & License

Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md).
Licensed under the [MIT License](./LICENSE).
