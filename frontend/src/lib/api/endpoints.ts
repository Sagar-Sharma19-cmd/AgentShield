import { apiRequest, type AuthMode } from "./client";
import { OPERATOR_SESSION_CREDENTIAL } from "@/lib/auth/session-store";
import type {
  AgentCreateRequest,
  AgentCreateResponse,
  AgentResponse,
  AgentStatus,
  AlertChannelStatus,
  AlertTestResult,
  AuditLogPageResponse,
  AuditLogResponse,
  AuditSearchParams,
  AdminAuditPage,
  CreateOperatorBody,
  MeResponse,
  OperatorResponse,
  SetupBody,
  UpdateOperatorBody,
  EvaluationRequest,
  EvaluationResponse,
  PermissionCreateRequest,
  PermissionResponse,
  ReviewDecisionBody,
  ReviewDetailResponse,
  ReviewRequestResponse,
  ReviewStatus,
  ToolCreateRequest,
  ToolResponse,
  ToolStatus,
  PolicyActivateBody,
  PolicyActivationEntry,
  PolicyActivationResult,
  PolicyDraftBody,
  PolicyRollbackBody,
  PolicySample,
  PolicyState,
  PolicyTestResponse,
  PolicyUpdateBody,
  PolicyValidation,
  PolicyVersionDetail,
  PolicyVersionSummary,
} from "@/types/api";

/**
 * Every console call passes its credential explicitly, with no hidden global state. The credential is
 * either the break-glass admin key, or OPERATOR_SESSION_CREDENTIAL for a signed-in operator (Phase L1),
 * in which case the browser sends the session cookie and the CSRF header instead.
 */
type AdminAuth = { adminKey: string };

export function consoleAuth(credential: string): AuthMode {
  return credential === OPERATOR_SESSION_CREDENTIAL ? { kind: "session" } : { kind: "admin", key: credential };
}

export const agentsApi = {
  list: ({ adminKey }: AdminAuth) =>
    apiRequest<AgentResponse[]>("/agents", { auth: consoleAuth(adminKey) }),

  get: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<AgentResponse>(`/agents/${id}`, { auth: consoleAuth(adminKey) }),

  register: (body: AgentCreateRequest, { adminKey }: AdminAuth) =>
    apiRequest<AgentCreateResponse>("/agents", {
      method: "POST",
      body,
      auth: consoleAuth(adminKey),
    }),

  updateStatus: (id: string, status: AgentStatus, { adminKey }: AdminAuth) =>
    apiRequest<AgentResponse>(`/agents/${id}/status`, {
      method: "PATCH",
      body: { status },
      auth: consoleAuth(adminKey),
    }),

  rotateKey: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<AgentCreateResponse>(`/agents/${id}/rotate-key`, {
      method: "POST",
      auth: consoleAuth(adminKey),
    }),
};

export const toolsApi = {
  list: ({ adminKey }: AdminAuth) =>
    apiRequest<ToolResponse[]>("/tools", { auth: consoleAuth(adminKey) }),

  get: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<ToolResponse>(`/tools/${id}`, { auth: consoleAuth(adminKey) }),

  register: (body: ToolCreateRequest, { adminKey }: AdminAuth) =>
    apiRequest<ToolResponse>("/tools", {
      method: "POST",
      body,
      auth: consoleAuth(adminKey),
    }),

  updateStatus: (id: string, status: ToolStatus, { adminKey }: AdminAuth) =>
    apiRequest<ToolResponse>(`/tools/${id}/status`, {
      method: "PATCH",
      body: { status },
      auth: consoleAuth(adminKey),
    }),
};

export const permissionsApi = {
  listForAgent: (agentId: string, { adminKey }: AdminAuth) =>
    apiRequest<PermissionResponse[]>(`/permissions/agent/${agentId}`, {
      auth: consoleAuth(adminKey),
    }),

  grant: (body: PermissionCreateRequest, { adminKey }: AdminAuth) =>
    apiRequest<PermissionResponse>("/permissions", {
      method: "POST",
      body,
      auth: consoleAuth(adminKey),
    }),

  revoke: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<void>(`/permissions/${id}`, {
      method: "DELETE",
      auth: consoleAuth(adminKey),
    }),
};

export const reviewsApi = {
  listByStatus: (status: ReviewStatus, { adminKey }: AdminAuth) =>
    apiRequest<ReviewRequestResponse[]>("/reviews", {
      auth: consoleAuth(adminKey),
      searchParams: { status },
    }),

  get: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<ReviewDetailResponse>(`/reviews/${id}`, {
      auth: consoleAuth(adminKey),
    }),

  start: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<ReviewRequestResponse>(`/reviews/${id}/start`, {
      method: "POST",
      auth: consoleAuth(adminKey),
    }),

  approve: (id: string, body: ReviewDecisionBody, { adminKey }: AdminAuth) =>
    apiRequest<ReviewRequestResponse>(`/reviews/${id}/approve`, {
      method: "POST",
      auth: consoleAuth(adminKey),
      body,
    }),

  reject: (id: string, body: ReviewDecisionBody, { adminKey }: AdminAuth) =>
    apiRequest<ReviewRequestResponse>(`/reviews/${id}/reject`, {
      method: "POST",
      auth: consoleAuth(adminKey),
      body,
    }),
};

export const auditApi = {
  search: (params: AuditSearchParams, { adminKey }: AdminAuth) =>
    apiRequest<AuditLogPageResponse>("/audit", {
      auth: consoleAuth(adminKey),
      searchParams: { ...params },
    }),

  getByRequestId: (requestId: string, { adminKey }: AdminAuth) =>
    apiRequest<AuditLogResponse>(`/audit/${requestId}`, {
      auth: consoleAuth(adminKey),
    }),
};

export const gatewayApi = {
  evaluate: (body: EvaluationRequest, agentKey: string) =>
    apiRequest<EvaluationResponse>("/gateway/evaluate", {
      method: "POST",
      body,
      auth: { kind: "agent", key: agentKey },
    }),
};

/** Operator sign-in (Phase L1). These use no credential of their own; the browser holds the session cookie. */
export const authApi = {
  setupStatus: () => apiRequest<{ setupRequired: boolean }>("/auth/setup-status", { auth: { kind: "none" } }),

  login: (email: string, password: string) =>
    apiRequest<MeResponse>("/auth/login", { method: "POST", body: { email, password }, auth: { kind: "none" } }),

  /** The session's operator. "none", not "session": a 401 here means "not signed in", not "expired". */
  me: () => apiRequest<MeResponse>("/auth/me", { auth: { kind: "none" } }),

  logout: () => apiRequest<void>("/auth/logout", { method: "POST", auth: { kind: "none" } }),

  setup: (body: SetupBody) => apiRequest<OperatorResponse>("/auth/setup", { method: "POST", body, auth: { kind: "none" } }),
};

export const operatorsApi = {
  list: ({ adminKey }: AdminAuth) => apiRequest<OperatorResponse[]>("/operators", { auth: consoleAuth(adminKey) }),

  create: (body: CreateOperatorBody, { adminKey }: AdminAuth) =>
    apiRequest<OperatorResponse>("/operators", { method: "POST", body, auth: consoleAuth(adminKey) }),

  update: (id: string, body: UpdateOperatorBody, { adminKey }: AdminAuth) =>
    apiRequest<OperatorResponse>(`/operators/${id}`, { method: "PATCH", body, auth: consoleAuth(adminKey) }),
};

export const adminAuditApi = {
  list: (params: { page?: number; size?: number; verify?: boolean }, { adminKey }: AdminAuth) =>
    apiRequest<AdminAuditPage>("/admin-audit", {
      auth: consoleAuth(adminKey),
      searchParams: { page: params.page, size: params.size, verify: params.verify ? "true" : undefined },
    }),
};

export const alertChannelsApi = {
  list: ({ adminKey }: AdminAuth) => apiRequest<AlertChannelStatus[]>("/alerts", { auth: consoleAuth(adminKey) }),

  test: (id: string, { adminKey }: AdminAuth) =>
    apiRequest<AlertTestResult>(`/alerts/${id}/test`, { method: "POST", auth: consoleAuth(adminKey) }),
};

export const policiesApi = {
  list: ({ adminKey }: AdminAuth) => apiRequest<PolicyVersionSummary[]>("/policies", { auth: consoleAuth(adminKey) }),

  /** One version with its text and parsed rules. Version 0 is the bundled fail-safe default. */
  get: (version: number, { adminKey }: AdminAuth) =>
    apiRequest<PolicyVersionDetail>(`/policies/${version}`, { auth: consoleAuth(adminKey) }),

  state: ({ adminKey }: AdminAuth) => apiRequest<PolicyState>("/policies/state", { auth: consoleAuth(adminKey) }),

  activations: (limit: number, { adminKey }: AdminAuth) =>
    apiRequest<PolicyActivationEntry[]>("/policies/activations", { auth: consoleAuth(adminKey), searchParams: { limit } }),

  validate: (yaml: string, { adminKey }: AdminAuth) =>
    apiRequest<PolicyValidation>("/policies/validate", { method: "POST", body: { yaml }, auth: consoleAuth(adminKey) }),

  create: (body: PolicyDraftBody, { adminKey }: AdminAuth) =>
    apiRequest<PolicyVersionDetail>("/policies", { method: "POST", body, auth: consoleAuth(adminKey) }),

  update: (version: number, body: PolicyUpdateBody, { adminKey }: AdminAuth) =>
    apiRequest<PolicyVersionDetail>(`/policies/${version}`, { method: "PUT", body, auth: consoleAuth(adminKey) }),

  test: (version: number, samples: PolicySample[], { adminKey }: AdminAuth) =>
    apiRequest<PolicyTestResponse>(`/policies/${version}/test`, { method: "POST", body: samples, auth: consoleAuth(adminKey) }),

  activate: (version: number, body: PolicyActivateBody, { adminKey }: AdminAuth) =>
    apiRequest<PolicyActivationResult>(`/policies/${version}/activate`, { method: "POST", body, auth: consoleAuth(adminKey) }),

  rollback: (body: PolicyRollbackBody, { adminKey }: AdminAuth) =>
    apiRequest<PolicyActivationResult>("/policies/rollback", { method: "POST", body, auth: consoleAuth(adminKey) }),
};
