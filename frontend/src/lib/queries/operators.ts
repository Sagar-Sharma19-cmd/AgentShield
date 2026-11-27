"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/lib/api/client";
import { adminAuditApi, operatorsApi } from "@/lib/api/endpoints";
import { useAdminKey } from "@/lib/auth/admin-key";
import type { CreateOperatorBody, UpdateOperatorBody } from "@/types/api";

export const operatorKeys = {
  list: () => ["operators", "list"] as const,
  adminAudit: (page: number) => ["admin-audit", page] as const,
};

/** Errors from the operator API as plain text. Backend messages here never contain secrets. */
export function describeOperatorError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Your role does not allow this. It requires the Admin role.";
    const field = error.body?.fieldErrors && Object.values(error.body.fieldErrors)[0];
    return field ?? error.body?.message ?? `Request failed (${error.status}).`;
  }
  return "Could not reach AgentShield. Check that the backend is running.";
}

export function useOperators(enabled = true) {
  const { adminKey } = useAdminKey();
  return useQuery({
    queryKey: operatorKeys.list(),
    queryFn: () => {
      if (adminKey === null) throw new Error("Not signed in.");
      return operatorsApi.list({ adminKey });
    },
    enabled: enabled && adminKey !== null,
  });
}

export function useCreateOperator() {
  const { adminKey } = useAdminKey();
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (body: CreateOperatorBody) => {
      if (adminKey === null) throw new Error("Not signed in.");
      return operatorsApi.create(body, { adminKey });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: operatorKeys.list() });
      toast.success(`${created.displayName} can now sign in as ${created.role.toLowerCase()}.`);
    },
  });
}

export function useUpdateOperator() {
  const { adminKey } = useAdminKey();
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ id, body }: { id: string; body: UpdateOperatorBody }) => {
      if (adminKey === null) throw new Error("Not signed in.");
      return operatorsApi.update(id, body, { adminKey });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: operatorKeys.list() }),
    onError: (error) => toast.error(describeOperatorError(error)),
  });
}

export function useAdminAuditLog(page: number, enabled = true) {
  const { adminKey } = useAdminKey();
  return useQuery({
    queryKey: operatorKeys.adminAudit(page),
    queryFn: () => {
      if (adminKey === null) throw new Error("Not signed in.");
      return adminAuditApi.list({ page, size: 50 }, { adminKey });
    },
    enabled: enabled && adminKey !== null,
    placeholderData: (previous) => previous,
  });
}

/** Recomputes the whole hash chain on the backend (GET /admin-audit?verify=true). */
export function useVerifyAdminAuditChain() {
  const { adminKey } = useAdminKey();
  return useMutation({
    retry: false,
    mutationFn: async () => {
      if (adminKey === null) throw new Error("Not signed in.");
      const page = await adminAuditApi.list({ page: 0, size: 1, verify: true }, { adminKey });
      if (!page.verification) throw new Error("The backend returned no verification result.");
      return page.verification;
    },
  });
}
