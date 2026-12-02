const DRAFT_STORAGE_KEY = "linkedin_publisher_draft_v1";
const MAX_POST_LENGTH = 3000;
const MAX_IMAGES = 20;

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const DOCUMENT_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".ppt", ".pptx"]);

const state = {
  configured: true,
  connected: false,
  user: null,
  aiEnabled: false,
  aiProvider: null,
  maxFileSizeMB: 5,
  busyAi: false,
  busyPublish: false,
  // Each attachment: { id, file, kind: 'image'|'document', previewUrl, title, altText }
  attachments: [],
};

// DOM elements
const els = {
  homeBtn: document.getElementById("homeBtn"),
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  connectBtn: document.getElementById("connectBtn"),
  disconnectBtn: document.getElementById("disconnectBtn"),
  setupBanner: document.getElementById("setupBanner"),

  ideaInput: document.getElementById("ideaInput"),
  generateDraftBtn: document.getElementById("generateDraftBtn"),
  aiOptionalTag: document.getElementById("aiOptionalTag"),
  aiHint: document.getElementById("aiHint"),
  aiPills: document.querySelectorAll("[data-ai-action]"),

  postInput: document.getElementById("postInput"),
  charCounter: document.getElementById("charCounter"),

  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("fileInput"),
  maxFileSizeLabel: document.getElementById("maxFileSizeLabel"),
  attachmentList: document.getElementById("attachmentList"),

  visibilitySelect: document.getElementById("visibilitySelect"),
  previewAvatarImg: document.getElementById("previewAvatarImg"),
  previewAvatarFallback: document.getElementById("previewAvatarFallback"),
  previewName: document.getElementById("previewName"),
  previewSub: document.getElementById("previewSub"),
  previewBody: document.getElementById("previewBody"),
  previewMedia: document.getElementById("previewMedia"),

  publishBtn: document.getElementById("publishBtn"),
  publishHelper: document.getElementById("publishHelper"),
  successCard: document.getElementById("successCard"),
  successPostLink: document.getElementById("successPostLink"),
  newPostBtn: document.getElementById("newPostBtn"),
  toastContainer: document.getElementById("toastContainer"),
};

// ---------- Helpers ----------

function showToast(message, type = "info") {
  const node = document.createElement("div");
  node.className = `toast ${type === "error" ? "is-error" : type === "success" ? "is-success" : ""}`;
  node.textContent = message;
  els.toastContainer.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, 4600);
}

function makeId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getExtension(name = "") {
  const idx = name.lastIndexOf(".");
  return idx === -1 ? "" : name.slice(idx).toLowerCase();
}

function stripExtension(name = "") {
  const idx = name.lastIndexOf(".");
  return idx === -1 ? name : name.slice(0, idx);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

function getInitials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function classifyFile(file) {
  const mime = (file.type || "").toLowerCase();
  const ext = getExtension(file.name);
  if (mime.startsWith("image/") && IMAGE_EXTENSIONS.has(ext || ".jpg")) return "image";
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (DOCUMENT_EXTENSIONS.has(ext) || mime === "application/pdf") return "document";
  return null;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatPreviewHtml(text) {
  const safe = escapeHtml(text);
  // Highlight #hashtags like LinkedIn does
  return safe.replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, '$1<span class="preview-hashtag">$2</span>');
}

function saveDraft() {
  try {
    localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        idea: els.ideaInput.value,
        post: els.postInput.value,
        visibility: els.visibilitySelect.value,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.idea === "string") els.ideaInput.value = saved.idea;
    if (typeof saved.post === "string") els.postInput.value = saved.post.slice(0, MAX_POST_LENGTH);
    if (saved.visibility === "PUBLIC" || saved.visibility === "CONNECTIONS") {
      els.visibilitySelect.value = saved.visibility;
    }
  } catch {
    // Ignore malformed saved draft
  }
}

// ---------- UI Rendering ----------

function renderSession() {
  els.setupBanner.hidden = state.configured;
  els.maxFileSizeLabel.textContent = String(state.maxFileSizeMB);

  if (state.connected && state.user) {
    els.statusDot.classList.add("is-online");
    els.statusText.textContent = `Conectado como ${state.user.name}`;
    els.connectBtn.hidden = true;
    els.disconnectBtn.hidden = false;

    els.previewName.textContent = state.user.name;
    if (state.user.picture) {
      els.previewAvatarImg.src = state.user.picture;
      els.previewAvatarImg.alt = state.user.name;
      els.previewAvatarImg.hidden = false;
      els.previewAvatarFallback.hidden = true;
    } else {
      els.previewAvatarImg.hidden = true;
      els.previewAvatarFallback.hidden = false;
      els.previewAvatarFallback.textContent = getInitials(state.user.name);
    }
  } else {
    els.statusDot.classList.remove("is-online");
    els.statusText.textContent = state.configured
      ? "Conta não conectada"
      : "Aguardando credenciais";
    els.connectBtn.hidden = !state.configured;
    els.disconnectBtn.hidden = true;

    els.previewName.textContent = "Sua conta do LinkedIn";
    els.previewAvatarImg.hidden = true;
    els.previewAvatarFallback.hidden = false;
    els.previewAvatarFallback.textContent = "LI";
  }

  // Optional AI controls
  els.aiOptionalTag.hidden = state.aiEnabled;
  els.aiHint.hidden = state.aiEnabled;
  updateControlsState();
}

function updateControlsState() {
  const ideaText = els.ideaInput.value.trim();
  const postText = els.postInput.value;
  const trimmedPost = postText.trim();
  const len = postText.length;

  // Counter
  els.charCounter.textContent = `${len} / ${MAX_POST_LENGTH}`;
  els.charCounter.classList.toggle("is-warn", len >= 2700 && len < MAX_POST_LENGTH);
  els.charCounter.classList.toggle("is-limit", len >= MAX_POST_LENGTH);

  // AI Draft button
  els.generateDraftBtn.disabled = !state.aiEnabled || state.busyAi || !ideaText;

  // AI quick action pills
  els.aiPills.forEach((btn) => {
    btn.disabled = !state.aiEnabled || state.busyAi || !trimmedPost;
    if (!state.aiEnabled) {
      btn.title = "Recurso opcional — configure GEMINI_API_KEY ou OPENAI_API_KEY para ativar.";
    } else {
      btn.title = "";
    }
  });

  // Preview text & visibility
  const visLabel = els.visibilitySelect.value === "CONNECTIONS" ? "Conexões" : "Público";
  els.previewSub.textContent = `Agora · ${visLabel}`;

  if (trimmedPost) {
    els.previewBody.classList.remove("is-placeholder");
    els.previewBody.innerHTML = formatPreviewHtml(postText);
  } else {
    els.previewBody.classList.add("is-placeholder");
    els.previewBody.textContent = "Seu post aparece aqui.";
  }

  // Publish CTA
  const hasContent = Boolean(trimmedPost || state.attachments.length > 0);
  els.publishBtn.disabled = state.busyPublish || !state.connected || !hasContent;

  if (!state.configured) {
    els.publishHelper.textContent = "Configure as variáveis do LinkedIn na Netlify para habilitar a publicação.";
  } else if (!state.connected) {
    els.publishHelper.textContent = "Conecte sua conta do LinkedIn no topo para publicar diretamente.";
  } else if (!hasContent) {
    els.publishHelper.textContent = "Escreva seu texto ou anexe um diploma/certificado para publicar.";
  } else {
    els.publishHelper.textContent = `Pronto para publicar como ${state.user?.name || "sua conta"} (${visLabel}).`;
  }
}

function renderAttachments() {
  if (state.attachments.length === 0) {
    els.attachmentList.hidden = true;
    els.attachmentList.innerHTML = "";
    els.previewMedia.hidden = true;
    els.previewMedia.innerHTML = "";
    updateControlsState();
    return;
  }

  els.attachmentList.hidden = false;
  els.attachmentList.innerHTML = "";

  for (const item of state.attachments) {
    const card = document.createElement("div");
    card.className = "attachment-item";

    if (item.kind === "image") {
      const img = document.createElement("img");
      img.className = "attachment-thumb";
      img.src = item.previewUrl;
      img.alt = item.file.name;
      card.appendChild(img);
    } else {
      const badge = document.createElement("div");
      badge.className = "attachment-doc-badge";
      badge.textContent = getExtension(item.file.name).replace(".", "").toUpperCase() || "DOC";
      card.appendChild(badge);
    }

    const info = document.createElement("div");
    info.className = "attachment-info";

    const nameRow = document.createElement("div");
    nameRow.className = "attachment-name-row";

    const nameEl = document.createElement("span");
    nameEl.className = "attachment-name";
    nameEl.textContent = item.file.name;

    const sizeEl = document.createElement("span");
    sizeEl.className = "attachment-size";
    sizeEl.textContent = formatBytes(item.file.size);

    nameRow.append(nameEl, sizeEl);
    info.appendChild(nameRow);

    // Editable title (for documents) or alt text (for images)
    const metaInput = document.createElement("input");
    metaInput.type = "text";
    metaInput.className = "attachment-meta-input";
    if (item.kind === "document") {
      metaInput.placeholder = "Título do diploma/documento exibido no LinkedIn";
      metaInput.value = item.title;
      metaInput.maxLength = 400;
      metaInput.addEventListener("input", (e) => {
        item.title = e.target.value;
        renderPreviewMedia();
      });
    } else {
      metaInput.placeholder = "Texto alternativo (opcional, acessibilidade)";
      metaInput.value = item.altText;
      metaInput.maxLength = 300;
      metaInput.addEventListener("input", (e) => {
        item.altText = e.target.value;
      });
    }
    info.appendChild(metaInput);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-remove-attachment";
    removeBtn.setAttribute("aria-label", `Remover ${item.file.name}`);
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeAttachment(item.id));

    card.append(info, removeBtn);
    els.attachmentList.appendChild(card);
  }

  renderPreviewMedia();
  updateControlsState();
}

function renderPreviewMedia() {
  if (state.attachments.length === 0) {
    els.previewMedia.hidden = true;
    els.previewMedia.innerHTML = "";
    return;
  }

  els.previewMedia.hidden = false;
  els.previewMedia.innerHTML = "";

  const first = state.attachments[0];
  if (first.kind === "document") {
    const ext = getExtension(first.file.name).replace(".", "").toUpperCase() || "PDF";
    const docCard = document.createElement("div");
    docCard.className = "preview-doc-card";
    docCard.innerHTML = `
      <div class="preview-doc-header">
        <span class="preview-doc-title">${escapeHtml(first.title.trim() || first.file.name)}</span>
        <span class="preview-doc-ext">${escapeHtml(ext)}</span>
      </div>
      <div class="preview-doc-sheet">
        <div class="preview-doc-icon">${escapeHtml(ext)}</div>
        <p class="preview-doc-filename">${escapeHtml(first.file.name)}</p>
        <p class="preview-doc-meta">Documento anexado &middot; ${escapeHtml(formatBytes(first.file.size))}</p>
      </div>
    `;
    els.previewMedia.appendChild(docCard);
    return;
  }

  // Single image
  if (state.attachments.length === 1) {
    const img = document.createElement("img");
    img.className = "preview-single-img";
    img.src = first.previewUrl;
    img.alt = first.altText || first.file.name;
    els.previewMedia.appendChild(img);
    return;
  }

  // Multi-image grid (up to 4 shown + "+N" overlay)
  const grid = document.createElement("div");
  grid.className = "preview-img-grid";
  const visible = state.attachments.slice(0, 4);
  const remaining = state.attachments.length - visible.length;

  visible.forEach((item, idx) => {
    const tile = document.createElement("div");
    tile.className = "preview-grid-tile";
    const img = document.createElement("img");
    img.src = item.previewUrl;
    img.alt = item.altText || item.file.name;
    tile.appendChild(img);

    if (idx === visible.length - 1 && remaining > 0) {
      const overlay = document.createElement("div");
      overlay.className = "preview-grid-more";
      overlay.textContent = `+${remaining}`;
      tile.appendChild(overlay);
    }

    grid.appendChild(tile);
  });

  els.previewMedia.appendChild(grid);
}

// ---------- Attachments Handling ----------

function clearAttachments() {
  for (const item of state.attachments) {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }
  state.attachments = [];
  els.fileInput.value = "";
  renderAttachments();
}

function removeAttachment(id) {
  const idx = state.attachments.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [removed] = state.attachments.splice(idx, 1);
  if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  renderAttachments();
}

function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const maxBytes = state.maxFileSizeMB * 1024 * 1024;
  els.successCard.hidden = true;

  for (const file of files) {
    const kind = classifyFile(file);
    if (!kind) {
      showToast(
        `"${file.name}" não é suportado. Use PDF, DOC, DOCX, PPT, PPTX ou imagens (PNG, JPG, WEBP, GIF).`,
        "error"
      );
      continue;
    }

    if (file.size > maxBytes) {
      showToast(
        `"${file.name}" excede o limite de ${state.maxFileSizeMB} MB por arquivo.`,
        "error"
      );
      continue;
    }

    const hasDoc = state.attachments.some((a) => a.kind === "document");
    const hasImg = state.attachments.some((a) => a.kind === "image");

    if (kind === "document") {
      if (hasImg) {
        showToast(
          "O LinkedIn não permite misturar documento e imagens no mesmo post. Remova as imagens para anexar um PDF/documento.",
          "error"
        );
        continue;
      }
      if (hasDoc) {
        // Replace existing document cleanly
        clearAttachments();
        showToast("Documento anterior substituído pelo novo arquivo.", "info");
      }
      state.attachments.push({
        id: makeId(),
        file,
        kind: "document",
        previewUrl: null,
        title: stripExtension(file.name).replace(/[_-]+/g, " ").trim(),
        altText: "",
      });
    } else {
      if (hasDoc) {
        showToast(
          "Você já anexou um documento. Remova o documento primeiro se preferir publicar imagens.",
          "error"
        );
        continue;
      }
      if (state.attachments.length >= MAX_IMAGES) {
        showToast(`O LinkedIn permite no máximo ${MAX_IMAGES} imagens por post.`, "error");
        break;
      }
      state.attachments.push({
        id: makeId(),
        file,
        kind: "image",
        previewUrl: URL.createObjectURL(file),
        title: "",
        altText: "",
      });
    }
  }

  els.fileInput.value = "";
  renderAttachments();
}

// ---------- API Calls ----------

async function loadSession() {
  try {
    const res = await fetch("/api/session", { credentials: "same-origin" });
    if (!res.ok) throw new Error("Falha ao consultar sessão.");
    const data = await res.json();
    state.configured = Boolean(data.configured);
    state.connected = Boolean(data.connected);
    state.user = data.user || null;
    state.aiEnabled = Boolean(data.aiEnabled);
    state.aiProvider = data.aiProvider || null;
    state.maxFileSizeMB = Number(data.maxFileSizeMB) || 5;
  } catch {
    state.configured = false;
    state.connected = false;
    state.user = null;
  }
  renderSession();
}

async function logout() {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    state.connected = false;
    state.user = null;
    renderSession();
    showToast("Conta desconectada.", "info");
  } catch {
    showToast("Não foi possível desconectar agora.", "error");
  }
}

async function runAiAction(action, triggerBtn) {
  if (!state.aiEnabled || state.busyAi) return;

  const originalLabel = triggerBtn.textContent;
  state.busyAi = true;
  triggerBtn.textContent = "Gerando...";
  updateControlsState();

  try {
    const res = await fetch("/api/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        idea: els.ideaInput.value.trim(),
        draft: els.postInput.value.trim(),
        attachmentNames: state.attachments.map((a) => a.title || a.file.name),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.text) {
      throw new Error(data.error || "Não foi possível gerar o texto.");
    }

    els.postInput.value = data.text.slice(0, MAX_POST_LENGTH);
    saveDraft();
    els.successCard.hidden = true;
    showToast("Texto atualizado no editor.", "success");
  } catch (err) {
    showToast(err.message || "Erro ao chamar a IA.", "error");
  } finally {
    state.busyAi = false;
    triggerBtn.textContent = originalLabel;
    updateControlsState();
  }
}

async function uploadSingleAttachment(item) {
  const form = new FormData();
  form.append("file", item.file, item.file.name);

  const res = await fetch("/api/linkedin/upload", {
    method: "POST",
    credentials: "same-origin",
    body: form,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.urn) {
    throw new Error(data.error || `Falha ao enviar "${item.file.name}".`);
  }

  return {
    urn: data.urn,
    kind: data.kind,
    fileName: item.file.name,
    title: item.title,
    altText: item.altText,
  };
}

async function publishPost() {
  if (state.busyPublish || !state.connected) return;

  const commentary = els.postInput.value.trim();
  if (!commentary && state.attachments.length === 0) return;

  state.busyPublish = true;
  els.successCard.hidden = true;
  updateControlsState();

  try {
    const uploadedAttachments = [];
    for (let i = 0; i < state.attachments.length; i++) {
      const item = state.attachments[i];
      els.publishBtn.textContent =
        state.attachments.length > 1
          ? `Enviando anexo ${i + 1} de ${state.attachments.length}...`
          : "Enviando anexo para o LinkedIn...";
      const uploaded = await uploadSingleAttachment(item);
      uploadedAttachments.push(uploaded);
    }

    els.publishBtn.textContent = "Publicando no LinkedIn...";
    const res = await fetch("/api/linkedin/publish", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commentary,
        visibility: els.visibilitySelect.value,
        attachments: uploadedAttachments,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Não foi possível publicar no LinkedIn.");
    }

    els.successPostLink.href = data.postUrl || "https://www.linkedin.com/feed/";
    els.successCard.hidden = false;
    showToast("Publicação enviada com sucesso para o LinkedIn!", "success");
  } catch (err) {
    showToast(err.message || "Erro inesperado ao publicar.", "error");
  } finally {
    state.busyPublish = false;
    els.publishBtn.textContent = "Publicar no LinkedIn";
    updateControlsState();
  }
}

function handleQueryFeedback() {
  const url = new URL(window.location.href);
  const connected = url.searchParams.get("connected");
  const error = url.searchParams.get("error");

  if (connected === "1") {
    showToast("Conta do LinkedIn conectada com sucesso!", "success");
  } else if (error) {
    const friendlyErrors = {
      not_configured: "Configure LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET e SESSION_SECRET na Netlify.",
      invalid_state: "Sessão de login expirada. Tente conectar novamente.",
      userinfo_failed: "Não foi possível ler seu perfil do LinkedIn. Verifique se o produto OpenID Connect está ativo.",
    };
    showToast(friendlyErrors[error] || `Erro na autenticação do LinkedIn: ${error}`, "error");
  }

  if (connected || error) {
    url.searchParams.delete("connected");
    url.searchParams.delete("error");
    window.history.replaceState({}, "", url.pathname);
  }
}

// ---------- Events ----------

els.ideaInput.addEventListener("input", () => {
  saveDraft();
  updateControlsState();
});

els.postInput.addEventListener("input", () => {
  els.successCard.hidden = true;
  saveDraft();
  updateControlsState();
});

els.visibilitySelect.addEventListener("change", () => {
  saveDraft();
  updateControlsState();
});

els.generateDraftBtn.addEventListener("click", () => {
  runAiAction("draft", els.generateDraftBtn);
});

els.aiPills.forEach((btn) => {
  btn.addEventListener("click", () => {
    runAiAction(btn.dataset.aiAction, btn);
  });
});

els.dropzone.addEventListener("click", () => els.fileInput.click());
els.dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.fileInput.click();
  }
});

els.fileInput.addEventListener("change", (e) => {
  addFiles(e.target.files);
});

["dragenter", "dragover"].forEach((evt) => {
  els.dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    els.dropzone.classList.add("is-dragover");
  });
});

["dragleave", "drop"].forEach((evt) => {
  els.dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("is-dragover");
  });
});

els.dropzone.addEventListener("drop", (e) => {
  addFiles(e.dataTransfer?.files);
});

els.disconnectBtn.addEventListener("click", logout);
els.publishBtn.addEventListener("click", publishPost);

function resetWorkspace(notify = false) {
  const hadContent = Boolean(
    els.ideaInput.value.trim() ||
      els.postInput.value.trim() ||
      state.attachments.length > 0 ||
      !els.successCard.hidden
  );

  els.ideaInput.value = "";
  els.postInput.value = "";
  els.visibilitySelect.value = "PUBLIC";
  clearAttachments();
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  els.successCard.hidden = true;
  updateControlsState();
  window.scrollTo({ top: 0, behavior: "smooth" });
  els.ideaInput.focus();

  if (notify && hadContent) {
    showToast("Rascunho e anexos limpos. Pronto para um novo post!", "info");
  }
}

els.homeBtn.addEventListener("click", () => resetWorkspace(true));
els.newPostBtn.addEventListener("click", () => resetWorkspace(false));

// ---------- Init ----------

restoreDraft();
handleQueryFeedback();
updateControlsState();
loadSession();
