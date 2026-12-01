import { describe, it, expect, vi, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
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

  it("should skip undefined and empty params", () => {
    expect(
      buildUrl("https://example.com", { foo: "bar", a: undefined, b: "" })
    ).toEqual("https://example.com?foo=bar");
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
      signal: expect.any(AbortSignal),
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

function listen(server: Server): Promise<string> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        throw new Error("Expected a TCP address");
      }
      resolve(`http://127.0.0.1:${address.port}/`);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

describe("makePostRequest network failures (local server)", () => {
  it("should wrap a refused connection in OAuthError network_error", async () => {
    const server = createServer();
    const url = await listen(server);
    await close(server);

    const promise = makePostRequest(url, { code: "x" });
    await expect(promise).rejects.toBeInstanceOf(OAuthError);
    await expect(promise).rejects.toMatchObject({
      error: "network_error",
      status: 0,
      cause: expect.any(Error),
    });
  });

  it("should time out a server that never answers", async () => {
    const server = createServer(() => {
      // Never respond.
    });
    const url = await listen(server);
    try {
      const started = Date.now();
      await expect(
        makePostRequest(url, { code: "x" }, { timeoutMs: 100 })
      ).rejects.toMatchObject({
        name: "OAuthError",
        error: "network_error",
        cause: { name: "TimeoutError" },
      });
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      await close(server);
    }
  });

  it("should time out while reading a stalled response body", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"access_token":');
      // Never finish the body.
    });
    const url = await listen(server);
    try {
      await expect(
        makePostRequest(url, { code: "x" }, { timeoutMs: 100 })
      ).rejects.toMatchObject({
        name: "OAuthError",
        error: "network_error",
      });
    } finally {
      await close(server);
    }
  });
});
