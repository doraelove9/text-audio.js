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
      synth.addEventListener("voiceschanged", refreshVoices);
    } else if ("onvoiceschanged" in synth) {
      synth.onvoiceschanged = refreshVoices;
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
      if (tag === state.customStyleSheetEl || tag === state.injectedStyleEl) {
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

  if (hasDocument) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        ensureBaseHighlightStyle();
        applyPseudoLightStylesFromDocument();
        attachTaudioToTree(document.body || document.documentElement);
      });
    } else {
      ensureBaseHighlightStyle();
      applyPseudoLightStylesFromDocument();
      attachTaudioToTree(document.body || document.documentElement);
    }
  }

  function resetPlaybackState() {
    state.queue = [];
    state.currentIndex = 0;
    state.currentText = "";
    state.isPlaying = false;
    state.isPaused = false;
    clearHighlight();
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
