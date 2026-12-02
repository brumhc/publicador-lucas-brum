# Publicador LinkedIn — Do rascunho ao post publicado

Aplicativo web minimalista para redigir, pré-visualizar e publicar posts diretamente na sua conta do **LinkedIn**, com suporte a **anexos de diplomas, certificações e arquivos** (PDF, DOC, DOCX, PPT, PPTX e imagens PNG/JPG/WEBP/GIF) e assistente de IA opcional.

## Recursos

- **Login oficial com LinkedIn (OAuth 2.0 + OpenID Connect)** — sessão protegida em cookie `HttpOnly` criptografado com AES-256-GCM (o token nunca fica exposto no navegador).
- **Publicação direta na API REST oficial do LinkedIn (`/rest/posts`)**:
  - Posts somente texto (até 3.000 caracteres, com tratamento automático de caracteres especiais do formato *Little Text* do LinkedIn).
  - Posts com **1 documento** (`PDF`, `DOC`, `DOCX`, `PPT`, `PPTX`) — ideal para **diplomas e certificados**, com campo para personalizar o título exibido no feed.
  - Posts com **1 imagem ou galeria de até 20 imagens** (`PNG`, `JPG`, `WEBP`, `GIF`) com texto alternativo opcional.
  - Escolha de visibilidade (`Público` ou `Conexões`).
- **Prévia ao vivo** fiel ao cartão do LinkedIn (foto de perfil real após login, texto com destaque de `#hashtags`, prévia do documento ou grade de imagens).
- **Assistente de IA opcional** (`Escrever com IA`, `Melhorar escrita`, `Tom profissional`, `Tom pessoal`, `Sugerir hashtags`) compatível com **Google Gemini** ou **OpenAI**. Funciona normalmente sem IA caso você não configure nenhuma chave.
- **Zero dependências externas** nas funções serverless — pronto para deploy direto na Netlify com Node.js 20+.

---

## Estrutura do projeto

```text
linkedin-publisher/
├── netlify.toml                         # Configuração da Netlify (public + functions)
├── package.json                         # Metadados e script local (netlify dev)
├── .env.example                         # Modelo das variáveis de ambiente
├── public/
│   ├── index.html                       # Estrutura da página
│   ├── styles.css                       # Tema editorial claro fiel ao layout
│   └── app.js                           # Prévia ao vivo, anexos, rascunho local e chamadas API
└── netlify/
    └── functions/
        ├── _lib/auth.mjs                # Criptografia de sessão, cookies e headers LinkedIn
        ├── auth-login.mjs               # GET  /api/auth/login
        ├── auth-callback.mjs            # GET  /api/auth/callback
        ├── auth-logout.mjs              # POST /api/auth/logout
        ├── session.mjs                  # GET  /api/session
        ├── linkedin-upload.mjs          # POST /api/linkedin/upload (imagens e documentos)
        ├── linkedin-publish.mjs         # POST /api/linkedin/publish (criação do post)
        └── ai-generate.mjs              # POST /api/ai/generate (IA opcional)
```

---

## Passo 1 — Criar o App no LinkedIn Developers

1. Acesse [LinkedIn Developers](https://www.linkedin.com/developers/apps) e clique em **Create app**.
2. Preencha o nome do app (ex.: `Meu Publicador LinkedIn`), associe a uma Página do LinkedIn (pode ser uma página própria simples) e envie um logo.
3. Na aba **Products**, clique em **Request access** para ativar **dois** produtos gratuitos (aprovação imediata):
   - **Sign In with LinkedIn using OpenID Connect**
   - **Share on LinkedIn**
4. Na aba **Auth**:
   - Copie o **Client ID** e o **Primary Client Secret**.
   - Em **OAuth 2.0 settings → Authorized redirect URLs for your app**, adicione a URL de callback do seu site na Netlify:
     ```text
     https://SEU-SITE.netlify.app/api/auth/callback
     ```
     *(Se também for testar localmente, adicione `http://localhost:8888/api/auth/callback`.)*

---

## Passo 2 — Publicar na Netlify

1. Crie um novo site na [Netlify](https://app.netlify.com/) conectado ao repositório (ou suba esta pasta `linkedin-publisher/` em um repositório próprio).
   - Se subir dentro do repositório atual, defina **Base directory** = `linkedin-publisher`, **Publish directory** = `public` e **Functions directory** = `netlify/functions`.
2. Em **Site configuration → Environment variables**, adicione:

| Variável | Obrigatória? | Exemplo / Descrição |
| --- | --- | --- |
| `LINKEDIN_CLIENT_ID` | Sim | Client ID copiado do LinkedIn Developers |
| `LINKEDIN_CLIENT_SECRET` | Sim | Client Secret copiado do LinkedIn Developers |
| `LINKEDIN_REDIRECT_URI` | Recomendada | `https://SEU-SITE.netlify.app/api/auth/callback` |
| `SESSION_SECRET` | Sim | Frase aleatória longa (mín. 32 caracteres) para criptografar a sessão |
| `LINKEDIN_API_VERSION` | Opcional | Versão mensal da API REST do LinkedIn (padrão: `202601`) |
| `GEMINI_API_KEY` | Opcional | Chave do Google AI Studio para ativar os botões de IA |
| `OPENAI_API_KEY` | Opcional | Alternativa ao Gemini para ativar os botões de IA |

3. Faça um **Trigger deploy** (ou novo push).
4. Abra seu site, clique em **Conectar LinkedIn** no canto superior direito, autorize sua conta e comece a publicar!

---

## Limites importantes da API do LinkedIn e da Netlify

- **Tamanho dos anexos:** até **5 MB por arquivo** (limite seguro para o teto de 6 MB de payload síncrono das Netlify Functions).
- **Combinação de anexos:** o LinkedIn permite **1 documento (PDF/DOC/PPT)** OU **de 1 a 20 imagens** em cada publicação (não permite misturar PDF + imagens no mesmo post).
- **Validade da conexão:** o token de acesso do LinkedIn dura até 60 dias; após expirar, basta clicar novamente em **Conectar LinkedIn**.

---

## Execução local (opcional)

Caso queira rodar no seu computador (requer [Node.js 20+](https://nodejs.org/)):

```bash
cd linkedin-publisher
cp .env.example .env
# Preencha suas credenciais no arquivo .env
npm run dev
```

O aplicativo abrirá em `http://localhost:8888`.
