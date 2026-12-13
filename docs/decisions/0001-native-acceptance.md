# 0001: Native WebMCP acceptance is defined per pinned build, not per stable channel

## Status

accepted

## Context

WebMCP is a draft Community Group Report that has already moved twice in 2026 (`navigator.modelContext` deprecated for `document.modelContext` in Chrome 150; the declarative form removed from the draft on 2026-10-27). Chrome's origin trial ran M149–M156 with ship/extend/pull undecided, and WebKit filed a formal opposition in June 2026. The spec's Gate 5 requires native evidence and states a simulated run alone cannot satisfy native release acceptance — but it does not say what happens if no stable browser ships the API.

## Options

1. Block release until stable Chrome ships WebMCP (trade-off: could block forever).
2. Accept native evidence from any Canary with a flag (trade-off: weakest evidence, churn).
3. Define native acceptance as evidence recorded on at least one pinned Chromium build (channel, version, flags/trial token documented in the compatibility matrix); treat stable-channel availability as a coverage-table entry and leave the ship decision to the owner.

## Decision

Option 3. Native evidence must name the exact browser build, platform, launch flags, and the API location the probe found (`document.modelContext`, `navigator.modelContext`, or both). Each native trace in a report is labeled with this provenance. Simulated traces are always labeled Simulated WebMCP and never count as native.

## Confidence

medium — the API could stabilize faster than expected, making this look overcautious; that is acceptable.

## Reversal signal

A W3C standards-position change from WebKit or a Chrome stable release note shipping WebMCP unflagged. Either event reopens this record.

## Consequences

Gate 2 and Gate 5 can close on documented Canary/beta evidence. The compatibility matrix becomes a required artifact, not a nicety. We accept the risk of shipping "native" evidence from a build no one else runs, mitigated by pinning and full provenance.
