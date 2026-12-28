import type {
  EventName, InterpretResponse, Meta, SchoolIndexEntry, SchoolProfile, SchoolSuggestion, SearchRequest,
  SearchResponse, SimilarSchoolsResponse, SimilarVariant, UsageSummary, WorkspaceCreated, WorkspaceRead,
  WorkspaceSaved, WorkspaceWrite,
} from "@/types/api";

/** Published data changes with a federal release, so an hour of staleness costs nothing. */
const REVALIDATE_SECONDS = 3600;
const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the API could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function baseUrl() {
  // On the server the API may have a private address that a browser cannot use.
  const internal = typeof window === "undefined" ? process.env.API_INTERNAL_URL : undefined;
  return (internal || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Reuse the response across visitors for an hour. Only for requests with nothing personal in them. */
  shared?: boolean;
};

async function request<T>(path: string, { method = "GET", body, headers, signal, shared }: Options = {}): Promise<T> {
  // The caller and the time limit share one controller: AbortSignal.any needs Safari 17.4.
  const controller = new AbortController();
  const stop = () => controller.abort();
  const limit = setTimeout(stop, TIMEOUT_MS);
  signal?.addEventListener("abort", stop);
  if (signal?.aborted) stop();
  try {
    const response = await fetch(baseUrl() + path, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      ...(shared && typeof window === "undefined" ? { next: { revalidate: REVALIDATE_SECONDS } } : {}),
    });
    if (!response.ok) {
      const detail = await response.json().then((json) => json?.error, () => null);
      throw new ApiError(response.status, detail?.code ?? `http_${response.status}`, detail?.message ?? "Something went wrong.");
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  } catch (error) {
    // A caller that aborted wants its AbortError back, not a message to show.
    if (signal?.aborted || error instanceof ApiError) throw error;
    throw new ApiError(0, "unreachable", "We couldn’t reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener("abort", stop);
  }
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal, shared: true });

export const getMeta = (signal?: AbortSignal) => get<Meta>("/meta", signal);

export const getSchoolIndex = () => get<SchoolIndexEntry[]>("/schools");

/** Throws ApiError with status 404 for an unknown id. */
export const getSchool = (id: number, signal?: AbortSignal) => get<SchoolProfile>(`/schools/${id}`, signal);

export const getSimilarSchools = (id: number, variant: SimilarVariant = "overall", limit = 6, signal?: AbortSignal) =>
  get<SimilarSchoolsResponse>(`/schools/${id}/similar?variant=${variant}&limit=${limit}`, signal);

export const suggestSchools = (q: string, signal?: AbortSignal, limit = 8) =>
  get<SchoolSuggestion[]>(`/schools/suggest?q=${encodeURIComponent(q.slice(0, 80))}&limit=${limit}`, signal);

export const interpretQuery = (q: string, signal?: AbortSignal) =>
  request<InterpretResponse>("/search/interpret", { method: "POST", body: { q: q.slice(0, 200) }, signal });

/** Pass `shared` only from the server, and only when `body.student` is a made-up example. */
export const searchSchools = (body: SearchRequest, options: Pick<Options, "signal" | "shared"> = {}) =>
  request<SearchResponse>("/search", { method: "POST", body, ...options });

const syncHeader = (code: string) => ({ "X-Sync-Code": code });

export const createWorkspace = (body: WorkspaceWrite) =>
  request<WorkspaceCreated>("/workspace", { method: "POST", body });

export const readWorkspace = (code: string) => request<WorkspaceRead>("/workspace", { headers: syncHeader(code) });

/** Throws ApiError with status 409 when another device saved first. */
export const saveWorkspace = (code: string, body: WorkspaceWrite) =>
  request<WorkspaceSaved>("/workspace", { method: "PUT", body, headers: syncHeader(code) });

export const deleteWorkspace = (code: string) =>
  request<void>("/workspace", { method: "DELETE", headers: syncHeader(code) });

export const getUsage = (token: string, days = 30) =>
  request<UsageSummary>(`/analytics/summary?days=${days}`, { headers: { "X-Analytics-Token": token } });

/** Count an event, anonymously (docs/decisions.md D13). Never throws, never blocks. */
export function track(event: EventName, schoolId?: number) {
  if ((navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  fetch(`${baseUrl()}/analytics/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, school_id: schoolId ?? null }),
    keepalive: true,
    // The reply is read only so it ends: a browser holds the connection open for one nobody reads.
  }).then((response) => response.text()).catch(() => {});
}
