"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { policiesApi } from "@/lib/api/endpoints";
import { currentAdminSessionGeneration, isAdminSessionCurrent, useAdminKey } from "@/lib/auth/admin-key";
import { MAX_YAML_LENGTH } from "@/lib/policies/model";
import { chunk, MAX_SAMPLES, type TestRun } from "@/lib/policies/testing";
import { retryTransientFailures } from "@/lib/queries/audit";
import type {
  PolicyActivateBody,
  PolicyDraftBody,
  PolicyRollbackBody,
  PolicySample,
  PolicyTestResponse,
  PolicyUpdateBody,
  PolicyVersionDetail,
} from "@/types/api";

/** Another admin can change a draft or activate a version, so open pages check again on an interval. */
const POLICY_REFRESH_MS = 30_000;
export const ACTIVATION_HISTORY_LIMIT = 50;

/** Query keys carry no secrets. The admin key is read from context at fetch time. */
export const policyKeys = {
  all: ["policies"] as const,
  list: () => [...policyKeys.all, "list"] as const,
  state: () => [...policyKeys.all, "state"] as const,
  activations: () => [...policyKeys.all, "activations"] as const,
  detail: (version: number) => [...policyKeys.all, "detail", version] as const,
  validate: (yaml: string) => ["policy-validate", yaml] as const,
  generated: (version: number, sha256: string, activeVersion: number) =>
    ["policy-generated-test", version, sha256, activeVersion] as const,
};

function usePolicyQuery<T>(queryKey: readonly unknown[], load: (auth: { adminKey: string }) => Promise<T>, enabled = true) {
  const { adminKey } = useAdminKey();
  return useQuery({
    queryKey,
    queryFn: () => {
      if (adminKey === null) throw new Error("Not signed in.");
      return load({ adminKey });
    },
    enabled: enabled && adminKey !== null,
    retry: retryTransientFailures,
    refetchInterval: POLICY_REFRESH_MS,
  });
}

export const usePolicyVersions = () => usePolicyQuery(policyKeys.list(), policiesApi.list);
export const usePolicyState = () => usePolicyQuery(policyKeys.state(), policiesApi.state);
export const usePolicyActivations = () =>
  usePolicyQuery(policyKeys.activations(), (auth) => policiesApi.activations(ACTIVATION_HISTORY_LIMIT, auth));
export const usePolicyVersion = (version: number | null) =>
  usePolicyQuery(policyKeys.detail(version ?? -1), (auth) => policiesApi.get(version ?? -1, auth), version !== null);

export function refreshPolicies(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: policyKeys.all });
}

const VALIDATE_DELAY_MS = 500;

/**
 * Server validation of the text in the editor, after a pause in typing. Nothing is stored. `data` always belongs to the
 * text it is shown for: while the text is newer than the last answer, `checking` is true.
 */
export function usePolicyValidation(yaml: string, enabled: boolean) {
  const { adminKey } = useAdminKey();
  const [settled, setSettled] = useState(yaml);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(yaml), VALIDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [yaml]);
  const tooLong = yaml.length > MAX_YAML_LENGTH;
  const query = useQuery({
    queryKey: policyKeys.validate(settled),
    queryFn: () => {
      if (adminKey === null) throw new Error("Not signed in.");
      return policiesApi.validate(settled, { adminKey });
    },
    enabled: enabled && adminKey !== null && settled.length <= MAX_YAML_LENGTH,
    retry: retryTransientFailures,
    staleTime: Infinity,
    gcTime: 60_000,
  });
  const upToDate = settled === yaml;
  return {
    data: upToDate && !tooLong ? query.data : undefined,
    error: upToDate && !tooLong ? query.error : null,
    checking: !tooLong && (!upToDate || query.isFetching),
    tooLong,
    retry: () => void query.refetch(),
  };
}

function useSignedInMutation<Input, Output>(
  run: (input: Input, auth: { adminKey: string }) => Promise<Output>,
  onSuccess: (output: Output, queryClient: QueryClient) => void,
) {
  const { adminKey } = useAdminKey();
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (input: Input) => {
      if (adminKey === null) throw new Error("Not signed in.");
      return run(input, { adminKey });
    },
    onMutate: () => currentAdminSessionGeneration(queryClient),
    onSuccess: (output, _input, generation) => {
      // Signed out or switched user meanwhile: the answer belongs to the previous session.
      if (!isAdminSessionCurrent(queryClient, generation)) return;
      onSuccess(output, queryClient);
      void refreshPolicies(queryClient);
    },
  });
}

const storeDetail = (saved: PolicyVersionDetail, queryClient: QueryClient) =>
  queryClient.setQueryData(policyKeys.detail(saved.version), saved);

export const useCreatePolicyDraft = () =>
  useSignedInMutation((body: PolicyDraftBody, auth) => policiesApi.create(body, auth), (saved, queryClient) => {
    storeDetail(saved, queryClient);
    toast.success(`Draft saved as version ${saved.version}. The version in force did not change.`);
  });

export const useUpdatePolicyDraft = () =>
  useSignedInMutation(
    ({ version, body }: { version: number; body: PolicyUpdateBody }, auth) => policiesApi.update(version, body, auth),
    (saved, queryClient) => {
      storeDetail(saved, queryClient);
      toast.success(`Draft ${saved.version} saved.`);
    },
  );

export const useActivatePolicy = () =>
  useSignedInMutation(
    ({ version, body }: { version: number; body: PolicyActivateBody }, auth) => policiesApi.activate(version, body, auth),
    (result) => toast.success(`Version ${result.version} is in force. The next gateway request uses it.`),
  );

export const useRollbackPolicy = () =>
  useSignedInMutation((body: PolicyRollbackBody, auth) => policiesApi.rollback(body, auth), (result) =>
    toast.success(`Rolled back to version ${result.version}. The next gateway request uses it.`),
  );

export function useTestPolicy() {
  const { adminKey } = useAdminKey();
  return useMutation({
    retry: false,
    mutationFn: async ({ version, samples }: { version: number; samples: PolicySample[] }): Promise<TestRun> => {
      if (adminKey === null) throw new Error("Not signed in.");
      return { samples, response: await policiesApi.test(version, samples, { adminKey }) };
    },
  });
}

/** The automatic check in the activation dialog: many samples, sent in groups the backend accepts. */
export function useGeneratedTest(
  version: { version: number; sha256: string },
  activeVersion: number,
  samples: PolicySample[] | null,
) {
  const { adminKey } = useAdminKey();
  return useQuery({
    queryKey: policyKeys.generated(version.version, version.sha256, activeVersion),
    queryFn: async (): Promise<TestRun> => {
      if (adminKey === null || samples === null) throw new Error("Not signed in.");
      const responses: PolicyTestResponse[] = [];
      for (const part of chunk(samples, MAX_SAMPLES)) responses.push(await policiesApi.test(version.version, part, { adminKey }));
      const [first] = responses;
      if (responses.some((r) => r.sha256 !== version.sha256 || r.activeVersion !== activeVersion)) {
        throw new Error("The policy changed while it was being checked. Close this dialog and review it again.");
      }
      return { samples, response: { ...first, results: responses.flatMap((response) => response.results) } };
    },
    enabled: adminKey !== null && samples !== null,
    retry: retryTransientFailures,
    staleTime: Infinity,
  });
}
