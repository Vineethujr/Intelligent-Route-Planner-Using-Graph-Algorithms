# PathWise — Intelligent Route Planner Using Graph Algorithms

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-informational.svg)](#project-structure)

An interactive, constraint-aware route planning system built with clean, zero-dependency JavaScript (ES Modules). **PathWise** models an urban road network as a **directed weighted multigraph with edge-based turn-penalty state expansion** and demonstrates classical graph routing algorithms (**Dijkstra**, **A\* Search**, and **Martins' Multi-Criteria Label-Setting Pareto Search**) under live dynamic constraints.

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
│   └── benchmark.js            # CLI benchmark runner
└── tests/
    └── router.test.js          # 11 Node.js unit & optimality tests
```

## How to Run Step by Step

> **Note:** This project has **zero external dependencies** and requires **no build step** or `npm install`.

### Prerequisites
- **Node.js ≥ 18** (for running syntax checks, unit tests, and the CLI benchmark)
- A local static file server to run the web UI (choose any one):
  - **Python 3** (recommended, pre-installed on most systems)
  - **Node.js `npx serve`** (via `npm run serve`)
  - **VS Code Live Server** extension
- Any modern web browser (Chrome, Edge, Firefox, or Safari)

### Step 1: Clone or Download the Repository

```bash
git clone https://github.com/<your-username>/<repo-name>.git
cd "<repo-name>"
```

If you already have the project folder locally, open a terminal (PowerShell, Command Prompt, Bash, or VS Code Terminal) inside the project root directory.

### Step 2: Verify Prerequisites

```bash
node --version      # Should print v18.0.0 or higher
python --version    # Optional — used to serve the web app (use python3 on macOS/Linux)
```

### Step 3: Run Syntax Checks (Optional)

Verify all JavaScript ES modules parse cleanly:

```bash
npm run check
```

### Step 4: Run the Unit & Optimality Tests (Optional)

Confirm Min-Heap behavior, heuristic admissibility, A\* vs Dijkstra optimality equivalence, live constraints, and Pareto non-dominance:

```bash
npm test
```

### Step 5: Run the CLI Benchmark (Optional)

Compare Dijkstra and A\* across synthetic `6×6` to `18×18` urban grids:

```bash
npm run bench
```

### Step 6: Start the Local Web Server

Because the app uses ES Modules (`<script type="module">`), **do not** double-click `index.html` (`file://` blocks module imports in browsers). Start a local HTTP server instead using **one** of these options:

- **Option A — Python (Recommended)**
  ```bash
  # Windows (PowerShell / CMD)
  python -m http.server 4173

  # macOS / Linux
  python3 -m http.server 4173
  ```
- **Option B — Node.js (`npm run serve`)**
  ```bash
  npm run serve
  ```
- **Option C — VS Code Live Server**
  Right-click `index.html` in VS Code and select **Open with Live Server**.

### Step 7: Open the App in Your Browser

Navigate to:

```text
http://127.0.0.1:4173
```

*(If using VS Code Live Server, it opens automatically — typically at `http://127.0.0.1:5500`.)*

### Step 8: Explore the Features

1. **Route Planner tab**: Pick **Start**, optional **Via**, and **Destination** nodes (or click directly on the map). Switch objectives (**Fastest**, **Shortest**, **Cheapest**, **Eco-Friendly**, **Multi-Criteria**) and vehicle profiles (**Sedan**, **EV**, **Truck**).
2. **Edit Live Constraints**: Click any **road segment** on the map to adjust its traffic level (`1.0×`–`3.5×`), close/reopen the road, or toggle a toll plaza — the route updates immediately.
3. **Animate Search**: Select `Compare A* vs Dijkstra` and click **Animate** (or **Step**) above the map to watch the exploration waves side by side.
4. **Pareto Lab tab**: Inspect the interactive Time vs Cost vs CO₂ scatter chart of non-dominated routes and click any card/bubble to preview it on the map.
5. **Benchmark tab**: Choose a grid size (or **Full Suite**) and click **Run Benchmark** to see live bar charts and state-pruning statistics.

### Stopping the Server

Press `Ctrl + C` in the terminal running the server.

### Troubleshooting

- **Blank page or CORS/module error**: Make sure you opened `http://127.0.0.1:4173` via a local server rather than `file:///.../index.html`.
- **Port `4173` already in use**: Start Python on another port, e.g. `python -m http.server 8080`, then open `http://127.0.0.1:8080`.
- **`python` not found on macOS/Linux**: Use `python3 -m http.server 4173` or `npm run serve`.

## Deploying to GitHub Pages

A ready-to-use GitHub Actions workflow is included at [`.github/workflows/pages.yml`](./.github/workflows/pages.yml).

1. Push this repository to GitHub on the `main` branch.
2. Open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. The workflow automatically publishes `index.html`, `styles.css`, and `src/` to `https://<username>.github.io/<repo>/`.

## Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## License

Licensed under the [MIT License](./LICENSE).
