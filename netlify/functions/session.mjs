import {
  MAX_UPLOAD_BYTES,
  getAiConfig,
  getLinkedInConfig,
  getSession,
  json,
} from "./_lib/auth.mjs";

export default async function handler(req) {
  if (req.method !== "GET") {
    return json({ error: "Método não permitido." }, 405);
  }

  const liConfig = getLinkedInConfig(req);
  const aiConfig = getAiConfig();
  const session = getSession(req);

  return json({
    configured: liConfig.configured,
    connected: Boolean(session),
    user: session
      ? {
          name: session.name,
          picture: session.picture,
          sub: session.sub,
        }
      : null,
    aiEnabled: aiConfig.enabled,
    aiProvider: aiConfig.provider,
    maxFileSizeMB: Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024)),
  });
}

export const config = {
  path: "/api/session",
};
