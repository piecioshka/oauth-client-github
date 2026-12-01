export function buildUrl(uri: string, params: Record<string, string>) {
  return uri + "?" + new URLSearchParams(params).toString();
}

/**
 * Error returned by the GitHub OAuth endpoint, either as an `error` field in
 * the JSON body (GitHub answers with HTTP 200 for e.g. `bad_verification_code`)
 * or as a non-2xx HTTP status.
 */
export class OAuthError extends Error {
  readonly error: string;
  readonly error_description: string | undefined;
  readonly error_uri: string | undefined;
  readonly status: number;

  constructor({
    error,
    error_description,
    error_uri,
    status,
  }: {
    error: string;
    error_description?: string;
    error_uri?: string;
    status: number;
  }) {
    super(error_description || error);
    this.name = "OAuthError";
    this.error = error;
    this.error_description = error_description;
    this.error_uri = error_uri;
    this.status = status;
  }
}

export function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export async function makePostRequest(
  url: string,
  options: Record<string, string>
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(options),
  });
  const body = await readJson(response);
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
