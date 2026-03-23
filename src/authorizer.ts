import type { Authorizer } from "./types.ts";

export function createAuthorizer(allowedSenderIds: string[]): Authorizer {
  const allowed = new Set(allowedSenderIds.map((item) => item.trim()).filter(Boolean));
  return {
    isAllowedSender(senderId: string): boolean {
      return allowed.size === 0 || allowed.has(senderId.trim());
    },
  };
}
