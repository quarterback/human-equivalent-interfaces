import {
  RULE_SET_VERSION,
  type Check,
  type EvidenceState,
  type Finding,
  type ReviewedException,
  type SideObservation,
  type Verdict,
} from "@accessiblemcp/contracts";

/**
 * The verdict algebra (spec §3, published in docs/rule-catalog.md).
 *
 *   agent\human  present            absent             unknown              not_applicable
 *   present      equivalent         agent_advantage    insufficient_evidence  (excluded)
 *   absent       human_advantage    needs_review+both  insufficient_evidence  (excluded)
 *   unknown      insufficient       insufficient       insufficient          (excluded)
 *   not_applic.  (excluded)         (excluded)         (excluded)            (excluded)
 *
 * `intentional_difference` is never produced by this table; it is applied
 * afterwards by matchException when a reviewed, unexpired exception matches.
 * Unknown evidence can never be waived into a pass.
 */

export interface AlgebraInput {
  check: Check;
  agent: SideObservation;
  human: SideObservation;
  now?: Date;
}

export interface RuleDefinition {
  id: string;
  version: string;
  /** Named requirement text used in findings and the rule catalog. */
  requirement: string;
  /** Suggested correction template used when one side is missing. */
  correction: string;
  scope: string;
}

export const RULES: Record<string, RuleDefinition> = {
  R01: {
    id: "R01",
    version: RULE_SET_VERSION,
    requirement: "capability discoverable in the declared complete region",
    correction: "Expose the capability as a named control in the declared region, or record a reviewed exception.",
    scope: "declared account-actions region",
  },
  R02: {
    id: "R02",
    version: RULE_SET_VERSION,
    requirement: "task completable by keyboard within the action budget",
    correction: "Provide keyboard-operable native controls or a keyboard-accessible grid pattern.",
    scope: "target widget",
  },
  R03: {
    id: "R03",
    version: RULE_SET_VERSION,
    requirement: "guidance required before entry is available before entry",
    correction: "Show the required instruction before entry and associate it with the field.",
    scope: "declared field group before entry",
  },
  R04: {
    id: "R04",
    version: RULE_SET_VERSION,
    requirement: "upload restrictions disclosed before file selection",
    correction: "Associate visible type and size guidance with the control before selection.",
    scope: "upload control before selection",
  },
  R05: {
    id: "R05",
    version: RULE_SET_VERSION,
    requirement: "precommit review and cancellation preserved",
    correction: "Present price and effective date before commitment and keep decline non-destructive.",
    scope: "plan change review step",
  },
  R06: {
    id: "R06",
    version: RULE_SET_VERSION,
    requirement: "status exposed programmatically without moving focus",
    correction: "Update a preexisting role=status region and keep focus stable.",
    scope: "post-action status",
  },
  R07: {
    id: "R07",
    version: RULE_SET_VERSION,
    requirement: "errors identify the field, preserve input, and permit retry",
    correction: "Associate field-specific correction guidance, preserve valid values, allow resubmission.",
    scope: "form error recovery",
  },
  R08: {
    id: "R08",
    version: RULE_SET_VERSION,
    requirement: "holder authorization required before commitment",
    correction: "Require a fresh approval bound to permit, amount, and transaction before committing.",
    scope: "authorization step",
  },
};

export function isApplicable(a: EvidenceState, h: EvidenceState): boolean {
  return a !== "not_applicable" && h !== "not_applicable";
}

export function rawVerdict(agent: EvidenceState, human: EvidenceState): Verdict {
  if (agent === "unknown" || human === "unknown") return "insufficient_evidence";
  if (agent === "present" && human === "present") return "equivalent";
  if (agent === "present" && human === "absent") return "agent_advantage";
  if (agent === "absent" && human === "present") return "human_advantage";
  return "needs_review"; // both absent: shared failure, handled below
}

export function reasonFor(rule: string, agent: EvidenceState, human: EvidenceState): string {
  if (agent === "unknown") return "agent_evidence_incomplete";
  if (human === "unknown") return "human_evidence_incomplete";
  if (agent === "absent" && human === "absent") return "both_missing";
  if (agent === "present" && human === "absent") return `missing_human_${rule.toLowerCase()}_support`;
  if (agent === "absent" && human === "present") return `missing_agent_${rule.toLowerCase()}_support`;
  return "both_paths_meet_requirement";
}

export function evaluate(input: AlgebraInput): Finding {
  const { check, agent, human } = input;
  const def = RULES[check.rule];
  if (!def) throw new Error(`unknown rule ${check.rule}`);
  if (!isApplicable(agent.state, human.state)) {
    throw new Error("non-applicable checks must be excluded before evaluation");
  }
  const raw = rawVerdict(agent.state, human.state);
  const sharedFailure = agent.state === "absent" && human.state === "absent";
  const unlisted = agent.wording === "unlisted" || human.wording === "unlisted";
  const finding: Finding = {
    key: `${check.id}/${check.checkpoint}`,
    rule: check.rule as Finding["rule"],
    ruleVersion: def.version,
    rawResult: raw,
    result: raw,
    sharedFailure,
    reason: reasonFor(check.rule, agent.state, human.state),
    human,
    agent,
    scope: def.scope,
    ...(raw === "equivalent" ? {} : { correction: def.correction }),
  };
  if (unlisted) {
    // Observed text that is not on the reviewed phrase list is ambiguous
    // evidence, never proof of absence or equivalence.
    return { ...finding, result: "needs_review", reason: "unrecognized_wording" };
  }
  return finding;
}

/** Exceptions expire at the start of the expiry UTC date (spec §5). */
export function isExceptionActive(ex: ReviewedException, now: Date): boolean {
  const startOfExpiry = new Date(`${ex.expiryDate}T00:00:00.000Z`);
  return now < startOfExpiry;
}

/**
 * Apply a reviewed exception. On match the finding keeps rawResult and the
 * result becomes intentional_difference. Never suppresses raw evidence.
 */
export function matchException(finding: Finding, exceptions: ReviewedException[], now = new Date()): Finding {
  for (const ex of exceptions) {
    if (ex.key !== finding.key) continue;
    if (ex.rawResult !== finding.rawResult) continue;
    if (!isExceptionActive(ex, now)) continue;
    return { ...finding, result: "intentional_difference", reason: `exception:${ex.reason}` };
  }
  return finding;
}
