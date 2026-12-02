import crypto from "node:crypto";
import {
  STATE_COOKIE,
  buildCookie,
  getLinkedInConfig,
  isHttpsRequest,
  redirect,
} from "./_lib/auth.mjs";

export default async function handler(req) {
  const config = getLinkedInConfig(req);
  if (!config.configured) {
    return redirect("/?error=not_configured");
  }

  const state = crypto.randomBytes(24).toString("hex");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    state,
    scope: "openid profile w_member_social",
  });

  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`;
  const stateCookie = buildCookie(STATE_COOKIE, state, {
    maxAge: 600,
    secure: isHttpsRequest(req),
    sameSite: "Lax",
  });

  return redirect(authUrl, [stateCookie]);
}

export const config = {
  path: "/api/auth/login",
};
