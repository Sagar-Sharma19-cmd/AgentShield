import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api/client";
import type { OperatorRole } from "@/lib/auth/roles";
import { DEFAULT_RULE, policyVersion, resource, rule } from "@/lib/policies/fixtures";
import { policyKeys } from "@/lib/queries/policies";
import type { ErrorResponse, PolicyActivationEntry, PolicyState, PolicyVersionDetail } from "@/types/api";

// Server render only (no DOM): which state each page shows. Interactions are checked in a browser.

const session = vi.hoisted(() => ({ role: "ADMIN" as OperatorRole }));
vi.mock("@/lib/auth/admin-key", async (original) => ({
  ...(await original<typeof import("@/lib/auth/admin-key")>()),
  useAdminKey: () => ({
    adminKey: "session",
    isReady: true,
    isUnlocked: true,
    mode: "session",
    operator: { id: "op-ada", email: "ada@example.test", displayName: "Ada Admin", role: session.role },
    role: session.role,
    clearAdminKey: () => {},
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => "/policies" }));

const { PoliciesOverview } = await import("./policies-overview");
const { PolicyDetail } = await import("./policy-detail");
const { NewPolicy } = await import("./new-policy");

const STATE: PolicyState = { inForceVersion: 1, inForceSha256: "b".repeat(64), failSafe: false, rollbackVersion: null, fourEyesRequired: false };
const ACTIVE = policyVersion({ version: 1, status: "ACTIVE", inForce: true, note: "Base", createdBy: "system", createdByOperatorId: null });
const HISTORY: PolicyActivationEntry[] = [
  { fromVersion: 3, toVersion: 1, kind: "ROLLBACK", activatedBy: "Grace Admin", activatedByOperatorId: "op-grace", activatedAt: "2027-01-01T12:00:00Z" },
  { fromVersion: 1, toVersion: 3, kind: "ACTIVATE", activatedBy: "ops", activatedByOperatorId: null, activatedAt: "2027-01-01T11:00:00Z" },
];

let client: QueryClient;
beforeEach(() => {
  session.role = "ADMIN";
  client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
});

function fail(key: readonly unknown[], status: number, message: string) {
  const query = client.getQueryCache().build(client, { queryKey: key });
  query.setState({ status: "error", error: new ApiError(status, { message } as ErrorResponse), fetchStatus: "idle", errorUpdatedAt: Date.now() });
}

function seed(state: Partial<PolicyState> = {}, versions: PolicyVersionDetail[] = [policyVersion(), ACTIVE], history = HISTORY) {
  client.setQueryData(policyKeys.state(), { ...STATE, ...state });
  client.setQueryData(policyKeys.list(), versions);
  client.setQueryData(policyKeys.activations(), history);
  for (const version of versions) client.setQueryData(policyKeys.detail(version.version), version);
}

/** The markup, and its visible text without tags. */
function render(element: ReactElement) {
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(TooltipProvider, null, element)));
  return { html, text: html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ") };
}
const overview = () => render(createElement(PoliciesOverview));
const detail = (version: number, props: { view?: "rules" | "yaml" | "test" | "compare"; rule?: string } = {}) =>
  render(createElement(PolicyDetail, { version, view: "rules", ...props }));
const isDisabled = (html: string, label: string) =>
  new RegExp(`<button[^>]*disabled=""[^>]*>(?:(?!</button>).)*${label}`).test(html);

describe("Policies overview", () => {
  it("shows a loading state for every section", () => {
    const { html } = overview();
    for (const label of ["Loading the policy in force", "Loading policy versions", "Loading the activation history"]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
  });

  it("shows an error with a retry for every section", () => {
    fail(policyKeys.state(), 500, "state broke");
    fail(policyKeys.list(), 500, "list broke");
    fail(policyKeys.activations(), 500, "history broke");
    const { text } = overview();
    for (const message of ["state broke", "list broke", "history broke"]) expect(text).toContain(message);
    expect(text.match(/Try again/g)).toHaveLength(3);
  });

  it("shows empty states", () => {
    seed({}, [], []);
    const { text } = overview();
    expect(text).toContain("No policy versions");
    expect(text).toContain("No activations yet");
  });

  it("names the version in force and who last activated it, and marks typed names", () => {
    seed({ rollbackVersion: 3 });
    const { text } = overview();
    expect(text).toMatch(/Version 1 In force Base Rolled back by Grace Admin on/);
    expect(text).toMatch(/Activated version 3 , replacing version 1 by ops \(typed name\)/);
    expect(text).toContain("Roll back to version 3");
    expect(text).toContain("Any admin can activate a version");
  });

  it("warns when the fail-safe default is in force, and not otherwise", () => {
    seed();
    expect(overview().text).not.toContain("fail-safe default policy is in force");
    seed({ inForceVersion: 0, failSafe: true });
    const { html, text } = overview();
    expect(text).toContain("The fail-safe default policy is in force");
    expect(html).toContain('role="alert"');
  });

  it("says when two admins are needed", () => {
    seed({ fourEyesRequired: true });
    expect(overview().text).toContain("Two admins are needed");
  });

  it.each(["VIEWER", "REVIEWER"] as const)("lets a %s read but not change", (role) => {
    session.role = role;
    seed({ rollbackVersion: 3 });
    const { html, text } = overview();
    expect(text).toContain("Stricter deletes");
    expect(isDisabled(html, "New draft")).toBe(true);
    expect(isDisabled(html, "Roll back to version 3")).toBe(true);
    expect(html).not.toContain("/policies/new");
  });
});

describe("Policy version", () => {
  it("shows loading, a missing version and other errors", () => {
    expect(detail(2).html).toContain('aria-label="Loading the policy version"');
    client.setQueryData(policyKeys.state(), STATE);
    fail(policyKeys.detail(9), 404, "Policy version 9 not found");
    expect(detail(9).text).toContain("There is no policy version 9");
    fail(policyKeys.detail(8), 500, "broken");
    expect(detail(8).text).toContain("broken");
  });

  it("lists rules in order with conditions, score and reason, and says the first match wins", () => {
    seed({}, [
      policyVersion({
        rules: [
          rule("deny-env", { decision: "DENY", riskScore: 90, resource: resource({ endsWith: [".env"] }), reason: "No secrets." }),
          rule("review-delete", { actions: ["DELETE"], tools: ["filesystem"] }),
          rule("unused", { actions: ["DELETE"], tools: ["filesystem"] }),
        ],
      }),
      ACTIVE,
    ]);
    const { text } = detail(2);
    expect(text).toContain("the first match wins");
    expect(text.indexOf("deny-env")).toBeLessThan(text.indexOf("review-delete"));
    expect(text).toMatch(/ends with \.env/);
    expect(text).toContain("90/100");
    expect(text).toContain("No secrets.");
    expect(text).toContain("Never used: review-delete always matches first.");
  });

  it("highlights the linked rule, also the default, and says when it is not there", () => {
    seed();
    expect(detail(2, { rule: "review-delete" }).text).toContain("This rule decided the request");
    expect(detail(2, { rule: "default" }).text).toContain("This rule decided the request");
    expect(detail(2, { rule: "gone" }).text).toContain("is not in this version");
  });

  it("renders policy text as text, with hidden characters marked", () => {
    seed({}, [policyVersion({ note: '<img src=x onerror="alert(1)">', rules: [rule("a", { reason: "safe\u202Etxt [x](http://e.test)" })] }), ACTIVE]);
    const { html } = detail(2);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
    expect(html).toContain("U+202E");
    expect(html).not.toContain('href="http://e.test"');
  });

  it("gives an admin the editor for a draft, and read-only text for anything else", () => {
    seed();
    expect(detail(2, { view: "yaml" }).html).toContain("<textarea");
    expect(detail(1, { view: "yaml" }).html).not.toContain("<textarea");
    expect(detail(1, { view: "yaml" }).text).toContain("never changed");
    session.role = "VIEWER";
    const viewer = detail(2, { view: "yaml" });
    expect(viewer.html).not.toContain("<textarea");
    expect(viewer.text).toContain("requires the Admin role");
    expect(isDisabled(viewer.html, "Activate")).toBe(true);
  });

  it("says what the test covers, and compares with the version in force", () => {
    seed();
    expect(detail(2, { view: "test" }).text).toContain("This tests the policy step only. Permissions, the Risk Engine and session history are not included");
    session.role = "REVIEWER";
    const reviewer = detail(2, { view: "test" });
    expect(reviewer.text).toContain("Running a test: Requires the Admin role.");
    expect(reviewer.text).not.toContain("Run test");
    expect(detail(1, { view: "compare" }).text).toContain("This is the version in force.");
    seed({}, [policyVersion({ yaml: "a\nc\n", rules: [] }), policyVersion({ ...ACTIVE, yaml: "a\nb\n" })]);
    const compared = detail(2, { view: "compare" }).text;
    expect(compared).toMatch(/Removed review-delete/);
    expect(compared).toMatch(/− removed b/);
    expect(compared).toMatch(/\+ added c/);
  });

  it("shows why the four-eyes rule stops this admin", () => {
    seed({ fourEyesRequired: true }, [policyVersion({ activationBlockedReason: "You created version 2. Another admin must activate it." }), ACTIVE]);
    expect(detail(2).text).toContain("You cannot activate this version You created version 2.");
  });

  it("still shows a stored text that no longer parses", () => {
    seed({}, [policyVersion({ rules: null, defaultRule: null }), ACTIVE]);
    expect(detail(2).text).toContain("cannot be read as a policy");
  });
});

describe("New draft", () => {
  it("copies the chosen version, or the one in force", () => {
    seed({}, [policyVersion({ yaml: "draft-two" }), policyVersion({ ...ACTIVE, yaml: "active-one" })]);
    expect(render(createElement(NewPolicy, { from: 2 })).html).toContain("draft-two");
    expect(render(createElement(NewPolicy, { from: null })).html).toContain("active-one");
  });

  it("is not available to a viewer", () => {
    session.role = "VIEWER";
    seed();
    const { html, text } = render(createElement(NewPolicy, { from: 1 }));
    expect(text).toContain("Requires the Admin role");
    expect(html).not.toContain("<textarea");
  });
});

it("links the deciding rule from the decision path, and nothing when the policy did not decide", async () => {
  const { DecisionPath } = await import("@/components/activity/decision-path");
  const event = {
    authorizationResult: "AUTHORIZED",
    authorizationReason: "ok",
    decision: "REVIEW",
    escalatedBy: null,
    reason: "r",
    trajectoryScore: 0,
    inspectionVerdict: "CLEAN",
  } as const;
  expect(render(createElement(DecisionPath, { event: { ...event, policyVersion: 3, policyRuleId: "review-delete" } })).html).toContain(
    'href="/policies/3?rule=review-delete"',
  );
  expect(render(createElement(DecisionPath, { event: { ...event, policyVersion: 1, policyRuleId: DEFAULT_RULE.id } })).text).toContain(
    "Default decision (no rule matched) in policy version 1",
  );
  expect(render(createElement(DecisionPath, { event: { ...event, policyVersion: null, policyRuleId: null } })).html).not.toContain("/policies/");
});
