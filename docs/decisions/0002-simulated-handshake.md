# 0002: The simulated adapter is bounded by a server handshake, not by who authored the mapping

## Status

accepted

## Context

The spec restricts the simulated WebMCP adapter to "the bundled benchmark" but also shows users replaying their own exported mappings against `accessiblemcp benchmark serve` with `--adapter simulated`. The real boundary is therefore the bundled server, not the mapping's author. The spec leaves the handshake mechanism undefined.

## Options

1. Gate simulated mode behind a CLI flag with a warning (trade-off: no technical bound; anyone can lie).
2. Require a handshake between runner and server: the benchmark server and fixture pages expose a versioned marker (`window.__accessiblemcpBenchmark`), and the simulated adapter refuses to run without it (trade-off: a hostile local page could fake the marker — accepted and documented; we do not claim this isolates hostile pages).
3. Only allow simulated inside `benchmark run` with a private server (trade-off: breaks the documented export-replay flow in spec §7).

## Decision

Option 2. The marker is `{ name: "accessiblemcp-benchmark", schemaVersion: "1.0.0" }`, served with the fixtures and verified by the runner before any simulated trace is recorded. Simulated traces are labeled Simulated WebMCP in every report. A page without the marker gets `unknown`/adapter-unsupported, never a simulation.

## Confidence

high

## Reversal signal

A second consumer of the simulated registry beyond the bundled fixtures appears. Then the marker needs an allowlist, and this decision reopens.

## Consequences

`benchmark serve` must serve the marker; the runner's simulated adapter depends only on the marker, not on fixture content. We document plainly that the handshake identifies the demo, not a trust boundary.
