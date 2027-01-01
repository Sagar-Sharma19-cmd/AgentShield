/**
 * TypeScript mirrors of the actual Spring Boot DTOs and enums in
 * backend/src/main/java/com/agentshield/{dto,model}. Field names and enum values are
 * copied verbatim from the Java source — do not add fields that don't exist server-side.
 */

export type ActionType = "READ" | "WRITE" | "DELETE" | "EXECUTE" | "EXTERNAL_REQUEST";

export type ToolType =
  | "FILESYSTEM"
  | "DATABASE"
  | "SOURCE_CONTROL"
  | "HTTP"
  | "CLOUD_STORAGE"
  | "SHELL"
  | "OTHER";

export type ToolStatus = "ACTIVE" | "DISABLED";

export type AgentStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export type ReviewStatus = "PENDING" | "IN_REVIEW" | "APPROVED" | "REJECTED";

export type DecisionType = "ALLOW" | "REVIEW" | "DENY";

export type RiskTier = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

/**
 * What changed the decision. Null on audit rows written before V9. INSPECTION (V13): content inspection of the
 * arguments denied the request (a secret) or raised an ALLOW to REVIEW (PII, prompt injection).
 */
export type EscalationSource = "NONE" | "RISK_ENGINE" | "TRAJECTORY" | "INSPECTION";

/** Content inspection verdict (V13). */
export type InspectionVerdict = "CLEAN" | "REVIEW" | "DENY";

export type FindingCategory = "SECRET" | "PII" | "PROMPT_INJECTION";

/**
 * One redacted content finding (V13). Never the raw value: `preview` is e.g. "AKIA… (20 chars)" for a secret,
 * or "[EMAIL] (17 chars)" for PII.
 */
export interface ContentFinding {
  category: FindingCategory;
  /** For example AWS_ACCESS_KEY, EMAIL, INSTRUCTION_OVERRIDE. */
  type: string;
  /** JSON path such as arguments[3] or arguments.body.to, or "resource". */
  location: string;
  preview: string;
}

export type AuthorizationResult =
  | "AUTHORIZED"
  | "UNAUTHORIZED"
  | "AGENT_NOT_FOUND"
  | "AGENT_SUSPENDED"
  | "AGENT_REVOKED"
  | "AGENT_IDENTITY_MISMATCH"
  | "TOOL_NOT_FOUND"
  | "TOOL_DISABLED"
  | "PERMISSION_DISABLED";

export type ActionOutcome = "ALLOWED" | "BLOCKED" | "REVIEW_REQUIRED";

export type ResourceSensitivity = "PUBLIC" | "INTERNAL" | "SENSITIVE" | "CRITICAL";

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export interface AgentCreateRequest {
  name: string;
  description?: string;
}

export interface AgentResponse {
  id: string;
  name: string;
  description: string | null;
  status: AgentStatus;
  apiKeyPrefix: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Only ever present in the two responses that mint a fresh key (register / rotate). */
export interface AgentCreateResponse extends AgentResponse {
  apiKey: string;
}

export interface AgentStatusUpdateRequest {
  status: AgentStatus;
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

export interface ToolCreateRequest {
  name: string;
  description?: string;
  toolType: ToolType;
}

export interface ToolResponse {
  id: string;
  name: string;
  description: string | null;
  toolType: ToolType;
  status: ToolStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ToolStatusUpdateRequest {
  status: ToolStatus;
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export interface PermissionCreateRequest {
  agentId: string;
  toolId: string;
  allowedActions: ActionType[];
  enabled?: boolean;
}

export interface PermissionResponse {
  id: string;
  agentId: string;
  agentName: string;
  toolId: string;
  toolName: string;
  allowedActions: ActionType[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Gateway
// ---------------------------------------------------------------------------

export interface EvaluationRequest {
  agentId: string;
  sessionId: string;
  action: ActionType;
  resource: string;
  tool: string;
  metadata?: Record<string, unknown>;
}

export interface EvaluationResponse {
  requestId: string;
  agentId: string;
  sessionId: string;
  action: ActionType;
  resource: string;
  decision: DecisionType;
  reason: string;
  riskScore: number;
  authorizationResult: AuthorizationResult;
  riskTier: RiskTier | null;
  riskEngineAvailable: boolean | null;
  /** Risk Engine score; null when it was not consulted. */
  riskEngineScore: number | null;
  /** Session-history score; null when trajectory was not evaluated. */
  trajectoryScore: number | null;
  /** Highest of riskScore, riskEngineScore and trajectoryScore. */
  effectiveRiskScore: number;
  reviewRequestId: string | null;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export interface ReviewRequestResponse {
  id: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  tool: string;
  action: ActionType;
  resource: string;
  resourceSensitivity: ResourceSensitivity;
  riskScore: number;
  riskTier: RiskTier;
  originalDecision: DecisionType;
  status: ReviewStatus;
  reason: string;
  /**
   * Trajectory signal alone. Null when trajectory analysis did not run. The riskScore/riskTier above are the
   * effective values: the higher of the Risk Engine and trajectory assessments.
   */
  trajectoryScore: number | null;
  trajectoryTier: RiskTier | null;
  trajectoryReason: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  /** Name typed by the operator who approved or rejected it. Not an authenticated identity. Null until decided. */
  reviewer: string | null;
  /** Reviewer's note. Required on reject, optional on approve. Null until decided. */
  note: string | null;
  /** After this the review cannot be started, decided or claimed. */
  expiresAt: string;
  /** Computed by the backend when the response was built. */
  expired: boolean;
  /** When the owning agent claimed the approval (once). Null if not claimed. */
  consumedAt: string | null;
  /**
   * Which signal sent the request to review, as on the audit row: NONE (policy), RISK_ENGINE or TRAJECTORY.
   * Null when not recorded (reviews created before V11 whose audit row had no attribution).
   */
  escalatedBy: EscalationSource | null;
  /**
   * Redacted content findings of the request (V13). Null (or absent, from an older backend) when inspection did
   * not run: the review predates content inspection (or, before V13.1, no arguments were sent).
   */
  inspectionFindings?: ContentFinding[] | null;
  /** The policy's own score, which riskScore above leaves out. Display only. Null without an audit row. */
  policyScore?: number | null;
  /** The Risk Engine's own score. Null when it was not recorded (before V14). */
  riskEngineScore?: number | null;
  /** False when the engine did not answer and riskEngineScore is the fail-safe value. */
  riskEngineAvailable?: boolean | null;
}

export type ArgumentsPreviewStatus = "AVAILABLE" | "NO_ARGUMENTS" | "UNAVAILABLE" | "DISABLED";

export interface ArgumentsPreviewEntry {
  /** For example title or labels[0]; empty when the arguments are a single string. */
  path: string;
  /** Redacted. Written by the agent: render it as plain text only. */
  text: string;
  /** Characters cut from this entry. */
  hiddenCharacters: number;
}

/** What a held request will send, redacted and limited in size by the gateway (V17). */
export interface ArgumentsPreview {
  status: ArgumentsPreviewStatus;
  entries: ArgumentsPreviewEntry[];
  /** True when anything was cut; the counts say how much. */
  truncated: boolean;
  hiddenCharacters: number;
  hiddenEntries: number;
}

/** GET /reviews/{id} only. Lists and the start/approve/reject responses never carry the preview. */
export interface ReviewDetailResponse extends ReviewRequestResponse {
  /** Null for a review created before V17. */
  argumentsPreview?: ArgumentsPreview | null;
}

/** Body of POST /reviews/{id}/approve and /reject. note is required for reject. */
export interface ReviewDecisionBody {
  reviewer: string;
  note?: string;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export interface AuditLogResponse {
  id: string;
  requestId: string;
  agentId: string;
  sessionId: string;
  tool: string;
  action: ActionType;
  resource: string;
  resourceSensitivity: ResourceSensitivity;
  decision: DecisionType;
  riskScore: number;
  reason: string;
  actionOutcome: ActionOutcome;
  registeredAgentId: string | null;
  registeredToolId: string | null;
  authorizationResult: AuthorizationResult;
  authorizationReason: string;
  /** Trajectory signal, 0-100. Null when trajectory analysis did not run for this request. */
  trajectoryScore: number | null;
  trajectoryTier: RiskTier | null;
  trajectoryReason: string | null;
  /** Null on rows written before escalation tracking existed (not recorded). */
  escalatedBy: EscalationSource | null;
  /** Content inspection verdict (V13). Null (or absent) when inspection did not run or the row predates V13. */
  inspectionVerdict?: InspectionVerdict | null;
  /** Redacted content findings (V13). Null (or absent) when inspection did not run; [] when nothing was found. */
  inspectionFindings?: ContentFinding[] | null;
  /**
   * Highest of riskScore (policy), riskEngineScore and trajectoryScore: the score that drove the decision (V14).
   * Absent from an older backend; fall back to riskScore.
   */
  effectiveRiskScore?: number;
  /** Risk Engine score, or the fail-safe 65 when it did not answer. Null when it was not consulted (V14). */
  riskEngineScore?: number | null;
  riskEngineTier?: RiskTier | null;
  /** False when the Risk Engine did not answer and the gateway failed safe to HIGH. Null when not consulted (V14). */
  riskEngineAvailable?: boolean | null;
  /** Set only on an "approval claimed" row: the request id of the original, held request (V14). */
  claimedRequestId?: string | null;
  /** Policy version that decided (V15); 0 = bundled fail-safe default. Null when the policy did not decide. */
  policyVersion?: number | null;
  /** Deciding policy rule id, "default" when no rule matched (V15). Null when the policy did not decide. */
  policyRuleId?: string | null;
  timestamp: string;
}

export interface AuditLogPageResponse {
  content: AuditLogResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AuditSearchParams {
  agentId?: string;
  decision?: DecisionType;
  authorizationResult?: AuthorizationResult;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface ErrorResponse {
  timestamp: string;
  status: number;
  error: string;
  message: string;
  fieldErrors: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Operators and the admin audit log (Phase L1)
// ---------------------------------------------------------------------------

export type OperatorRoleName = "ADMIN" | "REVIEWER" | "VIEWER";
export type OperatorStatus = "ACTIVE" | "DISABLED";

/** GET /api/v1/auth/me and POST /auth/login. breakGlass is true only for the admin key (id/email null). */
export interface MeResponse {
  id: string | null;
  email: string | null;
  displayName: string;
  role: OperatorRoleName;
  breakGlass: boolean;
}

export interface OperatorResponse {
  id: string;
  email: string;
  displayName: string;
  role: OperatorRoleName;
  status: OperatorStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface CreateOperatorBody {
  email: string;
  displayName: string;
  role: OperatorRoleName;
  password: string;
}

export interface UpdateOperatorBody {
  role?: OperatorRoleName;
  status?: OperatorStatus;
}

export interface SetupBody {
  token: string;
  email: string;
  displayName: string;
  password: string;
}

export interface AdminAuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  detail: string | null;
  prevHash: string;
  hash: string;
}

export interface ChainVerification {
  intact: boolean;
  checkedRows: number;
  firstBrokenId: number | null;
  reason: string | null;
}

export interface AdminAuditPage {
  items: AdminAuditRow[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  verification: ChainVerification | null;
}

// ---------------------------------------------------------------------------
// Alert channels (Settings > Alerts)
// ---------------------------------------------------------------------------

export type AlertChannelState = "ON" | "OFF" | "MISCONFIGURED";

/** GET /api/v1/alerts. Never holds a credential; recipient is masked. Counts are since the backend started. */
export interface AlertChannelStatus {
  id: string;
  name: string;
  state: AlertChannelState;
  recipient: string | null;
  problem: string | null;
  lastSentAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  sent: number;
  failed: number;
}

/** POST /api/v1/alerts/{id}/test */
export interface AlertTestResult {
  id: string;
  delivered: boolean;
  message: string;
}
