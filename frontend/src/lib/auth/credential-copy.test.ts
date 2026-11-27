import { afterEach, describe, expect, it } from "vitest";
import { describeToolError } from "@/lib/tools/model";
import { describeActionError } from "@/lib/reviews/model";
import { ApiError } from "@/lib/api/client";
import { rejectedSentence, rejectedTitle, SESSION_REFUSED, setCredentialMode } from "./credential-copy";

afterEach(() => setCredentialMode(null));

describe("credential-aware rejection copy", () => {
  it("keeps the admin-key wording with the key (and before the mode is known)", () => {
    setCredentialMode("key");
    expect(rejectedTitle()).toBe("AgentShield rejected the admin key");
    setCredentialMode(null);
    expect(rejectedSentence()).toContain("rejected the admin key");
  });

  it("says the backend refused the request with a session", () => {
    setCredentialMode("session");
    expect(rejectedTitle()).toBe(SESSION_REFUSED);
    expect(rejectedSentence()).toContain("The backend refused this request (not signed in or not allowed).");
    expect(describeToolError(new ApiError(403, null))).not.toContain("admin key");
    expect(describeActionError(new ApiError(401, null))).toContain("refused this request");
  });
});
