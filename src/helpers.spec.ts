import { describe, it, expect, vi, afterEach } from "vitest";
import { buildUrl, makePostRequest, OAuthError } from "./helpers";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildUrl", () => {
  it("should build a url with params", () => {
    const uri = "https://example.com";
    const params = { foo: "bar", baz: "qux" };
    const expected = "https://example.com?foo=bar&baz=qux";
    expect(buildUrl(uri, params)).toEqual(expected);
  });
});

describe("makePostRequest", () => {
  it("should make a POST request", async () => {
    const url = "https://example.com";
    const params = { foo: "bar" };
    const expected = { success: true };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(expected));
    vi.stubGlobal("fetch", fetchMock);
    const result = await makePostRequest(url, params);
    expect(result).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledWith(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(params),
    });
  });

  it("should throw OAuthError when GitHub returns an error field with HTTP 200", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          error: "bad_verification_code",
          error_description: "The code passed is incorrect or expired.",
          error_uri:
            "https://docs.github.com/apps/managing-oauth-apps/troubleshooting-oauth-app-access-token-request-errors/#bad-verification-code",
        })
      )
    );

    const promise = makePostRequest("https://example.com", { code: "x" });
    await expect(promise).rejects.toBeInstanceOf(OAuthError);
    await expect(promise).rejects.toMatchObject({
      name: "OAuthError",
      message: "The code passed is incorrect or expired.",
      error: "bad_verification_code",
      error_description: "The code passed is incorrect or expired.",
      error_uri:
        "https://docs.github.com/apps/managing-oauth-apps/troubleshooting-oauth-app-access-token-request-errors/#bad-verification-code",
    });
  });

  it("should throw OAuthError for a non-2xx status with a JSON body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ error: "unauthorized_client" }, 401)
      )
    );

    await expect(
      makePostRequest("https://example.com", { code: "x" })
    ).rejects.toMatchObject({
      name: "OAuthError",
      error: "unauthorized_client",
      status: 401,
    });
  });

  it("should throw OAuthError for a non-2xx status with a non-JSON body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html>Bad Gateway</html>", { status: 502 })
      )
    );

    await expect(
      makePostRequest("https://example.com", { code: "x" })
    ).rejects.toMatchObject({
      name: "OAuthError",
      error: "http_error",
      status: 502,
    });
  });
});
