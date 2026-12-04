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

  const state = {
    volume: 1.0,
    rate: 1.0,
    pitch: 1.0,
    lang: "ja-JP",
    queue: [],
    currentIndex: 0,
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

  function speakNext(activeSessionId) {
    if (activeSessionId !== state.sessionId) {
      return;
    }

    if (!hasSpeechSynthesis || !synth) {
      state.isPlaying = false;
      state.isPaused = false;
      state.queue = [];
      state.currentIndex = 0;
      return;
    }

    if (state.currentIndex >= state.queue.length) {
      state.isPlaying = false;
      state.isPaused = false;
      state.queue = [];
      state.currentIndex = 0;
      return;
    }

    const text = state.queue[state.currentIndex];
    const utterance = new global.SpeechSynthesisUtterance(text);
    utterance.volume = clampVolume(state.volume);
    utterance.rate = state.rate;
    utterance.pitch = state.pitch;
    utterance.lang = state.lang;

    utterance.onend = function () {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      state.currentIndex += 1;
      speakNext(activeSessionId);
    };

    utterance.onerror = function (event) {
      if (activeSessionId !== state.sessionId) {
        return;
      }
      // キャンセルや中断時は次の要素へ進まないようにする
      if (event && (event.error === "canceled" || event.error === "interrupted")) {
        return;
      }
      state.currentIndex += 1;
      speakNext(activeSessionId);
    };

    state.isPlaying = true;
    state.isPaused = false;

    try {
      synth.speak(utterance);
    } catch (_err) {
      state.isPlaying = false;
      state.isPaused = false;
    }
  }

  const TextAudio = {
    get volume() {
      return state.volume;
    },

    set volume(val) {
      state.volume = clampVolume(val);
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
      state.sessionId += 1;
      const currentSession = state.sessionId;

      if (!hasSpeechSynthesis || !synth) {
        console.warn("[TextAudio] このブラウザは speechSynthesis に非対応だじゃ。");
        state.isPlaying = false;
        state.isPaused = false;
        return false;
      }

      try {
        synth.cancel();
      } catch (_err) {
        // cancel失敗時も続行する
      }

      const texts = collectReadableTexts(targetElement);
      if (texts.length === 0) {
        state.isPlaying = false;
        state.isPaused = false;
        state.queue = [];
        state.currentIndex = 0;
        return false;
      }

      state.queue = texts;
      state.currentIndex = 0;
      state.isPlaying = true;
      state.isPaused = false;

      speakNext(currentSession);
      return true;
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
        }
        return true;
      } catch (_err) {
        return false;
      }
    },

    cancel: function () {
      state.sessionId += 1;
      state.queue = [];
      state.currentIndex = 0;
      state.isPlaying = false;
      state.isPaused = false;

      if (hasSpeechSynthesis && synth) {
        try {
          synth.cancel();
        } catch (_err) {
          // 無視
        }
      }
    },
  };

  function istextaudio() {
    if (!hasSpeechSynthesis || !synth) {
      return false;
    }
    if (state.isPaused) {
      return false;
    }
    return Boolean(state.isPlaying || synth.speaking);
  }

  global.TextAudio = TextAudio;
  global.istextaudio = istextaudio;
})(typeof window !== "undefined" ? window : globalThis);
