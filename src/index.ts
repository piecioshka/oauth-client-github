import { randomUUID } from "node:crypto";
import { buildUrl, makePostRequest, OAuthError, readString } from "./helpers";

export { OAuthError } from "./helpers";

const AUTH_URL = "https://github.com/login/oauth/authorize";
const ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";

export interface Settings {
  client_id: string;
  client_secret: string;
  redirect_uri: string;
  scope: string;
}

export interface AccessTokenResponse {
  access_token: string;
  token_type: string;
  scope: string;
  /** Only for GitHub Apps with expiring user tokens. */
  refresh_token?: string;
  /** Seconds until `access_token` expires (GitHub Apps only). */
  expires_in?: number;
  /** Seconds until `refresh_token` expires (GitHub Apps only). */
  refresh_token_expires_in?: number;
}

/**
 * Returns a cryptographically random value for the OAuth `state` parameter.
 * Store it in the user's session before redirecting to GitHub and compare it
 * with the `state` query parameter in the callback.
 */
export function generateState(): string {
  return randomUUID();
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function toAccessTokenResponse(
  body: Record<string, unknown>
): AccessTokenResponse {
  const access_token = readString(body.access_token);
  if (!access_token) {
    throw new OAuthError({
      error: "invalid_response",
      error_description: "Missing access_token in the GitHub response",
      status: 200,
    });
  }
  const result: AccessTokenResponse = {
    access_token,
    token_type: readString(body.token_type) ?? "bearer",
    scope: typeof body.scope === "string" ? body.scope : "",
  };
  const refresh_token = readString(body.refresh_token);
  const expires_in = readNumber(body.expires_in);
  const refresh_token_expires_in = readNumber(body.refresh_token_expires_in);
  if (refresh_token !== undefined) result.refresh_token = refresh_token;
  if (expires_in !== undefined) result.expires_in = expires_in;
  if (refresh_token_expires_in !== undefined) {
    result.refresh_token_expires_in = refresh_token_expires_in;
  }
  return result;
}

export class OAuthClientGitHub {
  config: Settings = {
    client_id: "",
    client_secret: "",
    redirect_uri: "",
    scope: "",
  };

  constructor(settings: Settings) {
    this.config = settings;
  }

  buildTemporaryTokenUrl({ state }: { state?: string | undefined } = {}) {
    const authParams: Record<string, string> = {
      client_id: this.config.client_id,
      redirect_uri: this.config.redirect_uri,
      scope: this.config.scope,
    };

    if (state) {
      authParams.state = state;
    }

    return buildUrl(AUTH_URL, authParams);
  }

  /**
   * Exchanges the temporary `code` for an access token.
   * Rejects with `OAuthError` when GitHub returns an `error` field
   * (e.g. `bad_verification_code`) or a non-2xx status.
   */
  async requestAccessToken({
    code,
  }: {
    code: string | undefined;
  }): Promise<AccessTokenResponse> {
    if (typeof code !== "string" || code.length === 0) {
      throw new Error("Missing code");
    }
    const accessTokenParams = {
      client_id: this.config.client_id,
      client_secret: this.config.client_secret,
      redirect_uri: this.config.redirect_uri,
      code,
    };
    const body = await makePostRequest(ACCESS_TOKEN_URL, accessTokenParams);
    return toAccessTokenResponse(body);
  }
}

export function init(settings: Settings) {
  return new OAuthClientGitHub(settings);
}
