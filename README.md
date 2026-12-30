# PathWise — Intelligent Route Planner Using Graph Algorithms

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-informational.svg)](#project-structure)

An interactive, constraint-aware route planning system built with clean, zero-dependency JavaScript (ES Modules). **PathWise** models an urban road network as a **directed weighted multigraph with edge-based turn-penalty state expansion** and demonstrates classical graph routing algorithms (**Dijkstra**, **A\* Search**, and **Martins' Multi-Criteria Label-Setting Pareto Search**) under live dynamic constraints.

## Quick Start

1. Install **Node.js ≥ 18** ([nodejs.org](https://nodejs.org/)).
2. Clone/open this project folder in a terminal (no `npm install` needed).
3. Run:
   ```bash
   npm start
   ```
   This starts the app and opens **http://127.0.0.1:4173** in your browser. Press `Ctrl + C` to stop.

## Key Features

- **5 Routing Objectives**
  - **Fastest**: Minimizes live ETA including dynamic traffic congestion and turn delays.
  - **Shortest**: Minimizes physical distance (km).
  - **Cheapest**: Minimizes total monetary cost (fuel/electricity + toll plazas).
  - **Eco-Friendly**: Minimizes estimated $\text{CO}_2\text{e}$ emissions considering speed-drag efficiency, elevation grade, stop-and-go congestion, and turn braking.
  - **Multi-Criteria**: Weighted normalized scalar blend across all four metrics with live sliders.
- **Exact Edge-Based Turn Penalties & Restrictions**
  - Expands states as `(nodeId, incomingEdgeId)` — the same technique used in production engines (OSRM, Valhalla, GraphHopper) — so straight, slight, right, left, and U-turn penalties and prohibited left turns are computed **optimally**, not approximated.
- **Multi-Criteria Pareto Frontier (Pareto Lab)**
  - Implements **Martins' Label-Setting Algorithm** to compute non-dominated optimal trade-off routes across `(Time, Cost, CO₂)` simultaneously, visualized in an interactive scatter chart with click-to-preview on the map.
- **Live Constraints & Vehicle Profiles**
  - Click any road segment directly on the map to adjust **traffic multiplier (1.0×–3.5×)**, **close/reopen the road**, or **toggle a toll plaza & price**.
  - Traffic presets: *Free Flow*, *Morning Rush*, *Highway Incident* (closes Skyway Bridge), *Evening Gridlock*, plus random live traffic updates.
  - Vehicle profiles: **Sedan (ICE)**, **Electric Vehicle (EV)** (regenerative braking, 50% toll discount, kWh tracking & charge-stop guidance), and **Delivery Truck** (axle toll multiplier, no-truck street restrictions, slower wide turns).
- **Algorithm Visualization & Empirical Benchmarking**
  - Animate **A\* vs Dijkstra** exploration waves step-by-step on the HiDPI pan/zoom map canvas with light/dark theme support.
  - **Benchmark Studio** runs synthetic `6×6` to `18×18` urban grids comparing states explored, heap operations, runtime (ms), and optimality equivalence.

## Example Trade-Offs (MetroGrid · Morning Rush · `AIR → TEC`)

| Objective | ETA | Distance | Total Cost | Tolls | Emissions ($\text{CO}_2\text{e}$) | Strategy |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **Fastest** | `14.68 min` | `21.24 km` | `$12.40` | `$8.50` | `3,681 g` | I-90 North Toll Expressway |
| **Shortest** | `45.62 min` | `17.48 km` | `$3.50` | `$0.00` | `3,309 g` | Downtown Main St (congested) |
| **Cheapest / Eco** | `21.25 min` | `20.75 km` | `$2.22` | `$0.00` | `2,101 g` | Riverfront Eco Parkway |

The **Pareto Lab** additionally surfaces **7 distinct non-dominated trade-off routes** across the city network.

## Empirical Benchmark (`npm run bench`)

Sample mean results across 5 runs on seeded synthetic urban grids (100% optimal match between A\* and Dijkstra):

| Grid | `V` / `E (dir)` | Objective | Dijkstra States | A\* States | States Saved | Dijkstra ms | A\* ms |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `6×6` | `36 / 126` | `shortest` | 112 | 27 | **75.9%** | 0.88 | 0.30 |
| `10×10` | `100 / 380` | `shortest` | 374 | 164 | **56.1%** | 3.19 | 1.47 |
| `14×14` | `196 / 798` | `shortest` | 793 | 329 | **58.5%** | 12.15 | 3.94 |
| `14×14` | `196 / 798` | `fastest` | 771 | 668 | **13.4%** | 6.19 | 4.80 |
| `18×18` | `324 / 1332` | `shortest` | 1,329 | 793 | **40.3%** | 9.71 | 6.16 |

*Why does A\* prune more aggressively on `shortest` than on `fastest`/`eco`?* Straight-line Euclidean distance is tight (`h(n) ≈ h*(n)`), while strictly admissible bounds for traffic-weighted time, cost, or emissions must assume best-case highway speed, zero tolls, and free-flow traffic everywhere.

## Complexity & Admissibility

| Algorithm | Data Structure | Time Complexity | Optimality |
| :--- | :--- | :--- | :--- |
| **Dijkstra** | Binary Min-Heap | $O((V_s + E_s) \log V_s)$ | Exact global optimum |
| **A\* Search** | Binary Min-Heap + Admissible $h(n)$ | $O((V_s + E_s) \log V_s)$ worst-case | Exact global optimum |
| **Pareto Label-Setting** | Binary Min-Heap + Dominance Pruning | Bounded multi-objective frontier | Non-dominated trade-off set |

Where $V_s$ is the edge-based state count (bounded by $E_{\text{dir}}$ when turn penalties are active). Heuristic bounds are cached once per vehicle profile in $O(E)$:

- `shortest`: $h(n) = \text{euclideanKm}(n, \text{goal})$
- `fastest`: $h(n) = \text{euclideanKm}(n, \text{goal}) \times \frac{60}{\max v_{\text{edge}}}$
- `cheapest`: $h(n) = \text{euclideanKm}(n, \text{goal}) \times c_{\min,\text{km}}$ (assumes zero tolls & best-case grade/efficiency)
- `eco`: $h(n) = \text{euclideanKm}(n, \text{goal}) \times e_{\min,\text{km}}$
- `multi`: convex combination of the normalized admissible lower bounds

## Project Structure

```text
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md       # Bug report template
│   │   └── feature_request.md  # Feature request template
│   └── workflows/
│       ├── ci.yml              # GitHub Actions CI (syntax, tests, benchmark)
│       └── pages.yml           # GitHub Pages static deployment workflow
├── index.html                  # App shell (Route Planner, Pareto Lab, Benchmark tabs)
├── styles.css                  # Light/Dark semantic theme, responsive grid & tables
├── package.json                # Scripts (check, test, bench, serve)
├── LICENSE                     # MIT License
├── CONTRIBUTING.md             # Contribution & admissibility guidelines
├── src/
│   ├── core/
│   │   ├── priorityQueue.js    # Binary Min-Heap with operation counters
│   │   ├── graph.js            # Directed RoadNetwork, turn classifier, cost & heuristic bounds
│   │   └── algorithms.js       # Dijkstra, A*, Waypoint routing, Martins' Pareto search
│   ├── data/
│   │   ├── cityNetwork.js      # MetroGrid City (30 nodes, 113 directed edges, scenarios)
│   │   └── networkGenerator.js # Seeded synthetic urban grid generator for benchmarking
│   └── ui/
│       ├── mapRenderer.js      # HiDPI interactive cartographic Canvas renderer
│       ├── charts.js           # Responsive SVG Pareto scatter & benchmark bar charts
│       └── app.js              # UI controller, edge editor, playback & tabs
├── scripts/
│   ├── start.js                # Single-command local server + browser auto-launcher
│   └── benchmark.js            # CLI benchmark runner
└── tests/
    └── router.test.js          # 11 Node.js unit & optimality tests
```

## How to Start the Project

No `venv`, `npm install`, or build step is needed — only **Node.js ≥ 18**.

1. **Install Node.js** (skip if already installed):
   - Windows: `winget install OpenJS.NodeJS.LTS`
   - macOS: `brew install node`
   - Or download from [nodejs.org](https://nodejs.org/)
2. **Open the project folder**:
   ```bash
   git clone https://github.com/<your-username>/<repo-name>.git
   cd "<repo-name>"
   ```
3. **Start with one command**:
   ```bash
   npm start
   ```
   Your browser opens **http://127.0.0.1:4173** automatically. Press `Ctrl + C` to stop.

**Other useful commands:**
```bash
npm run start:all   # Check + test + benchmark + start app
npm test            # Run unit tests (11 tests)
npm run bench       # Run Dijkstra vs A* CLI benchmark
```

## Deploying to GitHub Pages

A ready-to-use GitHub Actions workflow is included at [`.github/workflows/pages.yml`](./.github/workflows/pages.yml).

1. Push this repository to GitHub on the `main` branch.
2. Open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. The workflow automatically publishes `index.html`, `styles.css`, and `src/` to `https://<username>.github.io/<repo>/`.

## Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## License

Licensed under the [MIT License](./LICENSE).
