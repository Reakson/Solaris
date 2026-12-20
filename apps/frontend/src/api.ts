import type { Envelope } from "./crypto/envelope";

export interface Member {
  id: string; email: string; role: "owner" | "admin" | "editor" | "reader" | "auditor"; public_key: string;
  recovery_public_key: string | null;
}
export interface Profile extends Member { organization: string; password_unlock: boolean }
export function managesTeam(role: Member["role"]) {
  return role === "owner" || role === "admin";
}

export function managesFiles(role: Member["role"]) {
  return role === "editor" || managesTeam(role);
}
export interface VaultFile extends Envelope {
  id: string; owner_id: string; size: number; created: number; recovery_wrapped_key: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function api<T = void>(path: string, method?: string, data?: unknown): Promise<T>;
export async function api(path: string, method = "GET", data?: unknown): Promise<unknown> {
  const response = await fetch(`/api${path}`, {
    method, credentials: "same-origin",
    headers: { "X-Solaris-Request": "1", ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.detail || `Request failed (${response.status}).`);
  }
  return response.status === 204 ? undefined : response.json();
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}
