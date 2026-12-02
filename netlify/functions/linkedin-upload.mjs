import {
  MAX_UPLOAD_BYTES,
  getLinkedInConfig,
  getSession,
  json,
  linkedInRestHeaders,
} from "./_lib/auth.mjs";

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const DOCUMENT_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".ppt", ".pptx"]);

function getExtension(fileName = "") {
  const idx = fileName.lastIndexOf(".");
  return idx === -1 ? "" : fileName.slice(idx).toLowerCase();
}

function classifyFile(file) {
  const mime = (file.type || "").toLowerCase();
  const ext = getExtension(file.name || "");

  if (IMAGE_TYPES.has(mime) || IMAGE_EXTENSIONS.has(ext)) {
    return {
      kind: "image",
      contentType: mime || "image/jpeg",
    };
  }

  if (DOCUMENT_TYPES.has(mime) || DOCUMENT_EXTENSIONS.has(ext)) {
    return {
      kind: "document",
      contentType: mime || "application/pdf",
    };
  }

  return null;
}

export default async function handler(req) {
  if (req.method !== "POST") {
    return json({ error: "Método não permitido." }, 405);
  }

  const session = getSession(req);
  if (!session) {
    return json({ error: "Conecte sua conta do LinkedIn antes de anexar arquivos." }, 401);
  }

  const cfg = getLinkedInConfig(req);
  const authorUrn = `urn:li:person:${session.sub}`;

  let formData;
  try {
    formData = await req.formData();
  } catch {
    return json({ error: "Não foi possível ler o arquivo enviado." }, 400);
  }

  const file = formData.get("file");
  if (!file || typeof file.arrayBuffer !== "function") {
    return json({ error: "Nenhum arquivo encontrado na requisição." }, 400);
  }

  if (file.size <= 0) {
    return json({ error: "O arquivo selecionado está vazio." }, 400);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    const limitMB = Math.floor(MAX_UPLOAD_BYTES / (1024 * 1024));
    return json(
      { error: `Arquivo muito grande. O limite por arquivo é de ${limitMB} MB.` },
      413
    );
  }

  const classified = classifyFile(file);
  if (!classified) {
    return json(
      {
        error:
          "Formato não suportado. Envie imagens (PNG, JPG, GIF, WEBP) ou documentos (PDF, DOC, DOCX, PPT, PPTX).",
      },
      400
    );
  }

  const initEndpoint =
    classified.kind === "image"
      ? "https://api.linkedin.com/rest/images?action=initializeUpload"
      : "https://api.linkedin.com/rest/documents?action=initializeUpload";

  try {
    // 1. Inicializar upload no LinkedIn
    const initRes = await fetch(initEndpoint, {
      method: "POST",
      headers: linkedInRestHeaders(session.accessToken, cfg.apiVersion, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({
        initializeUploadRequest: {
          owner: authorUrn,
        },
      }),
    });

    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok) {
      const detail = initData.message || initData.error || `HTTP ${initRes.status}`;
      return json(
        { error: `Falha ao inicializar envio no LinkedIn: ${detail}` },
        initRes.status >= 400 && initRes.status < 500 ? initRes.status : 502
      );
    }

    const uploadUrl = initData?.value?.uploadUrl;
    const assetUrn = classified.kind === "image" ? initData?.value?.image : initData?.value?.document;

    if (!uploadUrl || !assetUrn) {
      return json({ error: "Resposta inesperada do LinkedIn ao inicializar upload." }, 502);
    }

    // 2. Enviar os bytes do arquivo diretamente para a uploadUrl do LinkedIn
    const buffer = Buffer.from(await file.arrayBuffer());
    const uploadRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": classified.contentType,
      },
      body: buffer,
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text().catch(() => "");
      return json(
        {
          error: `Falha ao enviar o arquivo para o LinkedIn (HTTP ${uploadRes.status}). ${errText.slice(0, 140)}`,
        },
        502
      );
    }

    return json({
      ok: true,
      urn: assetUrn,
      kind: classified.kind,
      fileName: file.name || "arquivo",
      mimeType: classified.contentType,
      size: file.size,
    });
  } catch (err) {
    return json(
      { error: `Erro ao enviar arquivo para o LinkedIn: ${err.message || "erro desconhecido"}` },
      500
    );
  }
}

export const config = {
  path: "/api/linkedin/upload",
};
