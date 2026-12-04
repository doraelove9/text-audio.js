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
      tag === "TEXTAREA" ||
      tag === "INPUT" ||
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

  function collectReadableTexts(rootElement) {
    const root =
      rootElement && rootElement.nodeType === Node.ELEMENT_NODE
        ? rootElement
        : document.body || document.documentElement;

    if (!root) {
      return [];
    }

    const texts = [];

    function walk(node) {
      if (!node) {
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        if (isExcludedElement(node)) {
          return;
        }
        for (let i = 0; i < node.childNodes.length; i += 1) {
          walk(node.childNodes[i]);
        }
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        const cleaned = (node.nodeValue || "").replace(/\s+/g, " ").trim();
        if (cleaned.length > 0) {
          texts.push(cleaned);
        }
      }
    }

    walk(root);
    return texts;
  }

  function resetPlaybackState() {
    state.queue = [];
    state.currentIndex = 0;
    state.currentText = "";
    state.isPlaying = false;
    state.isPaused = false;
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

    const text = state.queue[state.currentIndex];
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
    };

    utterance.onend = function () {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentText = "";
      state.currentIndex += 1;
      speakNext(activeSessionId);
    };

    utterance.onerror = function (event) {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentText = "";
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

    const rootToRead =
      targetElement && targetElement.nodeType === Node.ELEMENT_NODE
        ? targetElement
        : state.lastTargetElement;

    const texts = collectReadableTexts(rootToRead);
    if (texts.length === 0) {
      resetPlaybackState();
      return false;
    }

    state.queue = texts;
    state.currentIndex = 0;
    state.currentText = texts[0];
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
            state.currentText = state.queue[state.currentIndex];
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
