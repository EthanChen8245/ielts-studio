// ============================================================
// js/storage.js —— 静态版
// 只读数据(题库): fetch data/*.json
// 用户数据(学习记录): localStorage
// 共享 UI 工具函数: uid / toast / esc / empty / metric / jsq
// ============================================================

// ---- 数据集分类 ----
const STATIC_DATASETS = ['part1', 'categories', 'materials', 'mapping'];
const USER_DATASETS = ['predictions', 'study', 'exams', 'settings'];
const DATASETS = [...STATIC_DATASETS, ...USER_DATASETS];

// ---- 默认值(数据缺失时的兜底) ----
const DEFAULTS = {
    part1: { schema_version: 1, items: [] },
    materials: { schema_version: 1, items: [] },
    mapping: { schema_version: 1, materials: [], p2_cards: [], p3_questions: [], source_status: '静态版' },
    predictions: { schema_version: 1, items: [] },
    study: { schema_version: 1, sessions: [], reviews: [], learned: {} },
    exams: { schema_version: 1, items: [] },
    categories: { schema_version: 1, part1: [], part1_topics: {} },
    settings: { schema_version: 1, speech: {} }
};

// ---- 静态数据内存缓存(只 fetch 一次) ----
const _staticCache = {};

async function loadStatic(key) {
    if (_staticCache[key]) return _staticCache[key];

    // 优先从嵌入 JS 变量读（file:// 也能用）
    const embeddedMap = {
        part1: window.__DATA_PART1__,
        categories: window.__DATA_CATEGORIES__,
        materials: window.__DATA_MATERIALS__,
        mapping: window.__DATA_MAPPING__
    };
    if (embeddedMap[key]) {
        _staticCache[key] = embeddedMap[key];
        return embeddedMap[key];
    }

    // 回退：fetch data/key.json（http(s):// 下能用）
    try {
        const r = await fetch(`data/${key}.json`, { cache: 'force-cache' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        _staticCache[key] = d;
        return d;
    } catch (e) {
        console.warn(`[storage] ${key}.json 加载失败:`, e);
        return JSON.parse(JSON.stringify(DEFAULTS[key] || {}));
    }
}

// ---- 加载全部 ----
async function loadAll() {
    const result = {};
    // 1) 静态数据(只读)
    for (const k of STATIC_DATASETS) {
        result[k] = await loadStatic(k);
    }
    // 2) 用户数据(localStorage)
    for (const k of USER_DATASETS) {
        try {
            const raw = localStorage.getItem('ielts_' + k);
            result[k] = raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(DEFAULTS[k]));
        } catch (e) {
            console.warn(`[storage] localStorage 读取 ${k} 失败:`, e);
            result[k] = JSON.parse(JSON.stringify(DEFAULTS[k]));
        }
    }
    return result;
}

// ---- 保存(仅用户数据) ----
async function saveData(key, value) {
    if (!USER_DATASETS.includes(key)) {
        console.warn(`[storage] 只读数据集 "${key}" 不允许保存(静态版)`);
        return { ok: true, skipped: true };
    }
    try {
        localStorage.setItem('ielts_' + key, JSON.stringify(value));
        return { ok: true };
    } catch (e) {
        console.warn(`[storage] 保存 ${key} 失败:`, e);
        if (e.name === 'QuotaExceededError') {
            toast && toast('⚠️ 本地存储已满(5MB),请导出备份后清理数据');
        }
        throw e;
    }
}

// ---- 用户数据导出/导入(用于跨设备迁移) ----
function exportUserData() {
    const data = {};
    for (const k of USER_DATASETS) {
        try {
            const raw = localStorage.getItem('ielts_' + k);
            if (raw) data[k] = JSON.parse(raw);
        } catch (e) { /* ignore */ }
    }
    return data;
}

function importUserData(data) {
    if (!data || typeof data !== 'object') throw new Error('无效数据');
    for (const k of USER_DATASETS) {
        if (data[k]) {
            try {
                localStorage.setItem('ielts_' + k, JSON.stringify(data[k]));
            } catch (e) {
                console.warn(`[storage] 导入 ${k} 失败:`, e);
            }
        }
    }
}

// ---- 工具函数 ----
function uid(prefix = 'id') {
    return prefix + '_' + crypto.randomUUID().replaceAll('-', '').slice(0, 12);
}

function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2400);
}

function esc(s = '') {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// ---- 共享 UI 工具(带 esc 转义) ----
function empty(msg) {
    return `<div class="empty">${esc(msg || '暂无数据')}</div>`;
}

function metric(label, value, hint = '') {
    return `<div class="card metric">
    <div class="label">${esc(label || '')}</div>
    <div class="value">${esc(String(value ?? ''))}</div>
    ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
  </div>`;
}

function jsq(s) {
    return JSON.stringify(String(s ?? ''))
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/"/g, '&quot;');
}

// ---- API 兼容层(静态版) ----
// 旧 app.js 里可能还有 API.xxx 的调用 —— 这里做兼容兜底
const API = {
    async get(path) {
        // 静态版只支持 data/xxx.json 这种只读请求
        if (path.startsWith('/api/data/')) {
            const key = path.split('/').pop();
            return loadStatic(key);
        }
        throw new Error('静态版不支持 API.get: ' + path);
    },
    async post(path, data) {
        // 静态版没有 POST 后端 —— 全部返回成功但不实际保存
        console.warn('[storage] 静态版忽略 POST:', path);
        return { ok: true, skipped: true };
    }
};