# 0003: "Visible" is an operational predicate, not a judgment call

## Status

accepted

## Context

Rules R03 and R04 hinge on whether guidance is visible before entry, and the spec says a hidden accessible description does not count — but never defines "visible." Without a fixed predicate, two implementers can return different verdicts for the same page.

## Options

1. Leave visibility to reviewer judgment (trade-off: irreproducible verdicts).
2. Define a DOM predicate and accept its blind spots (trade-off: a canvas-drawn or clipped instruction could pass or fail incorrectly; goes to `needs_review` via manual checks).
3. Delegate to axe-core (trade-off: axe checks contrast and rules, not this exact question; also spec limits axe to supplementary).

## Decision

Option 2. Guidance text is *visible* when every element carrying it is connected to the document, has a nonzero rendered box, is not `display:none`, not `visibility:hidden`, has computed opacity > 0, is not inside an `aria-hidden="true"` subtree, and is a descendant of the declared scope element. Whether the instruction sits inside the declared scope is part of the predicate (R03's scope is the field group). Edge cases the predicate gets wrong are review material, not verdicts.

## Confidence

medium-high — the predicate is coarse about off-screen and clipped content, which is why manual checks stay in the case READMEs.

## Reversal signal

A fixture where a correct, perceivable instruction is judged not visible (or the reverse) by the predicate. Add the case to engine controls and reopen.

## Consequences

`packages/browser` owns `isVisiblyRendered`. The methodology doc must publish the predicate verbatim so findings can be challenged.
