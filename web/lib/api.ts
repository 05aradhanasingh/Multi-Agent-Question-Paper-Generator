export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export function isMissingProdApiUrl(): boolean {
  if (typeof window === "undefined") return false;
  if (process.env.NEXT_PUBLIC_API_URL?.trim()) return false;
  const host = window.location.hostname;
  return host !== "localhost" && host !== "127.0.0.1";
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function sessionId(): string {
  const key = "qpaper-session-id";
  let id = "";
  if (typeof window !== "undefined") {
    id = localStorage.getItem(key) || "";
    if (!id) {
      id = generateId();
      localStorage.setItem(key, id);
    }
  }
  return id;
}

export function sessionHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("X-Session-Id", sessionId());
  return headers;
}
