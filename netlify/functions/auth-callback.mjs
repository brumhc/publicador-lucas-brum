import {
  SESSION_COOKIE,
  STATE_COOKIE,
  buildCookie,
  encryptPayload,
  getLinkedInConfig,
  isHttpsRequest,
  parseCookies,
  redirect,
} from "./_lib/auth.mjs";

export default async function handler(req) {
  const cfg = getLinkedInConfig(req);
  const secure = isHttpsRequest(req);
  const clearStateCookie = buildCookie(STATE_COOKIE, "", { maxAge: 0, secure });

  if (!cfg.configured) {
    return redirect("/?error=not_configured", [clearStateCookie]);
  }

  const url = new URL(req.url);
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const desc = url.searchParams.get("error_description") || oauthError;
    return redirect(`/?error=${encodeURIComponent(desc)}`, [clearStateCookie]);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookies = parseCookies(req);

  if (!code || !state || !cookies[STATE_COOKIE] || cookies[STATE_COOKIE] !== state) {
    return redirect("/?error=invalid_state", [clearStateCookie]);
  }

  try {
    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: cfg.redirectUri,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
      }),
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      const msg = tokenData.error_description || tokenData.error || "token_exchange_failed";
      return redirect(`/?error=${encodeURIComponent(msg)}`, [clearStateCookie]);
    }

    const userRes = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const userInfo = await userRes.json().catch(() => ({}));
    if (!userRes.ok || !userInfo.sub) {
      return redirect("/?error=userinfo_failed", [clearStateCookie]);
    }

    const expiresInSec = Number(tokenData.expires_in) || 60 * 60 * 24 * 30;
    const safeMaxAge = Math.min(expiresInSec, 60 * 60 * 24 * 60);

    const sessionPayload = {
      accessToken: tokenData.access_token,
      sub: userInfo.sub,
      name: userInfo.name || [userInfo.given_name, userInfo.family_name].filter(Boolean).join(" ") || "Usuário LinkedIn",
      picture: userInfo.picture || "",
      expiresAt: Date.now() + safeMaxAge * 1000,
    };

    const encrypted = encryptPayload(sessionPayload, cfg.sessionSecret);
    const sessionCookie = buildCookie(SESSION_COOKIE, encrypted, {
      maxAge: safeMaxAge,
      secure,
      sameSite: "Lax",
    });

    return redirect("/?connected=1", [clearStateCookie, sessionCookie]);
  } catch {
    return redirect("/?error=oauth_unexpected_error", [clearStateCookie]);
  }
}

export const config = {
  path: "/api/auth/callback",
};
