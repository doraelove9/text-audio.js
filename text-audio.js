/**
 * TextAudio.js - HTML Text-to-Speech Library
 * Author: doraelov9
 */
(function (global) {
  "use strict";

  const hasSpeechSynthesis =
    typeof global !== "undefined" &&
    "speechSynthesis" in global &&
    typeof global.SpeechSynthesisUtterance !== "undefined";

  const synth = hasSpeechSynthesis ? global.speechSynthesis : null;
  const hasDocument = typeof document !== "undefined";

  let cachedVoices = [];

  function refreshVoices() {
    if (!hasSpeechSynthesis || !synth) {
      cachedVoices = [];
      return [];
    }
    try {
      const list = synth.getVoices();
      if (Array.isArray(list) && list.length > 0) {
        cachedVoices = list;
      }
    } catch (_err) {
      // 音声一覧取得失敗時はキャッシュを維持する
    }
    return cachedVoices;
  }

  if (hasSpeechSynthesis && synth) {
    refreshVoices();
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", function () {
        refreshVoices();
        syncTopbarVoices();
      });
    } else if ("onvoiceschanged" in synth) {
      synth.onvoiceschanged = function () {
        refreshVoices();
        syncTopbarVoices();
      };
    }
  }

  function resolveVoice(voiceInput) {
    if (!voiceInput) {
      return null;
    }

    const voices = refreshVoices();

    if (
      typeof global.SpeechSynthesisVoice !== "undefined" &&
      voiceInput instanceof global.SpeechSynthesisVoice
    ) {
      return voiceInput;
    }

    if (typeof voiceInput === "object" && typeof voiceInput.voiceURI === "string") {
      const byUri = voices.find((v) => v.voiceURI === voiceInput.voiceURI);
      if (byUri) {
        return byUri;
      }
    }

    if (typeof voiceInput === "string") {
      const query = voiceInput.trim().toLowerCase();
      if (!query) {
        return null;
      }
      const exactName = voices.find((v) => (v.name || "").toLowerCase() === query);
      if (exactName) {
        return exactName;
      }
      const partialName = voices.find((v) => (v.name || "").toLowerCase().includes(query));
      if (partialName) {
        return partialName;
      }
      const exactLang = voices.find((v) => (v.lang || "").toLowerCase() === query);
      if (exactLang) {
        return exactLang;
      }
      const prefixLang = voices.find((v) => (v.lang || "").toLowerCase().startsWith(query));
      if (prefixLang) {
        return prefixLang;
      }
    }

    return null;
  }

  const defaultStyleTarget = {
    style: {
      backgroundColor: "#fef08a",
      color: "#0f172a",
      borderRadius: "4px",
      padding: "0 2px",
      fontWeight: "700",
    },
  };

  const state = {
    volume: 1.0,
    rate: 1.0,
    pitch: 1.0,
    lang: "ja-JP",
    selectedVoice: null,
    selectedVoiceInput: null,
    lastTargetElement: null,
    queue: [],
    currentIndex: 0,
    currentText: "",
    isPlaying: false,
    isPaused: false,
    sessionId: 0,
    lightEnabled: true,
    activeHighlightEl: null,
    customStyleSheetEl: null,
    injectedStyleEl: null,
    topbarEnabled: false,
    topbarEl: null,
    topbarStyleEl: null,
    topbarRefs: null,
    topbarTimer: null,
  };

  const lightHtmlProxy = {
    get style() {
      if (state.activeHighlightEl && state.activeHighlightEl.style) {
        return state.activeHighlightEl.style;
      }
      return defaultStyleTarget.style;
    },
  };

  const lightController = {
    get enabled() {
      return state.lightEnabled;
    },
    set enabled(val) {
      state.lightEnabled = Boolean(val);
      if (!state.lightEnabled) {
        clearHighlight();
      } else {
        applyPseudoLightStylesFromDocument();
      }
      syncTopbarUI();
    },
    get html() {
      return lightHtmlProxy;
    },
    valueOf: function () {
      return state.lightEnabled;
    },
    toString: function () {
      return String(state.lightEnabled);
    },
  };

  function clampVolume(value) {
    const num = Number(value);
    if (Number.isNaN(num)) {
      return 1.0;
    }
    if (num < 0) {
      return 0;
    }
    if (num > 1) {
      return 1;
    }
    return num;
  }

  function isExcludedElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    const attr = el.getAttribute("textaudio");
    if (attr !== null && attr.trim().toLowerCase() === "false") {
      return true;
    }
    const tag = el.tagName;
    if (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "NOSCRIPT" ||
      tag === "SELECT" ||
      tag === "OPTION" ||
      tag === "SVG" ||
      tag === "CANVAS" ||
      tag === "VIDEO" ||
      tag === "AUDIO"
    ) {
      return true;
    }
    return false;
  }

  function collectReadableItems(rootElement) {
    const root =
      rootElement && rootElement.nodeType === Node.ELEMENT_NODE
        ? rootElement
        : hasDocument
        ? document.body || document.documentElement
        : null;

    if (!root) {
      return [];
    }

    const items = [];

    function walk(node) {
      if (!node) {
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        if (isExcludedElement(node)) {
          return;
        }
        if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") {
          const valAttr = node.getAttribute("val-audio");
          const readValue =
            valAttr === null || valAttr.trim() === ""
              ? true
              : valAttr.trim().toLowerCase() !== "false";

          if (readValue) {
            const currentVal = (node.value || "").replace(/\s+/g, " ").trim();
            if (currentVal.length > 0) {
              items.push({
                text: currentVal,
                textNode: null,
                parentElement: node,
              });
            }
          }

          if (node.tagName === "INPUT") {
            const plhoAttr = node.getAttribute("plho-audio");
            const readPlaceholder =
              plhoAttr !== null && plhoAttr.trim().toLowerCase() === "true";

            if (readPlaceholder) {
              const phText = (node.getAttribute("placeholder") || node.placeholder || "")
                .replace(/\s+/g, " ")
                .trim();
              if (phText.length > 0) {
                items.push({
                  text: phText,
                  textNode: null,
                  parentElement: node,
                });
              }
            }
          }

          return;
        }

        for (let i = 0; i < node.childNodes.length; i += 1) {
          walk(node.childNodes[i]);
        }
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        const raw = node.nodeValue || "";
        const cleaned = raw.replace(/\s+/g, " ").trim();
        if (cleaned.length > 0) {
          items.push({
            text: cleaned,
            textNode: node,
            parentElement: node.parentElement || null,
          });
        }
      }
    }

    walk(root);
    return items;
  }

  function attachTaudioMethod(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) {
      return;
    }
    if (typeof el.taudio === "function") {
      return;
    }
    Object.defineProperty(el, "taudio", {
      value: function () {
        return startFromBeginning(el);
      },
      configurable: true,
      enumerable: false,
      writable: true,
    });
  }

  function attachTaudioToTree(rootElement) {
    if (!hasDocument) {
      return;
    }
    const root =
      rootElement && rootElement.nodeType === Node.ELEMENT_NODE
        ? rootElement
        : document.body || document.documentElement;
    if (!root) {
      return;
    }

    attachTaudioMethod(root);
    const allElements = root.querySelectorAll("*");
    for (let i = 0; i < allElements.length; i += 1) {
      attachTaudioMethod(allElements[i]);
    }
  }

  function ensureBaseHighlightStyle() {
    if (!hasDocument || !document.head) {
      return;
    }
    if (!state.injectedStyleEl) {
      const styleEl = document.createElement("style");
      styleEl.setAttribute("data-textaudio-base-style", "true");
      styleEl.textContent = [
        '[data-textaudio-light="true"], .textaudio-light {',
        "  background-color: #fef08a;",
        "  color: #0f172a;",
        "  border-radius: 4px;",
        "  padding: 0 2px;",
        "  font-weight: 700;",
        "}",
      ].join("\n");
      document.head.appendChild(styleEl);
      state.injectedStyleEl = styleEl;
    }
  }

  function applyCustomStylesToElement(el) {
    if (!el || !el.style) {
      return;
    }
    const customProps = defaultStyleTarget.style;
    Object.keys(customProps).forEach(function (prop) {
      const val = customProps[prop];
      if (val !== undefined && val !== null && String(val) !== "") {
        try {
          el.style[prop] = val;
        } catch (_err) {
          // 未対応プロパティは無視
        }
      }
    });
  }

  function clearHighlight() {
    if (!hasDocument) {
      state.activeHighlightEl = null;
      return;
    }

    if (state.activeHighlightEl && state.activeHighlightEl.tagName === "MARK") {
      const markEl = state.activeHighlightEl;
      const parent = markEl.parentNode;
      if (parent) {
        const textContent = markEl.textContent || "";
        const restoredText = document.createTextNode(textContent);
        parent.replaceChild(restoredText, markEl);
        try {
          parent.normalize();
        } catch (_err) {
          // normalize失敗時は無視
        }
      }
    } else if (state.activeHighlightEl) {
      try {
        state.activeHighlightEl.removeAttribute("data-textaudio-light");
        state.activeHighlightEl.classList.remove("textaudio-light");
      } catch (_err) {
        // 無視
      }
    }

    state.activeHighlightEl = null;
  }

  function highlightElementFallback(parentElement) {
    if (!state.lightEnabled || !hasDocument || !parentElement) {
      return;
    }
    clearHighlight();
    ensureBaseHighlightStyle();
    parentElement.setAttribute("data-textaudio-light", "true");
    parentElement.classList.add("textaudio-light");
    applyCustomStylesToElement(parentElement);
    state.activeHighlightEl = parentElement;
  }

  function highlightTextRange(item, startOffset, length) {
    if (!state.lightEnabled || !hasDocument) {
      return;
    }

    if (!item || !item.textNode || !item.textNode.parentNode) {
      if (item && item.parentElement) {
        highlightElementFallback(item.parentElement);
      }
      return;
    }

    const rawText = item.textNode.nodeValue || "";
    const safeStart = Math.max(0, Math.min(Number(startOffset) || 0, rawText.length));
    const safeLen =
      typeof length === "number" && length > 0
        ? Math.min(length, rawText.length - safeStart)
        : Math.min(1, rawText.length - safeStart);

    if (safeLen <= 0 || rawText.length === 0) {
      if (item.parentElement) {
        highlightElementFallback(item.parentElement);
      }
      return;
    }

    if (
      state.activeHighlightEl &&
      state.activeHighlightEl.tagName === "MARK" &&
      state.activeHighlightEl.textContent === rawText.slice(safeStart, safeStart + safeLen)
    ) {
      applyCustomStylesToElement(state.activeHighlightEl);
      return;
    }

    clearHighlight();
    ensureBaseHighlightStyle();

    try {
      const beforeStr = rawText.slice(0, safeStart);
      const targetStr = rawText.slice(safeStart, safeStart + safeLen);
      const afterStr = rawText.slice(safeStart + safeLen);

      const parent = item.textNode.parentNode;
      const frag = document.createDocumentFragment();

      if (beforeStr.length > 0) {
        frag.appendChild(document.createTextNode(beforeStr));
      }

      const markEl = document.createElement("mark");
      markEl.setAttribute("data-textaudio-light", "true");
      markEl.className = "textaudio-light";
      markEl.textContent = targetStr;
      applyCustomStylesToElement(markEl);
      frag.appendChild(markEl);

      if (afterStr.length > 0) {
        frag.appendChild(document.createTextNode(afterStr));
      }

      parent.replaceChild(frag, item.textNode);

      const updatedNodes = [];
      for (let i = 0; i < parent.childNodes.length; i += 1) {
        const cn = parent.childNodes[i];
        if (cn.nodeType === Node.TEXT_NODE) {
          updatedNodes.push(cn);
        }
      }
      if (updatedNodes.length > 0) {
        item.textNode = updatedNodes[0];
      }

      state.activeHighlightEl = markEl;
    } catch (_err) {
      if (item.parentElement) {
        highlightElementFallback(item.parentElement);
      }
    }
  }

  function compilePseudoLightCss(cssText) {
    if (typeof cssText !== "string" || !cssText.trim()) {
      return "";
    }
    return cssText.replace(
      /([a-zA-Z0-9_\-#.\[\]="':*+\s>~]+)\s*:\s*light\b/g,
      function (_match, selectorPart) {
        const trimmed = selectorPart.trim();
        return trimmed + '[data-textaudio-light="true"]';
      }
    );
  }

  function applyPseudoLightStylesFromDocument() {
    if (!hasDocument) {
      return;
    }
    const styleTags = Array.prototype.slice.call(document.querySelectorAll("style"));
    const compiledChunks = [];

    styleTags.forEach(function (tag) {
      if (
        tag === state.customStyleSheetEl ||
        tag === state.injectedStyleEl ||
        tag === state.topbarStyleEl
      ) {
        return;
      }
      const rawCss = tag.textContent || "";
      if (rawCss.indexOf(":light") !== -1) {
        compiledChunks.push(compilePseudoLightCss(rawCss));
      }
    });

    if (compiledChunks.length === 0) {
      return;
    }

    if (!state.customStyleSheetEl && document.head) {
      const outTag = document.createElement("style");
      outTag.setAttribute("data-textaudio-compiled-light", "true");
      document.head.appendChild(outTag);
      state.customStyleSheetEl = outTag;
    }

    if (state.customStyleSheetEl) {
      state.customStyleSheetEl.textContent = compiledChunks.join("\n");
    }
  }

  // Tailwind CSS ユーティリティ相当のスタイル + Lucide アイコン構築（外部CDN不要で即時動作）
  function ensureTopbarStyles() {
    if (!hasDocument || !document.head || state.topbarStyleEl) {
      return;
    }
    const styleEl = document.createElement("style");
    styleEl.setAttribute("data-textaudio-topbar-style", "true");
    styleEl.textContent = [
      ".ta-topbar-root {",
      "  position: sticky;",
      "  top: 0;",
      "  left: 0;",
      "  right: 0;",
      "  width: 100%;",
      "  z-index: 2147483000;",
      "  background: rgba(15, 23, 42, 0.94);",
      "  backdrop-filter: blur(10px);",
      "  -webkit-backdrop-filter: blur(10px);",
      "  color: #f8fafc;",
      "  border-bottom: 1px solid rgba(148, 163, 184, 0.25);",
      "  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.35);",
      "  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans JP', sans-serif;",
      "  box-sizing: border-box;",
      "}",
      ".ta-topbar-root *, .ta-topbar-root *::before, .ta-topbar-root *::after {",
      "  box-sizing: border-box;",
      "}",
      ".ta-topbar-inner {",
      "  max-width: 1200px;",
      "  margin: 0 auto;",
      "  padding: 0.5rem 1rem;",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  justify-content: space-between;",
      "  gap: 0.625rem;",
      "}",
      ".ta-topbar-group {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 0.5rem;",
      "}",
      ".ta-topbar-brand {",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 0.375rem;",
      "  font-weight: 700;",
      "  font-size: 0.875rem;",
      "  letter-spacing: 0.025em;",
      "  color: #38bdf8;",
      "  margin-right: 0.25rem;",
      "}",
      ".ta-topbar-btn {",
      "  display: inline-flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  gap: 0.35rem;",
      "  padding: 0.375rem 0.65rem;",
      "  border-radius: 0.5rem;",
      "  border: 1px solid rgba(148, 163, 184, 0.25);",
      "  background: #1e293b;",
      "  color: #f8fafc;",
      "  font-size: 0.75rem;",
      "  font-weight: 600;",
      "  line-height: 1;",
      "  cursor: pointer;",
      "  transition: background-color 0.15s ease, transform 0.1s ease, border-color 0.15s ease;",
      "}",
      ".ta-topbar-btn:hover {",
      "  background: #334155;",
      "  border-color: rgba(148, 163, 184, 0.45);",
      "}",
      ".ta-topbar-btn:active {",
      "  transform: scale(0.97);",
      "}",
      ".ta-topbar-btn-primary {",
      "  background: #2563eb;",
      "  border-color: #3b82f6;",
      "  color: #ffffff;",
      "}",
      ".ta-topbar-btn-primary:hover {",
      "  background: #1d4ed8;",
      "}",
      ".ta-topbar-btn-light-on {",
      "  background: rgba(234, 179, 8, 0.2);",
      "  border-color: #eab308;",
      "  color: #fde047;",
      "}",
      ".ta-topbar-control {",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 0.4rem;",
      "  background: rgba(30, 41, 59, 0.8);",
      "  border: 1px solid rgba(148, 163, 184, 0.2);",
      "  border-radius: 0.5rem;",
      "  padding: 0.25rem 0.6rem;",
      "  font-size: 0.75rem;",
      "  color: #cbd5e1;",
      "}",
      ".ta-topbar-slider {",
      "  width: 5.5rem;",
      "  height: 0.35rem;",
      "  accent-color: #38bdf8;",
      "  cursor: pointer;",
      "}",
      ".ta-topbar-select {",
      "  max-width: 10.5rem;",
      "  background: #0f172a;",
      "  color: #f8fafc;",
      "  border: 1px solid rgba(148, 163, 184, 0.3);",
      "  border-radius: 0.375rem;",
      "  padding: 0.2rem 0.4rem;",
      "  font-size: 0.75rem;",
      "  outline: none;",
      "}",
      ".ta-topbar-status {",
      "  font-size: 0.75rem;",
      "  color: #94a3b8;",
      "  max-width: 15rem;",
      "  white-space: nowrap;",
      "  overflow: hidden;",
      "  text-overflow: ellipsis;",
      "}",
      ".ta-lucide {",
      "  width: 15px;",
      "  height: 15px;",
      "  stroke: currentColor;",
      "  stroke-width: 2;",
      "  stroke-linecap: round;",
      "  stroke-linejoin: round;",
      "  fill: none;",
      "  flex-shrink: 0;",
      "}",
    ].join("\n");
    document.head.appendChild(styleEl);
    state.topbarStyleEl = styleEl;
  }

  function createLucideSvg(pathsHtml) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "ta-lucide");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = pathsHtml;
    return svg;
  }

  const LUCIDE_ICONS = {
    audioLines:
      '<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    rotateCcw:
      '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    stepForward: '<line x1="6" x2="6" y1="4" y2="20"/><polygon points="10 4 20 12 10 20 10 4"/>',
    volume2:
      '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
    highlighter:
      '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  };

  function syncTopbarVoices() {
    if (!state.topbarRefs || !state.topbarRefs.voiceSelect) {
      return;
    }
    const select = state.topbarRefs.voiceSelect;
    const list = refreshVoices();
    const prevVal = select.value;

    select.innerHTML = "";
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = "デフォルト音声";
    select.appendChild(defaultOpt);

    list.forEach(function (v, idx) {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = (v.name || "Voice") + " (" + (v.lang || "") + ")";
      select.appendChild(opt);
    });

    if (prevVal) {
      select.value = prevVal;
    }
  }

  function syncTopbarUI() {
    if (!state.topbarRefs) {
      return;
    }
    const refs = state.topbarRefs;
    if (refs.volumeSlider) {
      refs.volumeSlider.value = String(state.volume);
    }
    if (refs.volumeValue) {
      refs.volumeValue.textContent = Math.round(state.volume * 100) + "%";
    }
    if (refs.lightBtn) {
      if (state.lightEnabled) {
        refs.lightBtn.classList.add("ta-topbar-btn-light-on");
      } else {
        refs.lightBtn.classList.remove("ta-topbar-btn-light-on");
      }
    }
    if (refs.statusText) {
      const active = isTextAudio();
      const current = active ? isTextAudio.text() : "";
      refs.statusText.textContent = current
        ? "読上中: " + current
        : state.isPaused
        ? "一時停止中"
        : "待機中";
    }
  }

  function buildTopbarElement() {
    if (!hasDocument) {
      return null;
    }
    ensureTopbarStyles();

    if (state.topbarEl) {
      return state.topbarEl;
    }

    const bar = document.createElement("div");
    bar.className = "ta-topbar-root bg-slate-900/95 text-slate-50 sticky top-0 z-50 border-b border-slate-700/60 shadow-lg";
    bar.setAttribute("textaudio", "false");
    bar.setAttribute("data-textaudio-topbar", "true");

    const inner = document.createElement("div");
    inner.className = "ta-topbar-inner max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2";

    const leftGroup = document.createElement("div");
    leftGroup.className = "ta-topbar-group flex flex-wrap items-center gap-2";

    const brand = document.createElement("span");
    brand.className = "ta-topbar-brand inline-flex items-center gap-1.5 font-bold text-sm text-sky-400";
    brand.appendChild(createLucideSvg(LUCIDE_ICONS.audioLines));
    const brandLabel = document.createElement("span");
    brandLabel.textContent = "TextAudio";
    brand.appendChild(brandLabel);
    leftGroup.appendChild(brand);

    // 読み上げ開始ボタン
    const btnStart = document.createElement("button");
    btnStart.type = "button";
    btnStart.className = "ta-topbar-btn ta-topbar-btn-primary bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1";
    btnStart.appendChild(createLucideSvg(LUCIDE_ICONS.play));
    btnStart.appendChild(document.createTextNode("読み上げ"));
    btnStart.addEventListener("click", function () {
      TextAudio.start();
      syncTopbarUI();
    });
    leftGroup.appendChild(btnStart);

    // 最初からボタン
    const btnEarly = document.createElement("button");
    btnEarly.type = "button";
    btnEarly.className = "ta-topbar-btn bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1";
    btnEarly.appendChild(createLucideSvg(LUCIDE_ICONS.rotateCcw));
    btnEarly.appendChild(document.createTextNode("最初から"));
    btnEarly.addEventListener("click", function () {
      TextAudio.early();
      syncTopbarUI();
    });
    leftGroup.appendChild(btnEarly);

    // 一時停止ボタン
    const btnStop = document.createElement("button");
    btnStop.type = "button";
    btnStop.className = "ta-topbar-btn bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1";
    btnStop.appendChild(createLucideSvg(LUCIDE_ICONS.pause));
    btnStop.appendChild(document.createTextNode("停止"));
    btnStop.addEventListener("click", function () {
      TextAudio.stop();
      syncTopbarUI();
    });
    leftGroup.appendChild(btnStop);

    // 再開ボタン
    const btnResume = document.createElement("button");
    btnResume.type = "button";
    btnResume.className = "ta-topbar-btn bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1";
    btnResume.appendChild(createLucideSvg(LUCIDE_ICONS.stepForward));
    btnResume.appendChild(document.createTextNode("再開"));
    btnResume.addEventListener("click", function () {
      TextAudio.resume();
      syncTopbarUI();
    });
    leftGroup.appendChild(btnResume);

    const rightGroup = document.createElement("div");
    rightGroup.className = "ta-topbar-group flex flex-wrap items-center gap-2";

    // 音量スライダー
    const volWrap = document.createElement("label");
    volWrap.className = "ta-topbar-control bg-slate-800/80 border border-slate-700 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 text-xs text-slate-300";
    volWrap.appendChild(createLucideSvg(LUCIDE_ICONS.volume2));

    const volSlider = document.createElement("input");
    volSlider.type = "range";
    volSlider.min = "0";
    volSlider.max = "1";
    volSlider.step = "0.05";
    volSlider.value = String(state.volume);
    volSlider.className = "ta-topbar-slider accent-sky-400 cursor-pointer";
    volSlider.setAttribute("aria-label", "音量調整");

    const volVal = document.createElement("span");
    volVal.textContent = Math.round(state.volume * 100) + "%";

    volSlider.addEventListener("input", function () {
      TextAudio.volume = parseFloat(volSlider.value);
      volVal.textContent = Math.round(state.volume * 100) + "%";
    });

    volWrap.appendChild(volSlider);
    volWrap.appendChild(volVal);
    rightGroup.appendChild(volWrap);

    // 声セレクト
    const voiceSelect = document.createElement("select");
    voiceSelect.className = "ta-topbar-select bg-slate-950 text-slate-100 border border-slate-700 rounded-md px-2 py-1 text-xs";
    voiceSelect.setAttribute("aria-label", "音声選択");
    voiceSelect.addEventListener("change", function () {
      const list = refreshVoices();
      if (voiceSelect.value === "") {
        TextAudio.voice = null;
        return;
      }
      const idx = parseInt(voiceSelect.value, 10);
      if (!Number.isNaN(idx) && list[idx]) {
        TextAudio.voice = list[idx];
      }
    });
    rightGroup.appendChild(voiceSelect);

    // ハイライト切替ボタン
    const btnLight = document.createElement("button");
    btnLight.type = "button";
    btnLight.className = "ta-topbar-btn ta-topbar-btn-light-on rounded-lg px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1";
    btnLight.appendChild(createLucideSvg(LUCIDE_ICONS.highlighter));
    btnLight.appendChild(document.createTextNode("ハイライト"));
    btnLight.addEventListener("click", function () {
      TextAudio.light = !state.lightEnabled;
      syncTopbarUI();
    });
    rightGroup.appendChild(btnLight);

    // ステータス表示
    const statusText = document.createElement("span");
    statusText.className = "ta-topbar-status text-xs text-slate-400 truncate max-w-[220px]";
    statusText.textContent = "待機中";
    rightGroup.appendChild(statusText);

    inner.appendChild(leftGroup);
    inner.appendChild(rightGroup);
    bar.appendChild(inner);

    state.topbarEl = bar;
    state.topbarRefs = {
      volumeSlider: volSlider,
      volumeValue: volVal,
      voiceSelect: voiceSelect,
      lightBtn: btnLight,
      statusText: statusText,
    };

    syncTopbarVoices();
    syncTopbarUI();
    return bar;
  }

  function mountTopbar() {
    if (!hasDocument) {
      return;
    }
    const attach = function () {
      const bar = buildTopbarElement();
      if (!bar || !document.body) {
        return;
      }
      if (!bar.parentNode) {
        document.body.insertBefore(bar, document.body.firstChild);
      }
      bar.style.display = "block";
      syncTopbarVoices();
      syncTopbarUI();
      if (!state.topbarTimer) {
        state.topbarTimer = global.setInterval(syncTopbarUI, 250);
      }
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", attach, { once: true });
    } else {
      attach();
    }
  }

  function unmountTopbar() {
    if (state.topbarEl) {
      state.topbarEl.style.display = "none";
    }
    if (state.topbarTimer) {
      global.clearInterval(state.topbarTimer);
      state.topbarTimer = null;
    }
  }

  if (hasDocument) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        ensureBaseHighlightStyle();
        applyPseudoLightStylesFromDocument();
        attachTaudioToTree(document.body || document.documentElement);
        if (state.topbarEnabled) {
          mountTopbar();
        }
      });
    } else {
      ensureBaseHighlightStyle();
      applyPseudoLightStylesFromDocument();
      attachTaudioToTree(document.body || document.documentElement);
      if (state.topbarEnabled) {
        mountTopbar();
      }
    }
  }

  function resetPlaybackState() {
    state.queue = [];
    state.currentIndex = 0;
    state.currentText = "";
    state.isPlaying = false;
    state.isPaused = false;
    clearHighlight();
    syncTopbarUI();
  }

  function speakNext(activeSessionId) {
    if (activeSessionId !== state.sessionId) {
      return;
    }

    if (!hasSpeechSynthesis || !synth) {
      resetPlaybackState();
      return;
    }

    if (state.currentIndex >= state.queue.length) {
      resetPlaybackState();
      return;
    }

    const item = state.queue[state.currentIndex];
    const text = item.text;
    const utterance = new global.SpeechSynthesisUtterance(text);
    utterance.volume = clampVolume(state.volume);
    utterance.rate = state.rate;
    utterance.pitch = state.pitch;
    utterance.lang = state.lang;

    const resolved = state.selectedVoice || resolveVoice(state.selectedVoiceInput);
    if (resolved) {
      state.selectedVoice = resolved;
      utterance.voice = resolved;
      if (resolved.lang) {
        utterance.lang = resolved.lang;
      }
    }

    utterance.onstart = function () {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentText = text;
      state.isPlaying = true;
      state.isPaused = false;
      syncTopbarUI();

      if (state.lightEnabled) {
        applyPseudoLightStylesFromDocument();
        highlightTextRange(item, 0, 1);
      } else {
        clearHighlight();
      }
    };

    utterance.onboundary = function (event) {
      if (activeSessionId !== state.sessionId || !state.lightEnabled) {
        return;
      }
      const charIndex = typeof event.charIndex === "number" ? event.charIndex : 0;
      const charLength =
        typeof event.charLength === "number" && event.charLength > 0
          ? event.charLength
          : 1;
      highlightTextRange(item, charIndex, charLength);
    };

    utterance.onend = function () {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentText = "";
      clearHighlight();
      state.currentIndex += 1;
      speakNext(activeSessionId);
    };

    utterance.onerror = function (event) {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentText = "";
      clearHighlight();
      if (event && (event.error === "canceled" || event.error === "interrupted")) {
        return;
      }
      state.currentIndex += 1;
      speakNext(activeSessionId);
    };

    state.currentText = text;
    state.isPlaying = true;
    state.isPaused = false;
    syncTopbarUI();

    try {
      synth.speak(utterance);
    } catch (_err) {
      resetPlaybackState();
    }
  }

  function startFromBeginning(targetElement) {
    state.sessionId += 1;
    const currentSession = state.sessionId;

    if (targetElement && targetElement.nodeType === Node.ELEMENT_NODE) {
      state.lastTargetElement = targetElement;
    }

    if (!hasSpeechSynthesis || !synth) {
      console.warn("[TextAudio] このブラウザは speechSynthesis に非対応だじゃ。");
      resetPlaybackState();
      return false;
    }

    try {
      synth.cancel();
    } catch (_err) {
      // cancel失敗時も続行する
    }

    clearHighlight();
    applyPseudoLightStylesFromDocument();

    const rootToRead =
      targetElement && targetElement.nodeType === Node.ELEMENT_NODE
        ? targetElement
        : state.lastTargetElement;

    attachTaudioToTree(rootToRead);
    const items = collectReadableItems(rootToRead);
    if (items.length === 0) {
      resetPlaybackState();
      return false;
    }

    state.queue = items;
    state.currentIndex = 0;
    state.currentText = items[0].text;
    state.isPlaying = true;
    state.isPaused = false;

    speakNext(currentSession);
    return true;
  }

  const TextAudio = {
    get volume() {
      return state.volume;
    },

    set volume(val) {
      state.volume = clampVolume(val);
      syncTopbarUI();
    },

    get voice() {
      if (state.selectedVoice) {
        return state.selectedVoice;
      }
      if (state.selectedVoiceInput !== null) {
        const resolved = resolveVoice(state.selectedVoiceInput);
        if (resolved) {
          state.selectedVoice = resolved;
          return resolved;
        }
        return state.selectedVoiceInput;
      }
      return null;
    },

    set voice(val) {
      if (val === null || val === undefined || val === "") {
        state.selectedVoice = null;
        state.selectedVoiceInput = null;
        return;
      }
      state.selectedVoiceInput = val;
      const resolved = resolveVoice(val);
      state.selectedVoice = resolved;
      if (resolved && resolved.lang) {
        state.lang = resolved.lang;
      }
    },

    getVoices: function () {
      return refreshVoices();
    },

    get light() {
      return lightController;
    },

    set light(val) {
      state.lightEnabled = Boolean(val);
      if (!state.lightEnabled) {
        clearHighlight();
      } else {
        applyPseudoLightStylesFromDocument();
      }
      syncTopbarUI();
    },

    get topbar() {
      return state.topbarEnabled;
    },

    set topbar(val) {
      state.topbarEnabled = Boolean(val);
      if (state.topbarEnabled) {
        mountTopbar();
      } else {
        unmountTopbar();
      }
    },

    get rate() {
      return state.rate;
    },

    set rate(val) {
      const num = Number(val);
      if (!Number.isNaN(num) && num >= 0.1 && num <= 10) {
        state.rate = num;
      }
    },

    get pitch() {
      return state.pitch;
    },

    set pitch(val) {
      const num = Number(val);
      if (!Number.isNaN(num) && num >= 0 && num <= 2) {
        state.pitch = num;
      }
    },

    get lang() {
      return state.lang;
    },

    set lang(val) {
      if (typeof val === "string" && val.trim().length > 0) {
        state.lang = val.trim();
      }
    },

    start: function (targetElement) {
      return startFromBeginning(targetElement);
    },

    early: function (targetElement) {
      return startFromBeginning(targetElement);
    },

    stop: function () {
      if (!hasSpeechSynthesis || !synth) {
        state.isPaused = false;
        return false;
      }

      try {
        synth.pause();
        state.isPaused = true;
        syncTopbarUI();
        return true;
      } catch (_err) {
        return false;
      }
    },

    resume: function () {
      if (!hasSpeechSynthesis || !synth) {
        state.isPaused = false;
        return false;
      }

      try {
        synth.resume();
        if (state.queue.length > 0 || synth.speaking || synth.paused) {
          state.isPaused = false;
          state.isPlaying = true;
          if (!state.currentText && state.currentIndex < state.queue.length) {
            state.currentText = state.queue[state.currentIndex].text;
          }
        }
        syncTopbarUI();
        return true;
      } catch (_err) {
        return false;
      }
    },

    cancel: function () {
      state.sessionId += 1;
      resetPlaybackState();

      if (hasSpeechSynthesis && synth) {
        try {
          synth.cancel();
        } catch (_err) {
          // 無視
        }
      }
    },
  };

  function isTextAudio() {
    if (!hasSpeechSynthesis || !synth) {
      return false;
    }
    if (state.isPaused) {
      return false;
    }
    return Boolean(state.isPlaying || synth.speaking);
  }

  isTextAudio.text = function () {
    if (!isTextAudio()) {
      return "";
    }
    return state.currentText || "";
  };

  global.TextAudio = TextAudio;
  global.isTextAudio = isTextAudio;
})(typeof window !== "undefined" ? window : globalThis);
