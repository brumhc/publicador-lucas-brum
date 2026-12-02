import {
  escapeLinkedInCommentary,
  getLinkedInConfig,
  getSession,
  json,
  linkedInRestHeaders,
} from "./_lib/auth.mjs";

const ALLOWED_VISIBILITY = new Set(["PUBLIC", "CONNECTIONS"]);

export default async function handler(req) {
  if (req.method !== "POST") {
    return json({ error: "Método não permitido." }, 405);
  }

  const session = getSession(req);
  if (!session) {
    return json({ error: "Conecte sua conta do LinkedIn antes de publicar." }, 401);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corpo da requisição inválido." }, 400);
  }

  const rawCommentary = String(body?.commentary || "").trim();
  const visibility = ALLOWED_VISIBILITY.has(body?.visibility) ? body.visibility : "PUBLIC";
  const attachments = Array.isArray(body?.attachments) ? body.attachments : [];

  if (!rawCommentary && attachments.length === 0) {
    return json({ error: "Escreva um texto ou anexe um arquivo antes de publicar." }, 400);
  }

  if (rawCommentary.length > 3000) {
    return json({ error: "O texto ultrapassa o limite de 3.000 caracteres do LinkedIn." }, 400);
  }

  const documents = attachments.filter((item) => item?.kind === "document" && typeof item?.urn === "string");
  const images = attachments.filter((item) => item?.kind === "image" && typeof item?.urn === "string");

  if (documents.length > 0 && images.length > 0) {
    return json(
      { error: "O LinkedIn permite publicar 1 documento OU imagens em um mesmo post, mas não ambos juntos." },
      400
    );
  }

  if (documents.length > 1) {
    return json({ error: "O LinkedIn permite anexar apenas 1 documento por publicação." }, 400);
  }

  if (images.length > 20) {
    return json({ error: "O LinkedIn permite no máximo 20 imagens por publicação." }, 400);
  }

  const cfg = getLinkedInConfig(req);
  const authorUrn = `urn:li:person:${session.sub}`;

  const payload = {
    author: authorUrn,
    commentary: escapeLinkedInCommentary(rawCommentary),
    visibility,
    distribution: {
      feedDistribution: "MAIN_FEED",
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (documents.length === 1) {
    const doc = documents[0];
    const cleanTitle = String(doc.title || doc.fileName || "Documento").trim().slice(0, 400);
    payload.content = {
      media: {
        id: doc.urn,
        title: cleanTitle,
      },
    };
  } else if (images.length === 1) {
    const img = images[0];
    const media = { id: img.urn };
    const alt = String(img.altText || "").trim().slice(0, 300);
    if (alt) media.altText = alt;
    payload.content = { media };
  } else if (images.length > 1) {
    payload.content = {
      multiImage: {
        images: images.map((img) => {
          const item = { id: img.urn };
          const alt = String(img.altText || "").trim().slice(0, 300);
          if (alt) item.altText = alt;
          return item;
        }),
      },
    };
  }

  try {
    const res = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: linkedInRestHeaders(session.accessToken, cfg.apiVersion, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const detail = errData.message || errData.error || `HTTP ${res.status}`;
      return json(
        { error: `O LinkedIn recusou a publicação: ${detail}` },
        res.status >= 400 && res.status < 500 ? res.status : 502
      );
    }

    const postUrn = res.headers.get("x-restli-id") || "";
    const postUrl = postUrn
      ? `https://www.linkedin.com/feed/update/${encodeURIComponent(postUrn)}/`
      : "https://www.linkedin.com/feed/";

    return json({
      ok: true,
      postUrn,
      postUrl,
    });
  } catch (err) {
    return json(
      { error: `Erro ao publicar no LinkedIn: ${err.message || "erro desconhecido"}` },
      500
    );
  }
}

export const config = {
  path: "/api/linkedin/publish",
};
