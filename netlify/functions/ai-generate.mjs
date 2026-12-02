import { getAiConfig, json } from "./_lib/auth.mjs";

const SYSTEM_PROMPT = [
  "Você é um redator editorial especializado em posts para LinkedIn em português do Brasil.",
  "Escreva de forma humana, autêntica, clara e com boa escaneabilidade (parágrafos curtos e quebras de linha).",
  "Regras obrigatórias:",
  "- Nunca use sintaxe Markdown como **negrito**, *itálico* ou # títulos, pois o LinkedIn não renderiza Markdown.",
  "- Respeite rigorosamente o limite máximo de 3000 caracteres.",
  "- Retorne APENAS o texto final do post, sem explicações extras, sem aspas envolvendo o texto e sem introduções como 'Aqui está seu post:'.",
].join("\n");

function buildUserPrompt({ action, idea, draft, attachmentNames }) {
  const attachmentContext =
    Array.isArray(attachmentNames) && attachmentNames.length > 0
      ? `\n\nArquivos anexados ao post (ex.: diplomas/certificados/imagens): ${attachmentNames.join(", ")}.`
      : "";

  switch (action) {
    case "draft":
      return `Escreva um post completo e envolvente para o LinkedIn a partir da seguinte ideia:\n\n"${idea}"${attachmentContext}`;
    case "improve":
      return `Melhore a clareza, fluidez, impacto e estrutura do seguinte rascunho de post para LinkedIn, preservando a ideia original do autor:\n\n${draft}${attachmentContext}`;
    case "professional":
      return `Reescreva o post abaixo para o LinkedIn com um tom mais profissional, confiante e executivo, sem perder a naturalidade:\n\n${draft}${attachmentContext}`;
    case "personal":
      return `Reescreva o post abaixo para o LinkedIn com um tom mais pessoal, próximo e reflexivo, em primeira pessoa:\n\n${draft}${attachmentContext}`;
    case "hashtags":
      return `Mantenha o texto do post abaixo intacto e adicione ao final (em uma nova linha) de 4 a 6 hashtags relevantes e estratégicas em português para o LinkedIn:\n\n${draft}${attachmentContext}`;
    default:
      return null;
  }
}

async function callGeminiEndpoint({ endpoint, headers, userPrompt }) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1200,
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function generateWithGemini({ apiKey, model, userPrompt }) {
  const candidateModels = [...new Set([model, "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite"])];
  const errors = [];

  for (const candidate of candidateModels) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent`;
    const result = await callGeminiEndpoint({
      endpoint,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      userPrompt,
    });

    if (result.ok) {
      const text = (result.data?.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || "")
        .join("")
        .trim();
      if (!text) throw new Error("A IA retornou uma resposta vazia.");
      return text;
    }

    const msg = result.data?.error?.message || `Gemini HTTP ${result.status}`;
    errors.push(`${candidate}: ${msg}`);

    // If the error is auth/permission/quota (not model-not-found), stop immediately and report it clearly
    if (result.status !== 404 && result.status !== 400) {
      break;
    }
  }

  throw new Error(errors[0] || "Falha desconhecida ao consultar o Gemini.");
}

async function generateWithCohere({ apiKey, model, userPrompt }) {
  const candidateModels = [...new Set([model, "command-a-03-2025", "command-r-08-2024"])];
  const errors = [];

  for (const candidate of candidateModels) {
    const res = await fetch("https://api.cohere.com/v2/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: candidate,
        temperature: 0.7,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const content = data?.message?.content;
      const text = (
        Array.isArray(content)
          ? content.map((p) => p?.text || "").join("")
          : String(content || "")
      ).trim();
      if (!text) throw new Error("A IA retornou uma resposta vazia.");
      return text;
    }

    errors.push(data?.message || `Cohere HTTP ${res.status}`);
    if (res.status !== 404) break;
  }

  throw new Error(errors[0] || "Falha ao consultar a Cohere.");
}

async function generateWithOpenAICompatible({ endpoint, apiKey, model, userPrompt, label, extraHeaders = {} }) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  const rawText = await res.text().catch(() => "");
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const detail = data?.error?.message || data?.message || rawText.slice(0, 180) || `${label} HTTP ${res.status}`;
    throw new Error(detail);
  }

  const content = data?.choices?.[0]?.message?.content;
  const text = (
    Array.isArray(content)
      ? content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("")
      : String(content || "")
  ).trim();

  if (!text) {
    throw new Error(`${label} retornou resposta vazia (HTTP ${res.status}).`);
  }
  return text;
}

function sanitizeLinkedInText(raw) {
  return String(raw || "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .trim()
    .slice(0, 3000);
}

export default async function handler(req) {
  if (req.method !== "POST") {
    return json({ error: "Método não permitido." }, 405);
  }

  const ai = getAiConfig();
  if (!ai.enabled) {
    return json(
      {
        error:
          "Assistente de IA não configurado. Defina GITHUB_MODELS_TOKEN, OPENROUTER_API_KEY, GROQ_API_KEY, GEMINI_API_KEY ou OPENAI_API_KEY na Netlify.",
      },
      503
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requisição inválida." }, 400);
  }

  const action = String(body?.action || "");
  const idea = String(body?.idea || "").trim();
  const draft = String(body?.draft || "").trim();
  const attachmentNames = Array.isArray(body?.attachmentNames) ? body.attachmentNames : [];

  if (action === "draft" && !idea) {
    return json({ error: "Escreva uma ideia primeiro para gerar um rascunho." }, 400);
  }

  if (action !== "draft" && !draft) {
    return json({ error: "Escreva um texto no campo do post antes de aplicar esta ação." }, 400);
  }

  const userPrompt = buildUserPrompt({ action, idea, draft, attachmentNames });
  if (!userPrompt) {
    return json({ error: "Ação de IA desconhecida." }, 400);
  }

  try {
    let text;
    if (ai.provider === "cohere") {
      text = await generateWithCohere({
        apiKey: ai.apiKey,
        model: ai.model,
        userPrompt,
      });
    } else if (ai.provider === "cloudflare") {
      text = await generateWithOpenAICompatible({
        endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(ai.accountId)}/ai/v1/chat/completions`,
        apiKey: ai.apiKey,
        model: ai.model,
        userPrompt,
        label: "Cloudflare Workers AI",
      });
    } else if (ai.provider === "openrouter") {
      text = await generateWithOpenAICompatible({
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: ai.apiKey,
        model: ai.model,
        userPrompt,
        label: "OpenRouter",
        extraHeaders: {
          "HTTP-Referer": "https://publicador-lucas-brum.netlify.app",
          "X-Title": "Publicador LinkedIn",
        },
      });
    } else if (ai.provider === "groq") {
      text = await generateWithOpenAICompatible({
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: ai.apiKey,
        model: ai.model,
        userPrompt,
        label: "Groq",
      });
    } else if (ai.provider === "gemini") {
      text = await generateWithGemini({ apiKey: ai.apiKey, model: ai.model, userPrompt });
    } else {
      text = await generateWithOpenAICompatible({
        endpoint: "https://api.openai.com/v1/chat/completions",
        apiKey: ai.apiKey,
        model: ai.model,
        userPrompt,
        label: "OpenAI",
      });
    }

    return json({ ok: true, text: sanitizeLinkedInText(text) });
  } catch (err) {
    return json({ error: `Erro ao gerar texto com IA: ${err.message}` }, 502);
  }
}

export const config = {
  path: "/api/ai/generate",
};
