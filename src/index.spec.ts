import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { init, generateState, OAuthClientGitHub, OAuthError } from "./index";
import * as helpers from "./helpers";

describe("buildTemporaryTokenUrl", () => {
  let githubAuth: OAuthClientGitHub;

  beforeEach(() => {
    githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "fake-scope",
    });
  });

  it("should return and class instance of OAuthClientGitHub", () => {
    expect(githubAuth).toBeInstanceOf(OAuthClientGitHub);
  });

  it("should build URL for temporary token (without state)", () => {
    expect(githubAuth.buildTemporaryTokenUrl()).toEqual(
      "https://github.com/login/oauth/authorize?client_id=fake-client_id&redirect_uri=fake-redirect_uri&scope=fake-scope"
    );
    expect(githubAuth.buildTemporaryTokenUrl({})).toEqual(
      "https://github.com/login/oauth/authorize?client_id=fake-client_id&redirect_uri=fake-redirect_uri&scope=fake-scope"
    );
  });

  it("should build URL for temporary token (with state)", () => {
    expect(githubAuth.buildTemporaryTokenUrl({ state: "/list" })).toEqual(
      "https://github.com/login/oauth/authorize?client_id=fake-client_id&redirect_uri=fake-redirect_uri&scope=fake-scope&state=%2Flist"
    );
    expect(githubAuth.buildTemporaryTokenUrl({ state: "" })).toEqual(
      "https://github.com/login/oauth/authorize?client_id=fake-client_id&redirect_uri=fake-redirect_uri&scope=fake-scope"
    );
    expect(githubAuth.buildTemporaryTokenUrl({ state: undefined })).toEqual(
      "https://github.com/login/oauth/authorize?client_id=fake-client_id&redirect_uri=fake-redirect_uri&scope=fake-scope"
    );
  });
});

describe("requestAccessToken", () => {
  let githubAuth: OAuthClientGitHub;

  beforeEach(() => {
    githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "fake-scope",
    });
  });

  it("should throw an error if code is missing", async () => {
    await expect(githubAuth.requestAccessToken({ code: "" })).rejects.toThrow(
      "Missing code"
    );
    await expect(
      githubAuth.requestAccessToken({ code: undefined })
    ).rejects.toThrow("Missing code");
  });

  it("should make a POST request to get access token", async () => {
    const code = "fake-code";
    const makePostRequestSpy = vi
      .spyOn(helpers, "makePostRequest")
      .mockResolvedValueOnce({
        access_token: "gho_fake",
        token_type: "bearer",
        scope: "",
      });

    await githubAuth.requestAccessToken({ code });

    expect(makePostRequestSpy).toHaveBeenCalled();
  });
});

describe("requestAccessToken with GitHub error responses", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should reject with OAuthError for bad_verification_code returned with HTTP 200", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: "bad_verification_code",
            error_description: "The code passed is incorrect or expired.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "fake-scope",
    });

    const promise = githubAuth.requestAccessToken({ code: "expired-code" });
    await expect(promise).rejects.toBeInstanceOf(OAuthError);
    await expect(promise).rejects.toMatchObject({
      error: "bad_verification_code",
    });
  });

  it("should resolve with the access token response on success", async () => {
    const body = {
      access_token: "gho_fake",
      token_type: "bearer",
      scope: "repo",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );
    const githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "fake-scope",
    });

    await expect(
      githubAuth.requestAccessToken({ code: "valid-code" })
    ).resolves.toEqual(body);
  });
});

describe("requestAccessToken response shape", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should reject with OAuthError when access_token is missing", async () => {
    vi.spyOn(helpers, "makePostRequest").mockResolvedValueOnce({});
    const githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "fake-scope",
    });

    await expect(
      githubAuth.requestAccessToken({ code: "fake-code" })
    ).rejects.toMatchObject({ name: "OAuthError", error: "invalid_response" });
  });

  it("should keep optional fields of expiring GitHub App tokens", async () => {
    vi.spyOn(helpers, "makePostRequest").mockResolvedValueOnce({
      access_token: "ghu_fake",
      token_type: "bearer",
      scope: "",
      refresh_token: "ghr_fake",
      expires_in: 28800,
      refresh_token_expires_in: 15811200,
    });
    const githubAuth = init({
      client_id: "fake-client_id",
      client_secret: "fake-client_secret",
      redirect_uri: "fake-redirect_uri",
      scope: "",
    });

    await expect(
      githubAuth.requestAccessToken({ code: "fake-code" })
    ).resolves.toEqual({
      access_token: "ghu_fake",
      token_type: "bearer",
      scope: "",
      refresh_token: "ghr_fake",
      expires_in: 28800,
      refresh_token_expires_in: 15811200,
    });
  });
});

describe("generateState", () => {
  it("should return a random UUID v4 string", () => {
    const state = generateState();
    expect(state).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });

  it("should return a different value on each call", () => {
    expect(generateState()).not.toEqual(generateState());
  });
});
