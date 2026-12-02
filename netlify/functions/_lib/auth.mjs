import crypto from "node:crypto";

export const SESSION_COOKIE = "li_session";
export const STATE_COOKIE = "li_oauth_state";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (safe headroom under Netlify's 6 MB function limit)

export function getLinkedInConfig(req) {
  const clientId = (process.env.LINKEDIN_CLIENT_ID || "").trim();
  const clientSecret = (process.env.LINKEDIN_CLIENT_SECRET || "").trim();
  const sessionSecret = (process.env.SESSION_SECRET || "").trim();
  const origin = new URL(req.url).origin;
  const redirectUri = (process.env.LINKEDIN_REDIRECT_URI || "").trim() || `${origin}/api/auth/callback`;
  const apiVersion = (process.env.LINKEDIN_API_VERSION || "202601").trim();

  return {
    clientId,
    clientSecret,
    sessionSecret,
    redirectUri,
    apiVersion,
    configured: Boolean(clientId && clientSecret && sessionSecret),
  };
}

export function getAiConfig() {
  const cohereKey = (process.env.COHERE_API_KEY || "").trim();
  const cfAccountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const cfToken = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
  const openrouterKey = (process.env.OPENROUTER_API_KEY || "").trim();
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  const openaiKey = (process.env.OPENAI_API_KEY || "").trim();

  if (cohereKey) {
    return {
      enabled: true,
      provider: "cohere",
      apiKey: cohereKey,
      model: (process.env.COHERE_MODEL || "command-a-03-2025").trim(),
    };
  }

  if (cfAccountId && cfToken) {
    return {
      enabled: true,
      provider: "cloudflare",
      accountId: cfAccountId,
      apiKey: cfToken,
      model: (process.env.CLOUDFLARE_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast").trim(),
    };
  }

  if (openrouterKey) {
    return {
      enabled: true,
      provider: "openrouter",
      apiKey: openrouterKey,
      model: (process.env.OPENROUTER_MODEL || "openrouter/free").trim(),
    };
  }

  if (groqKey) {
    return {
      enabled: true,
      provider: "groq",
      apiKey: groqKey,
      model: (process.env.GROQ_MODEL || "llama-3.3-70b-versatile").trim(),
    };
  }

  if (geminiKey) {
    return {
      enabled: true,
      provider: "gemini",
      apiKey: geminiKey,
      model: (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim(),
    };
  }

  if (openaiKey) {
    return {
      enabled: true,
      provider: "openai",
      apiKey: openaiKey,
      model: (process.env.OPENAI_MODEL || "gpt-4o-mini").trim(),
    };
  }

  return { enabled: false, provider: null, apiKey: "", model: "" };
}

function deriveKey(secret) {
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptPayload(payload, secret) {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptPayload(token, secret) {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = deriveKey(secret);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers.get("cookie") || "";
  const map = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(value);
  }
  return map;
}

export function isHttpsRequest(req) {
  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol;
  return proto.replace(":", "") === "https";
}

export function buildCookie(name, value, { maxAge, secure = true, sameSite = "Lax", path = "/" } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, "HttpOnly", `SameSite=${sameSite}`];
  if (typeof maxAge === "number") parts.push(`Max-Age=${maxAge}`);
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function getSession(req) {
  const { sessionSecret } = getLinkedInConfig(req);
  if (!sessionSecret) return null;
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;
  const data = decryptPayload(raw, sessionSecret);
  if (!data || !data.accessToken || !data.sub) return null;
  if (data.expiresAt && Date.now() >= data.expiresAt) return null;
  return data;
}

export function linkedInRestHeaders(accessToken, apiVersion, extra = {}) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Linkedin-Version": apiVersion,
    "X-Restli-Protocol-Version": "2.0.0",
    ...extra,
  };
}

/**
 * Escapes reserved characters for LinkedIn's Little Text Format in /rest/posts commentary
 * so parentheses, brackets, asterisks, etc. never silently truncate the post,
 * while preserving normal #hashtags.
 */
export function escapeLinkedInCommentary(text) {
  return String(text || "").replace(/[\\|{}@[\]()<>*_~]/g, (ch) => `\\${ch}`);
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function redirect(location, setCookies = []) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
  });
  for (const cookie of setCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}
