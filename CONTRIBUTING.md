# Contributing to PathWise

Thanks for your interest in contributing to **PathWise**!

## Local Development

No build step or external dependencies are required — the project runs on standard ES Modules (Node.js ≥ 18) and vanilla HTML/CSS/JS.

```bash
# Run syntax checks across all JavaScript files
npm run check

# Run the unit & optimality test suite
npm test

# Run the Dijkstra vs A* CLI benchmark
npm run bench

# Serve the interactive web app locally
python -m http.server 4173
# Open http://127.0.0.1:4173
```

## Guidelines

1. **Preserve heuristic admissibility**: Any new routing objective or cost term added to `src/core/graph.js` must maintain `h(n, goal) <= trueCost(n, goal)` for all vehicle profiles and traffic conditions. Verify with `npm test`.
2. **Keep core algorithms UI-free**: `src/core/` and `src/data/` should never depend on DOM APIs so they stay testable in Node.js and reusable in CLI tools.
3. **Avoid unnecessary dependencies**: Keep the codebase clean, readable, and dependency-free unless there is a compelling reason.
4. **Match formatting**: Use LF line endings (configured in `.gitattributes`), 2-space indentation, and clear JSDoc/complexity comments on data structures and algorithms.

## Submitting a Pull Request

- Branch from `main` using a descriptive name (e.g., `feat/alt-landmarks` or `fix/ev-soc-edge-case`).
- Add or update unit tests in `tests/router.test.js` for behavioral or algorithmic changes.
- Confirm `npm run check` and `npm test` both pass before opening the PR.
