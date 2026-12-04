(() => {
  "use strict";

  const THEME_STORAGE_KEY = "theme-preference";
  const API_KEY_STORAGE_KEY = "gemini-api-key";
  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  const state = {
    imageDataUrl: null,
    mimeType: "image/png",
    isAnalyzing: false,
    recognition: null,
    isListening: false,
  };

  // DOM Elements
  const themeButtons = document.querySelectorAll("[data-theme-choice]");
  const captureBtn = document.getElementById("captureBtn");
  const recaptureBtn = document.getElementById("recaptureBtn");
  const clearCaptureBtn = document.getElementById("clearCaptureBtn");
  const imageFileInput = document.getElementById("imageFileInput");
  const previewCard = document.getElementById("previewCard");
  const previewEmpty = document.getElementById("previewEmpty");
  const previewActive = document.getElementById("previewActive");
  const previewImage = document.getElementById("previewImage");
  const previewMetaText = document.getElementById("previewMetaText");

  const chipButtons = document.querySelectorAll(".chip");
  const promptForm = document.getElementById("promptForm");
  const promptInput = document.getElementById("promptInput");
  const analyzeBtn = document.getElementById("analyzeBtn");
  const serverStatusBadge = document.getElementById("serverStatusBadge");
  const responseRegion = document.getElementById("responseRegion");

  const micBtn = document.getElementById("micBtn");
  const micBtnLabel = document.getElementById("micBtnLabel");
  const micStatus = document.getElementById("micStatus");

  const openSettingsBtn = document.getElementById("openSettingsBtn");
  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  const settingsDrawer = document.getElementById("settingsDrawer");
  const drawerBackdrop = document.getElementById("drawerBackdrop");
  const settingsForm = document.getElementById("settingsForm");
  const apiKeyInput = document.getElementById("apiKeyInput");
  const toggleKeyVisibilityBtn = document.getElementById("toggleKeyVisibilityBtn");
  const clearApiKeyBtn = document.getElementById("clearApiKeyBtn");
  const drawerFeedback = document.getElementById("drawerFeedback");
  const keyStatusDot = document.getElementById("keyStatusDot");

  // ---------------------------------------------------------------------------
  // Theme Switcher (Light | Dark | System)
  // ---------------------------------------------------------------------------
  function getThemePreference() {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") {
      return saved;
    }
    return "system";
  }

  function applyTheme(preference) {
    const resolved =
      preference === "system" ? (mediaQuery.matches ? "dark" : "light") : preference;
    document.documentElement.setAttribute("data-theme", resolved);
    themeButtons.forEach((btn) => {
      const active = btn.dataset.themeChoice === preference;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function setThemePreference(preference) {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
    applyTheme(preference);
  }

  themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setThemePreference(btn.dataset.themeChoice || "system");
    });
  });

  mediaQuery.addEventListener("change", () => {
    if (getThemePreference() === "system") {
      applyTheme("system");
    }
  });

  applyTheme(getThemePreference());

  // ---------------------------------------------------------------------------
  // API Key Settings Drawer
  // ---------------------------------------------------------------------------
  function getSavedApiKey() {
    return (localStorage.getItem(API_KEY_STORAGE_KEY) || "").trim();
  }

  function refreshKeyIndicator() {
    const hasKey = Boolean(getSavedApiKey());
    keyStatusDot.classList.toggle("is-configured", hasKey);
    openSettingsBtn.title = hasKey
      ? "Using GEMINI_API_KEY saved in browser"
      : "Using server .env GEMINI_API_KEY";
  }

  function openDrawer() {
    apiKeyInput.value = getSavedApiKey();
    drawerFeedback.textContent = "";
    drawerBackdrop.hidden = false;
    settingsDrawer.classList.add("is-open");
    settingsDrawer.setAttribute("aria-hidden", "false");
    apiKeyInput.focus();
  }

  function closeDrawer() {
    settingsDrawer.classList.remove("is-open");
    settingsDrawer.setAttribute("aria-hidden", "true");
    drawerBackdrop.hidden = true;
  }

  openSettingsBtn.addEventListener("click", openDrawer);
  closeSettingsBtn.addEventListener("click", closeDrawer);
  drawerBackdrop.addEventListener("click", closeDrawer);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && settingsDrawer.classList.contains("is-open")) {
      closeDrawer();
    }
  });

  toggleKeyVisibilityBtn.addEventListener("click", () => {
    const isPassword = apiKeyInput.type === "password";
    apiKeyInput.type = isPassword ? "text" : "password";
    toggleKeyVisibilityBtn.textContent = isPassword ? "Hide" : "Show";
  });

  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const key = apiKeyInput.value.trim();
    if (!key) {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
      drawerFeedback.textContent = "Cleared browser key. Requests will fall back to server .env.";
    } else {
      localStorage.setItem(API_KEY_STORAGE_KEY, key);
      drawerFeedback.textContent = "API key saved to localStorage (sent via X-API-Key).";
    }
    refreshKeyIndicator();
  });

  clearApiKeyBtn.addEventListener("click", () => {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    apiKeyInput.value = "";
    drawerFeedback.textContent = "Reverted to server .env GEMINI_API_KEY.";
    refreshKeyIndicator();
  });

  refreshKeyIndicator();

  // ---------------------------------------------------------------------------
  // Screen Capture, File Upload, and Clipboard Paste
  // ---------------------------------------------------------------------------
  function setPreview(dataUrl, sourceLabel, width, height) {
    state.imageDataUrl = dataUrl;
    const match = /^data:([^;]+);base64,/.exec(dataUrl);
    state.mimeType = match ? match[1] : "image/png";

    previewImage.src = dataUrl;
    previewCard.classList.remove("is-empty");
    previewEmpty.hidden = true;
    previewActive.hidden = false;

    const dims = width && height ? ` • ${width}×${height}` : "";
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    previewMetaText.textContent = `${sourceLabel}${dims} • ${time}`;
  }

  function clearPreview() {
    state.imageDataUrl = null;
    previewImage.removeAttribute("src");
    previewCard.classList.add("is-empty");
    previewActive.hidden = true;
    previewEmpty.hidden = false;
    previewMetaText.textContent = "Ready";
  }

  async function captureScreen() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      renderErrorCard(
        "Screen Capture Unavailable",
        "Your browser does not support getDisplayMedia(). Try HTTPS/localhost or upload/paste an image."
      );
      return;
    }

    let stream;
    try {
      serverStatusBadge.textContent = "Selecting screen...";
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "always" },
        audio: false,
      });

      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;

      await new Promise((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("Failed to load display video stream."));
      });

      await video.play();
      // Wait a frame so browsers paint the first captured image before drawing.
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/png");
      setPreview(dataUrl, "Screen capture", canvas.width, canvas.height);
      serverStatusBadge.textContent = "Screen ready";
    } catch (err) {
      if (err && err.name === "NotAllowedError") {
        serverStatusBadge.textContent = "Capture cancelled";
      } else {
        serverStatusBadge.textContent = "Capture error";
        renderErrorCard("Screen Capture Failed", err ? err.message : "Unknown capture error.");
      }
    } finally {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    }
  }

  function loadImageFile(file, sourceLabel) {
    if (!file || !file.type.startsWith("image/")) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const img = new Image();
      img.onload = () => setPreview(dataUrl, sourceLabel, img.naturalWidth, img.naturalHeight);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  captureBtn.addEventListener("click", captureScreen);
  recaptureBtn.addEventListener("click", captureScreen);
  clearCaptureBtn.addEventListener("click", clearPreview);

  imageFileInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) {
      loadImageFile(file, file.name);
      imageFileInput.value = "";
    }
  });

  document.addEventListener("paste", (event) => {
    const items = event.clipboardData && event.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          loadImageFile(file, "Pasted image");
          break;
        }
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Quick-Action Prompt Chips & Web Speech API Mic Input
  // ---------------------------------------------------------------------------
  chipButtons.forEach((chip) => {
    chip.addEventListener("click", () => {
      promptInput.value = chip.dataset.prompt || chip.textContent || "";
      promptInput.focus();
    });
  });

  const SpeechRecognitionCtor =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;

  if (!SpeechRecognitionCtor) {
    micBtn.disabled = true;
    micBtn.title = "Speech recognition is not supported in this browser";
    micStatus.textContent = "Voice unavailable";
  } else {
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;

    let basePromptText = "";

    recognition.onstart = () => {
      state.isListening = true;
      basePromptText = promptInput.value.trim();
      micBtn.classList.add("is-listening");
      micBtn.setAttribute("aria-pressed", "true");
      micBtnLabel.textContent = "Listening...";
      micStatus.textContent = "Speak now";
    };

    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      const cleaned = transcript.trim();
      promptInput.value = basePromptText ? `${basePromptText} ${cleaned}` : cleaned;
    };

    recognition.onerror = (event) => {
      micStatus.textContent = `Mic error: ${event.error}`;
    };

    recognition.onend = () => {
      state.isListening = false;
      micBtn.classList.remove("is-listening");
      micBtn.setAttribute("aria-pressed", "false");
      micBtnLabel.textContent = "Speak";
      if (micStatus.textContent === "Speak now") {
        micStatus.textContent = "";
      }
    };

    state.recognition = recognition;

    micBtn.addEventListener("click", () => {
      if (state.isListening) {
        state.recognition.stop();
      } else {
        micStatus.textContent = "";
        state.recognition.start();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Markdown Rendering + Copyable Code Blocks
  // ---------------------------------------------------------------------------
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderInlineMarkdown(raw) {
    const codeTokens = [];
    let text = raw.replace(/`([^`]+)`/g, (_m, code) => {
      const token = `\u0000CODE${codeTokens.length}\u0000`;
      codeTokens.push(`<code>${escapeHtml(code)}</code>`);
      return token;
    });

    text = escapeHtml(text);

    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeTokens[Number(idx)] || "");
    return text;
  }

  function renderMarkdownBlock(blockText) {
    const lines = blockText.split(/\r?\n/);
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
        out.push("<hr />");
        i += 1;
        continue;
      }

      const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
      if (heading) {
        const level = heading[1].length;
        out.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (trimmed.startsWith(">")) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        out.push(`<blockquote>${renderInlineMarkdown(quoteLines.join(" "))}</blockquote>`);
        continue;
      }

      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
          i += 1;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i += 1;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,3}\s+|[-*+]\s+|\d+\.\s+|>\s?|---+$|\*\*\*+$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i += 1;
      }
      out.push(`<p>${renderInlineMarkdown(paraLines.join(" "))}</p>`);
    }

    return out.join("");
  }

  function renderMarkdownToElement(markdownText) {
    const container = document.createElement("div");
    container.className = "markdown-body";

    const fenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(markdownText)) !== null) {
      const before = markdownText.slice(lastIndex, match.index);
      if (before.trim()) {
        const fragWrap = document.createElement("div");
        fragWrap.innerHTML = renderMarkdownBlock(before);
        while (fragWrap.firstChild) {
          container.appendChild(fragWrap.firstChild);
        }
      }

      const lang = (match[1] || "code").trim();
      const codeText = match[2].replace(/\n$/, "");

      const codeWrap = document.createElement("div");
      codeWrap.className = "code-block-wrap";

      const header = document.createElement("div");
      header.className = "code-block-header";

      const langLabel = document.createElement("span");
      langLabel.textContent = lang;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn btn-ghost btn-sm";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => copyTextWithFeedback(codeText, copyBtn));

      header.appendChild(langLabel);
      header.appendChild(copyBtn);

      const pre = document.createElement("pre");
      const codeEl = document.createElement("code");
      codeEl.textContent = codeText;
      pre.appendChild(codeEl);

      codeWrap.appendChild(header);
      codeWrap.appendChild(pre);
      container.appendChild(codeWrap);

      lastIndex = fenceRegex.lastIndex;
    }

    const tail = markdownText.slice(lastIndex);
    if (tail.trim()) {
      const fragWrap = document.createElement("div");
      fragWrap.innerHTML = renderMarkdownBlock(tail);
      while (fragWrap.firstChild) {
        container.appendChild(fragWrap.firstChild);
      }
    }

    return container;
  }

  async function copyTextWithFeedback(text, buttonEl) {
    try {
      await navigator.clipboard.writeText(text);
      const prev = buttonEl.textContent;
      buttonEl.textContent = "Copied!";
      setTimeout(() => {
        buttonEl.textContent = prev;
      }, 1400);
    } catch {
      buttonEl.textContent = "Copy failed";
    }
  }

  // ---------------------------------------------------------------------------
  // Analyze Request -> POST /api/analyze
  // ---------------------------------------------------------------------------
  function clearPlaceholder() {
    const placeholder = responseRegion.querySelector(".response-placeholder");
    if (placeholder) {
      placeholder.remove();
    }
  }

  function renderErrorCard(title, message) {
    clearPlaceholder();
    const card = document.createElement("article");
    card.className = "response-card";

    const header = document.createElement("div");
    header.className = "response-card-header";
    const titleSpan = document.createElement("span");
    titleSpan.className = "response-prompt-preview";
    titleSpan.textContent = title;
    header.appendChild(titleSpan);

    const body = document.createElement("div");
    body.className = "response-error";
    body.textContent = message;

    card.appendChild(header);
    card.appendChild(body);
    responseRegion.prepend(card);
  }

  function renderAnswerCard(promptText, answerText, modelName) {
    clearPlaceholder();
    const card = document.createElement("article");
    card.className = "response-card";

    const header = document.createElement("div");
    header.className = "response-card-header";

    const promptSpan = document.createElement("span");
    promptSpan.className = "response-prompt-preview";
    promptSpan.textContent = promptText;

    const actions = document.createElement("div");
    actions.className = "response-card-actions";

    const badge = document.createElement("span");
    badge.className = "model-badge";
    badge.textContent = modelName || "gemini-3.5-flash-lite";

    const copyAllBtn = document.createElement("button");
    copyAllBtn.type = "button";
    copyAllBtn.className = "btn btn-ghost btn-sm";
    copyAllBtn.textContent = "Copy";
    copyAllBtn.addEventListener("click", () => copyTextWithFeedback(answerText, copyAllBtn));

    actions.appendChild(badge);
    actions.appendChild(copyAllBtn);
    header.appendChild(promptSpan);
    header.appendChild(actions);

    const body = document.createElement("div");
    body.className = "response-body";
    body.appendChild(renderMarkdownToElement(answerText));

    card.appendChild(header);
    card.appendChild(body);
    responseRegion.prepend(card);
  }

  async function submitAnalysis() {
    if (state.isAnalyzing) return;

    if (!state.imageDataUrl) {
      renderErrorCard(
        "No Screenshot Selected",
        "Capture your screen, upload an image, or paste a screenshot before analyzing."
      );
      return;
    }

    const prompt =
      promptInput.value.trim() || "Analyze this screenshot and assist with what is visible.";

    state.isAnalyzing = true;
    analyzeBtn.disabled = true;
    analyzeBtn.textContent = "Analyzing...";
    serverStatusBadge.textContent = "Calling Gemini...";

    const headers = { "Content-Type": "application/json" };
    const savedKey = getSavedApiKey();
    if (savedKey) {
      headers["X-API-Key"] = savedKey;
    }

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers,
        body: JSON.stringify({
          image: state.imageDataUrl,
          prompt,
          mime_type: state.mimeType,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = data.detail || `Request failed with status ${res.status}`;
        serverStatusBadge.textContent = "Error";
        renderErrorCard(prompt, detail);
        return;
      }

      serverStatusBadge.textContent = "Done";
      renderAnswerCard(prompt, data.answer || "", data.model);
    } catch (err) {
      serverStatusBadge.textContent = "Network error";
      renderErrorCard(prompt, err ? err.message : "Failed to reach /api/analyze.");
    } finally {
      state.isAnalyzing = false;
      analyzeBtn.disabled = false;
      analyzeBtn.textContent = "Analyze Screen";
    }
  }

  promptForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitAnalysis();
  });

  promptInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitAnalysis();
    }
  });
})();
