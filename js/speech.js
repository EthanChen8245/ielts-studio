// ============================================================
// js/speech.js —— 静态版
// 仅使用浏览器内置 SpeechSynthesis（无后端 / 无 edge-tts / 无 IndexedDB）
// 兼容原 API: voices / refresh / speak / pause / resume / stop / configure / getVoices / cacheStats / clearCache
// ============================================================
const Speech = (function () {

    // ---- 语言标签（仅用于 UI 显示）----
    const LANG_LABELS = {
        'en-GB': '英式英语',
        'en-US': '美式英语',
        'en-AU': '澳大利亚英语',
        'zh-CN': '普通话',
        'zh-HK': '粤语（香港）'
    };

    // ---- 运行时配置 ----
    let config = {
        engine: 'browser',    // 静态版固定 browser
        voice: 'en-GB',       // 语言代码
        rate: 0.92,
        volume: 1
    };

    // ---- 核心朗读函数 ----
    function _speak(text, lang, rate, volume) {
        if (!('speechSynthesis' in window)) {
            window.toast && window.toast('当前浏览器不支持语音合成');
            return;
        }
        // 先停掉正在播的
        speechSynthesis.cancel();

        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang || 'en-GB';
        u.rate = Number(rate ?? 0.92);
        u.volume = Number(volume ?? 1);

        // 选音色：优先 Natural/Google/Microsoft，其次语言前缀匹配
        const voices = speechSynthesis.getVoices();
        if (voices.length) {
            const langLower = u.lang.toLowerCase();
            u.voice =
                voices.find(v => v.lang.toLowerCase().startsWith(langLower) && /natural|google|microsoft/i.test(v.name)) ||
                voices.find(v => v.lang.toLowerCase().startsWith(langLower)) ||
                null;
        }

        speechSynthesis.speak(u);
    }

    // ---- 对外 API ----
    const api = {
        // ===== 原 API 兼容 =====
        voices: [],

        refresh() {
            if ('speechSynthesis' in window) {
                api.voices = speechSynthesis.getVoices();
            }
            return api.voices;
        },

        speak(text, opts = {}) {
            if (!text) return;
            const merged = { ...config, ...opts };
            _speak(text, merged.voice, merged.rate, merged.volume);
        },

        pause() {
            if ('speechSynthesis' in window) speechSynthesis.pause();
        },

        resume() {
            if ('speechSynthesis' in window) speechSynthesis.resume();
        },

        stop() {
            if ('speechSynthesis' in window) speechSynthesis.cancel();
        },

        // ===== app.js 里会调用 =====
        configure(c) {
            config = { ...config, ...c };
        },

        getVoices() {
            if (!('speechSynthesis' in window)) return [];
            return speechSynthesis.getVoices().map(v => ({
                name: v.name,
                lang: v.lang,
                voice: v.name,
                engine: 'browser'
            }));
        },

        // 静态版没有缓存 —— 返回空数据
        async cacheStats() {
            return { count: 0, kb: 0 };
        },

        async clearCache() {
            // no-op
        },

        // 元数据
        LANG_LABELS
    };

    // ---- 初始化：监听浏览器语音列表变化 ----
    if ('speechSynthesis' in window) {
        speechSynthesis.onvoiceschanged = () => api.refresh();
        api.refresh();
    }

    return api;
})();