import type { Envelope } from "./crypto/envelope";

export interface Member {
  id: string; email: string; role: "admin" | "editor" | "reader"; public_key: string;
}
export interface Profile extends Member { organization: string }
export interface VaultFile extends Envelope { id: string; owner_id: string; size: number; created: number }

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
