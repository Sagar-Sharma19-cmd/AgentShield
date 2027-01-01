"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { alertChannelsApi } from "@/lib/api/endpoints";
import { useAdminKey } from "@/lib/auth/admin-key";

const CHANNELS_KEY = ["alert-channels"] as const;
const REFRESH_MS = 30_000;

/** Status of every alert channel (ADMIN). Credentials are never in the response and the recipient is masked. */
export function useAlertChannels(enabled = true) {
  const { adminKey } = useAdminKey();
  return useQuery({
    queryKey: CHANNELS_KEY,
    queryFn: () => {
      if (adminKey === null) throw new Error("Not signed in.");
      return alertChannelsApi.list({ adminKey });
    },
    enabled: enabled && adminKey !== null,
    refetchInterval: REFRESH_MS,
  });
}

/** Sends a test through one channel. A failed delivery is a normal result (delivered: false), not an error. */
export function useTestAlertChannel() {
  const { adminKey } = useAdminKey();
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (id: string) => {
      if (adminKey === null) throw new Error("Not signed in.");
      return alertChannelsApi.test(id, { adminKey });
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: CHANNELS_KEY }),
  });
}
