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
  const isVertexExpressKey = apiKey.startsWith("AQ.");

  const attempts = isVertexExpressKey
    ? [
        {
          endpoint: `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          headers: { "Content-Type": "application/json" },
        },
        {
          endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
        },
      ]
    : [
        {
          endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
        },
      ];

  const errors = [];

  for (const attempt of attempts) {
    const result = await callGeminiEndpoint({ ...attempt, userPrompt });
    if (result.ok) {
      const text = (result.data?.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || "")
        .join("")
        .trim();
      if (!text) throw new Error("A IA retornou uma resposta vazia.");
      return text;
    }
    errors.push(result.data?.error?.message || `Gemini HTTP ${result.status}`);
  }

  throw new Error(errors[0] || "Falha desconhecida ao consultar o Gemini.");
}

async function generateWithOpenAI({ apiKey, model, userPrompt }) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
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

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenAI HTTP ${res.status}`);
  }

  const text = (data?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("A IA retornou uma resposta vazia.");
  return text;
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
          "Assistente de IA não configurado. Defina GEMINI_API_KEY ou OPENAI_API_KEY nas variáveis de ambiente da Netlify se desejar usar este recurso opcional.",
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
    const text =
      ai.provider === "gemini"
        ? await generateWithGemini({ apiKey: ai.apiKey, model: ai.model, userPrompt })
        : await generateWithOpenAI({ apiKey: ai.apiKey, model: ai.model, userPrompt });

    return json({ ok: true, text: text.slice(0, 3000) });
  } catch (err) {
    return json({ error: `Erro ao gerar texto com IA: ${err.message}` }, 502);
  }
}

export const config = {
  path: "/api/ai/generate",
};
