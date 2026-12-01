# oauth-client-github

[![node version](https://img.shields.io/node/v/oauth-client-github.svg)](https://www.npmjs.com/package/oauth-client-github)
[![npm version](https://badge.fury.io/js/oauth-client-github.svg)](https://badge.fury.io/js/oauth-client-github)
[![downloads count](https://img.shields.io/npm/dt/oauth-client-github.svg)](https://www.npmjs.com/package/oauth-client-github)
[![size](https://packagephobia.com/badge?p=oauth-client-github)](https://packagephobia.com/result?p=oauth-client-github)
[![license](https://img.shields.io/npm/l/oauth-client-github.svg)](https://piecioshka.mit-license.org)
[![github-ci](https://github.com/piecioshka/oauth-client-github/actions/workflows/ci.yml/badge.svg)](https://github.com/piecioshka/oauth-client-github/actions/workflows/ci.yml)

🔐 Zero-dependency OAuth 2.0 client for GitHub

> Give a ⭐️ if this project helped you!

## Features 🚀

- 📦 Zero runtime dependencies _(built on the native `fetch`)_
- ⚡ Two-method API: `buildTemporaryTokenUrl()` and `requestAccessToken()`
- 🚨 GitHub errors (e.g. `bad_verification_code`) reject with a typed `OAuthError`
- 🧩 Framework-agnostic _(works with Express, Fastify, or bare `node:http`)_
- 📘 TypeScript types included out of the box
- 🔒 Supports the `state` parameter to prevent CSRF attacks _(with a `generateState()` helper)_
- 🧪 Covered by unit tests running in CI

## Why? 🤔

Passport and similar middlewares hide the OAuth flow behind framework-specific
plugins. This package does the opposite: two explicit functions that map 1:1 to
the two steps of the OAuth 2.0 authorization code flow, so you see exactly what
happens between your app and GitHub.

## Preview 🎉

<https://oauth-client-github-demo.vercel.app/>

![Demo of the GitHub OAuth flow](/demo/demo.gif)

💡 Source code of this app in [demo/](/demo/) directory.

## Usage

Installation:

```bash
npm install oauth-client-github
```

```javascript
// server.js
const session = require("express-session");
const cookieParser = require("cookie-parser");
const { init, generateState, OAuthError } = require("oauth-client-github");

const githubAuth = init({
  client_id: process.env.GITHUB_CLIENT_ID,
  client_secret: process.env.GITHUB_CLIENT_SECRET,
  redirect_uri: "<host>/auth/callback",
  scope: "", // user, repo, gist, notifications, read:org, etc.
});

app.use(cookieParser());
app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: true, sameSite: "lax" },
  }),
);

// Accept only same-origin paths, never a full URL (prevents an open redirect)
function safeReturnTo(value) {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
    ? value
    : "/";
}

app.get("/auth", (req, res) => {
  // A random, single-use value stored in the session (CSRF protection)
  const state = generateState();
  req.session.oauthState = state;
  req.session.returnTo = safeReturnTo(req.query.returnTo);
  // Redirect to GitHub OAuth page to authorize a user
  res.redirect(githubAuth.buildTemporaryTokenUrl({ state }));
});

app.get("/auth/callback", async (req, res) => {
  const { code, state } = req.query;
  const expectedState = req.session.oauthState;
  delete req.session.oauthState;
  if (!expectedState || state !== expectedState) {
    res.status(403).send("Invalid OAuth state");
    return;
  }

  try {
    const { access_token } = await githubAuth.requestAccessToken({
      code: String(code),
    });
    // Keep the token away from client-side JavaScript
    res.cookie("token", access_token, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
    });
    res.redirect(safeReturnTo(req.session.returnTo));
  } catch (error) {
    if (error instanceof OAuthError) {
      // e.g. "bad_verification_code" when the code is expired or reused
      res.status(401).send(`GitHub OAuth error: ${error.error}`);
      return;
    }
    throw error;
  }
});

// The browser calls your server, which calls GitHub with the token
app.get("/api/user", async (req, res) => {
  const response = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${req.cookies.token}` },
  });
  res.status(response.status).json(await response.json());
});
```

```javascript
// client.js
const response = await fetch("/api/user");
const user = await response.json();
console.log({ user }); // A user with private data! 🎉
```

`requestAccessToken()` resolves with an `AccessTokenResponse`
(`access_token`, `token_type`, `scope`, and for GitHub Apps with expiring
tokens also `refresh_token`, `expires_in`, `refresh_token_expires_in`). It
rejects with `OAuthError` (fields `error`, `error_description`, `error_uri`,
`status`) when GitHub returns an `error` field (GitHub answers
`bad_verification_code` with HTTP 200) or a non-2xx status. A network failure
(DNS, refused connection) or a timeout also rejects with `OAuthError`, with
`error: "network_error"`, `status: 0` and the original error in `cause`.

## Specification

Sequence diagram with the _OAuth 2.0 flow for GitHub_:

```mermaid
---
title: GitHub OAuth2 Flow
---
sequenceDiagram
    participant U as User
    participant C as Client side
    participant S as Server side
    participant G as GitHub API

    U->>C: GET /
    C-->>U: page with "Sign in"
    U->>C: click "Sign in"
    C->>S: GET /auth
    Note over S: buildTemporaryTokenUrl({ state })
    S->>G: 302 redirect /login/oauth/authorize?client_id=...
    Note over G: generate code
    Note over G: 302 redirect to "redirect_uri"
    G-->>S: 302 redirect /auth/callback?code=...
    Note over S: requestAccessToken({ code })
    S->>G: POST /login/oauth/access_token (payload)
    G-->>S: { "access_token": "..." }
    Note over S: compare state with the session
    S-->>C: Set httpOnly cookie & 302 redirect /
    C->>S: GET /api/user (cookie)
    S->>G: GET /user (Bearer access_token)
    G-->>S: { "login": "..." }
    S-->>C: { "login": "..." }
    C-->>U: render profile
```

## Prerequisites: Create new OAuth App

1. Open a page: https://github.com/settings/developers and click on the "New OAuth App"
2. Fill the form:

- Application name _(required)_
  - eg. `oauth-client-github`
  - _TIP: it will be visible only for you_
- Homepage URL _(required)_
  - eg. `https://example.com`
  - _TIP: it will be visible only for you_
- Application description _(optional)_
- Authorization callback URL _(required)_
  - eg. `http://localhost:3000/auth/callback`
  - _TIP: you need to put real URL to your app_
  - ⚠️ This field will be cross-checked with your param `redirect_uri`
- Enable Device Flow _(optional)_

3. Generate a new client secret by clicking on the "Generate a new client secret"
4. Copy secret and save to config file (like `.env`):
   - Client ID
   - Client Secret

## Parameters

- `client_id` - GitHub App Client ID
- `client_secret` - GitHub App Client Secret (kept in a private field, `client.config` and `console.log(client)` never show it)
- `redirect_uri` - URL to redirect after authorization
- `scope` - List of scopes separated by comma (optional, omitted from the URL when empty; GitHub Apps do not use it)
- `timeoutMs` - Timeout of the token request in milliseconds (optional, default `10000`)
- `state` - Random string to prevent CSRF attacks (optional, but recommended)
  - Create it with `generateState()`, keep it in the session and compare it in the callback
  - Do not put a redirect target in `state`; store it in the session and allow only same-origin paths
- `code` - Temporary code to exchange to the access token
- `access_token` - Access token to make requests to GitHub API

## Development

```bash
# to rebuild dist/ & types/
npm run watch # or `npm run build` to build once

# to rebuild demo/dist/
cd demo/
npm run dev
```

## Resources

- [GitHub Docs: App creation guide](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)
- [GitHub Docs: Scopes definition](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)

## License

[The MIT License](https://piecioshka.mit-license.org) @ 2024
