/**
 * Core wire types for AccessibleMCP contracts (schemaVersion 1.x).
 * These mirror the JSON Schemas in ./schemas.ts one to one.
 */

export const SCHEMA_VERSION = "1.0.0";
export const RULE_SET_VERSION = "1.0.0";

/** press operations accept only these keys (review item A3). */
export const PRESS_KEYS = [
  "Tab",
  "Shift+Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Enter",
  "Space",
  "Escape",
  "Home",
  "End",
] as const;
export type PressKey = (typeof PRESS_KEYS)[number];

/** Observation channels (review item B: enumerated once, here). */
export const CHANNELS = [
  "visibleGuidance",
  "accessibleName",
  "accessibleDescription",
  "keyboardReachability",
  "programmaticStatus",
  "advanceDisclosure",
  "precommitState",
  "errorExposure",
  "authorization",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const STEPS_OPS = [
  "observe",
  "focus",
  "click",
  "press",
  "fill",
  "select",
  "attach",
  "waitFor",
  "call",
  "reset",
] as const;
export type StepOp = (typeof STEPS_OPS)[number];

export const RULE_IDS = [
  "R01",
  "R02",
  "R03",
  "R04",
  "R05",
  "R06",
  "R07",
  "R08",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

export interface CssLocator {
  css: string;
}
export interface RoleLocator {
  role: string;
  name: string;
}
export interface TestIdLocator {
  testId: string;
}
export type Locator = CssLocator | RoleLocator | TestIdLocator;

export interface ToolRef {
  name: string;
  alias: string;
}

export interface Step {
  op: StepOp;
  checkpoint?: string;
  target?: string;
  key?: PressKey;
  inputRef?: string;
  state?: "visible" | "hidden" | "enabled" | "attached";
  tool?: string;
  saveAs?: string;
  branch?: string;
}

export interface Fact {
  id: string;
  acceptedPhrases?: string[];
  structured?: {
    maxBytes?: number;
    types?: string[];
    [k: string]: unknown;
  };
}

export interface AgentSource {
  tool: string;
  pointer: string;
}
export interface HumanSource {
  target: string;
  scope?: string;
  channels: Channel[];
}

export interface Check {
  id: string;
  rule: RuleId;
  checkpoint: string;
  /** Reviewed applicability: if present, the check applies only to these roles. */
  applicability?: { roles: string[] };
  agentSource: AgentSource;
  humanSource: HumanSource;
  fact?: Fact;
}

export interface Mapping {
  schemaVersion: string;
  id: string;
  title: string;
  locale: string;
  role: string;
  path: string;
  /** Reviewed origin, required at export time (spec §7). */
  origin?: string;
  ready: Locator;
  agent: { tools: ToolRef[] };
  human: {
    targets: Record<string, Locator>;
    steps: Step[];
  };
  checks: Check[];
}

/** Evidence states — the decision algebra's inputs (spec §3). */
export const EVIDENCE_STATES = ["present", "absent", "unknown", "not_applicable"] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export interface Evidence {
  id: string;
  source: "agent" | "human";
  channel: Channel;
  checkpoint: string;
  locator?: string;
  schemaPointer?: string;
  method: string;
  excerpt?: string;
  value?: unknown;
  redacted: boolean;
}

export interface SideObservation {
  state: EvidenceState;
  evidence: string[];
  /** Why a check was not applicable on this side. */
  exclusionReason?: string;
  /**
   * For phrase-based checks: "unlisted" means text was observed but is not on
   * the reviewed phrase list. Unrecognized alternatives go to review
   * (spec §3) — the engine downgrades such findings to needs_review.
   */
  wording?: "recognized" | "unlisted";
}

export const VERDICTS = [
  "equivalent",
  "agent_advantage",
  "human_advantage",
  "intentional_difference",
  "needs_review",
  "insufficient_evidence",
] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface Finding {
  key: string;
  rule: RuleId;
  ruleVersion: string;
  rawResult: Verdict;
  result: Verdict;
  sharedFailure: boolean;
  reason: string;
  human: SideObservation;
  agent: SideObservation;
  scope: string;
  correction?: string;
}

export interface ReviewedException {
  key: string;
  rawResult: Verdict;
  scope: string;
  reason: string;
  reviewer: string;
  reviewedDate: string;
  expiryDate: string;
}

export const ADAPTER_STATUSES = [
  "supported",
  "supported_zero_tools",
  "unsupported",
  "access_denied",
  "registration_pending",
  "timed_out",
  "failed",
] as const;
export type AdapterStatus = (typeof ADAPTER_STATUSES)[number];

export interface ProbeResult {
  browserBuild: string;
  platform: string;
  launchFlags: string[];
  secureContext: boolean;
  locations: {
    document: boolean;
    navigator: boolean;
  };
  methods: {
    registerTool: boolean;
    getTools: boolean;
    executeTool: boolean;
  };
  status: AdapterStatus;
}

export interface Report {
  schemaVersion: string;
  engineVersion: string;
  ruleSetVersion: string;
  runId: string;
  startedAt: string;
  environment: {
    browserBuild: string;
    platform: string;
  };
  adapter: {
    type: "native" | "simulated" | "prerecorded";
    status: AdapterStatus;
    probe: ProbeResult | null;
  };
  mappingDigest: string;
  mappingId: string;
  scope: string;
  role: string;
  locale: string;
  coverage: { total: number; evaluated: number; excluded: number };
  findings: Finding[];
  exclusions: { checkId: string; reason: string }[];
  diagnostics: string[];
  evidenceIndex: Record<string, Evidence>;
}

export type ComparisonClassification =
  | "new"
  | "resolved"
  | "persistent"
  | "direction_changed"
  | "newly_inconclusive"
  | "missing_coverage"
  | "incompatible";

export interface ComparisonEntry {
  key: string;
  classification: ComparisonClassification;
  before: Verdict | null;
  after: Verdict | null;
}

export interface Comparison {
  schemaVersion: string;
  runIds: [string, string];
  entries: ComparisonEntry[];
}
