import {
  SESSION_COOKIE,
  STATE_COOKIE,
  buildCookie,
  isHttpsRequest,
  json,
} from "./_lib/auth.mjs";

export default async function handler(req) {
  if (req.method !== "POST") {
    return json({ error: "Método não permitido." }, 405);
  }

  const secure = isHttpsRequest(req);
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", buildCookie(SESSION_COOKIE, "", { maxAge: 0, secure }));
  headers.append("Set-Cookie", buildCookie(STATE_COOKIE, "", { maxAge: 0, secure }));

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}

export const config = {
  path: "/api/auth/logout",
};
