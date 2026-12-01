export const DEFAULT_TIMEOUT_MS = 10_000;

/** Builds `uri?query`, skipping params that are `undefined` or empty. */
export function buildUrl(
  uri: string,
  params: Record<string, string | undefined>
) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.append(key, value);
  }
  return uri + "?" + search.toString();
}

/**
 * Error returned by the GitHub OAuth endpoint, either as an `error` field in
 * the JSON body (GitHub answers with HTTP 200 for e.g. `bad_verification_code`)
 * or as a non-2xx HTTP status. A failed or timed out request rejects with
 * `error: "network_error"`, `status: 0` and the original error in `cause`.
 */
export class OAuthError extends Error {
  readonly error: string;
  readonly error_description: string | undefined;
  readonly error_uri: string | undefined;
  readonly status: number;
  readonly cause?: unknown;

  constructor({
    error,
    error_description,
    error_uri,
    status,
    cause,
  }: {
    error: string;
    error_description?: string;
    error_uri?: string;
    status: number;
    cause?: unknown;
  }) {
    super(error_description || error);
    this.name = "OAuthError";
    this.error = error;
    this.error_description = error_description;
    this.error_uri = error_uri;
    this.status = status;
    if (cause !== undefined) this.cause = cause;
  }
}

export function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJson(
  response: Response,
  signal: AbortSignal
): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    // A body cut off by the timeout is a network failure, not invalid JSON.
    if (signal.aborted) throw error;
    return undefined;
  }
}

function toNetworkError(url: string, timeoutMs: number, cause: unknown) {
  const timedOut =
    cause instanceof Error &&
    (cause.name === "TimeoutError" || cause.name === "AbortError");
  return new OAuthError({
    error: "network_error",
    error_description: timedOut
      ? `Request to ${url} timed out after ${timeoutMs} ms`
      : `Request to ${url} failed: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
    status: 0,
    cause,
  });
}

export async function makePostRequest(
  url: string,
  options: Record<string, string>,
  { timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<Record<string, unknown>> {
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(options),
      signal,
    });
    body = await readJson(response, signal);
  } catch (cause) {
    throw toNetworkError(url, timeoutMs, cause);
  }
  const fields = isRecord(body) ? body : {};
  const error = readString(fields.error);

  if (error || !response.ok || !isRecord(body)) {
    throw new OAuthError({
      error: error ?? "http_error",
      error_description:
        readString(fields.error_description) ??
        `Unexpected response from ${url} (HTTP ${response.status})`,
      error_uri: readString(fields.error_uri),
      status: response.status,
    });
  }

  return body;
}
