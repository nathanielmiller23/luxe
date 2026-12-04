export { analyze, analyzeCompact, analyzeExperiment, ANALYSIS_INPUT_LIMIT, toCompact, tokenize, TYPELEX_VERSION } from "./analyze";
export { describeDecision, describeEvidence, describeExclusion, describeSupport } from "./describe";
export { replay } from "./resolve";
export { EMOTIONS, SIGNALS } from "./types";
export type {
  AbstentionReason,
  AnchorRecord,
  Attribution,
  CompactResult,
  Confidence,
  Decision,
  Emotion,
  EmotionEvidence,
  EmotionResult,
  EvidenceExclusion,
  ExclusionReason,
  Expression,
  Gesture,
  LedgerEvent,
  LedgerKind,
  ProtectedKind,
  ProtectedSpan,
  RelatedSpan,
  RenderingInstruction,
  ResultIdentity,
  Signal,
  Span,
  Token,
  Trace,
} from "./types";
