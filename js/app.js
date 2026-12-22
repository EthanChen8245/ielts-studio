// ============================================================
// IELTS Speaking Studio —— 静态版完整整合
// 含：Part1 topic分组 + 预测跳转 + 浏览器语音(5口音)
//     收藏以一级（Topic / 素材）为准，二级自动统计
//     打卡统计 + 记忆学习位置 + 自动学习时长计时 + 已学题目跟踪
//     侧边栏折叠/展开 + 数据导出导入
// 依赖：storage.js(静态版) / speech.js(静态版) / render.js
// 数据：data/part1.json / categories.json / materials.json / mapping.json
// 用户数据：localStorage（ielts_*）
// ============================================================

let db = {}, view = 'dashboard';
const titles = {
  dashboard: '学习总览',
  part1: 'Part 1 题库',
  part2: 'Part 2 + Part 3 关联题库',
  predictions: '预测专项',
  exams: '真实考试记录',
  stats: '学习统计',
  settings: '语音与数据设置'
};


// ============================================================
// 本地日期工具（避免 UTC 跨天错误）
// ============================================================
function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}


// ============================================================
// 自动学习时长计时器 + 已学题目跟踪（共用刷盘）
// ============================================================
let _studyTimer = null;
let _studyStart = null;
let _flushing = false;
let _learnedPending = new Set();

function startStudyTimer() {
  if (_studyTimer) return;
  _studyStart = Date.now();
  _studyTimer = setInterval(flushStudyTimer, 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      flushStudyTimer();
    } else {
      _studyStart = Date.now();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (!_studyStart && _learnedPending.size === 0) return;
    try {
      // 1) 学时分
      const elapsed = _studyStart ? (Date.now() - _studyStart) : 0;
      const mins = Math.floor(elapsed / 60000);
      const today = localDateStr();
      const sessions = db.study.sessions || [];
      if (mins >= 1) {
        let todaySession = sessions.find(s => String(s.date || '').slice(0, 10) === today);
        if (todaySession) {
          todaySession.minutes = Number(todaySession.minutes || 0) + mins;
          if (todaySession.auto) todaySession.auto = false;
        } else {
          sessions.push({ id: uid('session'), date: today, minutes: mins });
        }
        db.study.sessions = sessions;
      }
      // 2) 待刷盘的已学题目
      if (_learnedPending.size > 0) {
        if (!db.study.learned) db.study.learned = {};
        const now = new Date().toISOString();
        _learnedPending.forEach(id => {
          if (!db.study.learned[id]) db.study.learned[id] = now;
        });
        _learnedPending.clear();
      }
      // 3) 静态版：同步写 localStorage（无后端）
      try {
        localStorage.setItem('ielts_study', JSON.stringify(db.study));
      } catch (e) { /* ignore */ }
    } catch (e) { /* ignore */ }
  });
}

async function flushStudyTimer() {
  if (_flushing) return;
  if (!_studyStart && _learnedPending.size === 0) return;
  _flushing = true;
  try {
    const elapsed = _studyStart ? (Date.now() - _studyStart) : 0;
    _studyStart = Date.now();
    const mins = Math.floor(elapsed / 60000);

    let learnedChanged = false;
    if (_learnedPending.size > 0) {
      if (!db.study.learned) db.study.learned = {};
      const now = new Date().toISOString();
      _learnedPending.forEach(id => {
        if (!db.study.learned[id]) {
          db.study.learned[id] = now;
          learnedChanged = true;
        }
      });
      _learnedPending.clear();
    }

    if (mins < 1 && !learnedChanged) return;

    if (mins >= 1) {
      const today = localDateStr();
      const sessions = db.study.sessions || [];
      let todaySession = sessions.find(s => String(s.date || '').slice(0, 10) === today);
      if (todaySession) {
        todaySession.minutes = Number(todaySession.minutes || 0) + mins;
        if (todaySession.auto) todaySession.auto = false;
      } else {
        sessions.push({ id: uid('session'), date: today, minutes: mins });
      }
      db.study.sessions = sessions;
    }

    await saveData('study', db.study);
    console.log(`[studyTimer] +${mins}min，今日累计 ${mins}min` + (learnedChanged ? '，已学题目已更新' : ''));
  } catch (e) {
    console.warn('[studyTimer] 保存失败:', e);
  } finally {
    _flushing = false;
  }
}


// ============================================================
// 已学题目跟踪
// ============================================================
function recordLearned(questionId) {
  if (!questionId) return;
  if (!db.study) db.study = { sessions: [], reviews: [] };
  if (!db.study.learned) db.study.learned = {};
  if (db.study.learned[questionId]) return;
  _learnedPending.add(questionId);
}

function computeLearnedStats() {
  const learned = db.study?.learned || {};
  const p1Ids = new Set((db.part1.items || []).map(q => q.id));
  const p2Ids = new Set((db.mapping?.p2_cards || []).map(q => q.id));
  const p3Ids = new Set((db.mapping?.p3_questions || []).map(q => q.id));

  let p1 = 0, p2 = 0, p3 = 0;
  Object.keys(learned).forEach(id => {
    if (p1Ids.has(id)) p1++;
    else if (p2Ids.has(id)) p2++;
    else if (p3Ids.has(id)) p3++;
  });

  return {
    p1, p2, p3,
    total: p1 + p2 + p3,
    p1Total: p1Ids.size,
    p2Total: p2Ids.size,
    p3Total: p3Ids.size,
    grandTotal: p1Ids.size + p2Ids.size + p3Ids.size
  };
}

async function clearLearned() {
  if (!confirm('确定清空"已学题目"记录吗？不会删除题库。')) return;
  db.study.learned = {};
  await saveData('study', db.study);
  render();
  toast('已学记录已清空');
}


// ============================================================
// 侧边栏折叠 / 展开
// ============================================================
function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const btn = document.getElementById('sidebarToggle');
  if (!sidebar) return;
  const collapsed = sidebar.classList.toggle('collapsed');
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  if (btn) btn.textContent = collapsed ? '»' : '☰';
  try { localStorage.setItem('sidebar_collapsed', collapsed ? '1' : '0'); } catch (e) { }
}

function initSidebar() {
  try {
    const collapsed = localStorage.getItem('sidebar_collapsed') === '1';
    const sidebar = document.getElementById('sidebar');
    const btn = document.getElementById('sidebarToggle');
    if (collapsed && sidebar) {
      sidebar.classList.add('collapsed');
      document.body.classList.add('sidebar-collapsed');
      if (btn) btn.textContent = '»';
    }
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    });
  } catch (e) {
    console.warn('[initSidebar]', e);
  }
}


// ============================================================
// 初始化 / 路由
// ============================================================
async function init() {
  try {
    db = await loadAll();
    db.settings = db.settings || { speech: {} };
    db.settings.speech = db.settings.speech || {};
    db.settings.lastPosition = db.settings.lastPosition || {};
    db.study = db.study || { sessions: [], reviews: [] };
    db.study.learned = db.study.learned || {};
    db.exams = db.exams || { items: [] };
    db.predictions = db.predictions || { items: [] };
    db.part1 = db.part1 || { items: [] };
    db.mapping = db.mapping || { materials: [], p2_cards: [], p3_questions: [] };
    db.categories = db.categories || { part1: [], part1_topics: {} };

    const sp = db.settings.speech;
    // ★ 静态版强制 browser 引擎（speech.js 只有 browser 实现）
    if (!sp.engine || sp.engine === 'local') sp.engine = 'browser';
    const validVoices = ['en-GB', 'en-US', 'en-AU', 'zh-CN', 'zh-HK'];
    if (!sp.voice || !validVoices.includes(sp.voice)) sp.voice = 'en-GB';
    if (sp.rate == null) sp.rate = 1;
    if (sp.volume == null) sp.volume = 1;
    if (sp.cacheEnabled == null) sp.cacheEnabled = true;
    if (sp.cacheLimit == null) sp.cacheLimit = 300;
    if (sp.autoSpeakOnJump == null) sp.autoSpeakOnJump = false;

    Speech.configure(sp);
    startStudyTimer();
    initSidebar();
    render();
  } catch (e) {
    document.getElementById('app').innerHTML =
      empty('数据加载失败：' + e.message);
  }
}

document.getElementById('nav').addEventListener('click', e => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  view = b.dataset.view;
  document.querySelectorAll('nav [data-view]').forEach(x =>
    x.classList.toggle('active', x === b));
  render();
});

// ★ 静态版:backupBtn 改为导出 JSON
document.getElementById('backupBtn').onclick = () => {
  manualBackup();
};

function render() {
  document.getElementById('pageTitle').textContent = titles[view];
  const root = document.getElementById('app');
  if (view === 'dashboard') root.innerHTML = dashboard();
  if (view === 'part1') { root.innerHTML = part1(); updateP1Topics(); }
  if (view === 'part2') root.innerHTML = part2();
  if (view === 'predictions') root.innerHTML = predictions();
  if (view === 'exams') root.innerHTML = exams();
  if (view === 'stats') root.innerHTML = stats();
  if (view === 'settings') {
    root.innerHTML = settingsPage();
    refreshVoiceOptions();
    setTimeout(refreshCacheStats, 50);
  }
}

function go(v) {
  view = v;
  document.querySelectorAll('nav [data-view]').forEach(x =>
    x.classList.toggle('active', x.dataset.view === v));
  render();
}


// ============================================================
// 打卡统计 / 记忆位置
// ============================================================
function computeCheckinStats() {
  const sessions = db.study.sessions || [];
  const dateSet = new Set();
  sessions.forEach(s => {
    const d = String(s.date || '').slice(0, 10);
    if (d) dateSet.add(d);
  });
  const dates = [...dateSet].sort();
  const today = localDateStr();
  const todayChecked = dateSet.has(today);

  let streak = 0;
  const todayDate = new Date(today + 'T00:00:00');
  const startOffset = todayChecked ? 0 : 1;
  for (let i = startOffset; i < 366; i++) {
    const d = new Date(todayDate);
    d.setDate(d.getDate() - i);
    const ds = localDateStr(d);
    if (dateSet.has(ds)) streak++;
    else break;
  }

  const now = new Date(today + 'T00:00:00');
  const dayOfWeek = now.getDay() || 7;
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - dayOfWeek + 1);
  const weekStartStr = localDateStr(weekStart);
  const weekDays = dates.filter(d => d >= weekStartStr && d <= today).length;

  const monthStart = today.slice(0, 7) + '-01';
  const monthDays = dates.filter(d => d >= monthStart).length;

  const recent30 = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const ds = localDateStr(d);
    recent30.push({ date: ds, checked: dateSet.has(ds) });
  }

  return { totalDays: dates.length, todayChecked, streak, weekDays, monthDays, recent30, dates };
}

async function rememberPosition(part, data) {
  const prev = db.settings.lastPosition?.[part];
  if (prev &&
    prev.questionId === data.questionId &&
    prev.topicKey === data.topicKey &&
    prev.materialId === data.materialId) {
    return;
  }
  db.settings.lastPosition = db.settings.lastPosition || {};
  db.settings.lastPosition[part] = { ...data, ts: new Date().toISOString() };
  try {
    await saveData('settings', db.settings);
  } catch (e) {
    console.warn('[rememberPosition] 保存失败:', e);
  }
}

function getLastPosition() {
  const lp = db.settings.lastPosition || {};
  const candidates = [];
  Object.entries(lp).forEach(([part, data]) => {
    if (data && data.ts) candidates.push({ part, ...data });
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.ts || '').localeCompare(a.ts || ''));
  return candidates[0];
}

async function clearLastPosition() {
  if (!confirm('清除"上次学习"记忆位置？')) return;
  db.settings.lastPosition = {};
  await saveData('settings', db.settings);
  render();
  toast('已清除记忆位置');
}

function formatRelativeTime(ts) {
  if (!ts) return '';
  const t = new Date(ts).getTime();
  if (isNaN(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)} 天前`;
  return new Date(t).toLocaleDateString('zh-CN');
}

function goToLastPosition() {
  const lp = getLastPosition();
  if (!lp) { toast('没有"上次学习"记录'); return; }

  if (lp.part === 'part1') {
    go('part1');
    _clearP1Filters();
    setTimeout(() => {
      filterP1();
      if (lp.questionId) {
        const qCard = document.querySelector(`#p1list [data-question-id="${esc(lp.questionId)}"]`);
        if (qCard) {
          const det = qCard.closest('details.topic-card');
          if (det) det.open = true;
          qCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          qCard.classList.add('focus-item');
          setTimeout(() => qCard.classList.remove('focus-item'), 2000);
          return;
        }
      }
      if (lp.topicKey) {
        const tCard = [...document.querySelectorAll('#p1list details.topic-card')]
          .find(c => c.dataset.topicKey === lp.topicKey);
        if (tCard) {
          tCard.open = true;
          tCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          tCard.classList.add('focus-item');
          setTimeout(() => tCard.classList.remove('focus-item'), 2000);
          return;
        }
      }
      toast('已到 Part 1，但未找到原题。');
    }, 150);
    return;
  }

  if (lp.part === 'part2') {
    go('part2');
    _clearP23Filters();
    setTimeout(() => {
      filterP23();
      if (lp.questionId) {
        const qCard = document.querySelector(`#p23list [data-question-id="${esc(lp.questionId)}"]`);
        if (qCard) {
          const det = qCard.closest('details');
          if (det) det.open = true;
          qCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          qCard.classList.add('focus-item');
          setTimeout(() => qCard.classList.remove('focus-item'), 2000);
          return;
        }
      }
      if (lp.materialId) {
        const mCard = document.querySelector(`#p23list details.material-card[data-material-id="${esc(lp.materialId)}"]`);
        if (mCard) {
          mCard.open = true;
          mCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
          mCard.classList.add('focus-item');
          setTimeout(() => mCard.classList.remove('focus-item'), 2000);
          return;
        }
      }
      toast('已到 Part 2，但未找到原题。');
    }, 150);
    return;
  }

  toast('未知的 part 类型: ' + lp.part);
}


// ============================================================
// Dashboard
// ============================================================
function dashboard() {
  const p1 = db.part1.items || [], m = db.mapping || {},
    s = db.study.sessions || [],
    mins = s.reduce((a, x) => a + (Number(x.minutes) || 0), 0),
    pred = db.predictions.items || [];
  const mats = m.materials || [], p2s = m.p2_cards || [], p3s = m.p3_questions || [];

  const checkin = computeCheckinStats();
  const learned = computeLearnedStats();
  const lp = getLastPosition();

  const lastCard = lp ? `
    <div class="card" style="background: linear-gradient(135deg, #e0f2ff, #f0f9ff); border-left: 4px solid #1677ff">
      <div class="section-head">
        <h2>📌 继续上次学习</h2>
        <span class="muted small">${formatRelativeTime(lp.ts)}</span>
      </div>
      <p>上次学习位置：<b>${lp.part === 'part1' ? 'Part 1' : lp.part === 'part2' ? 'Part 2 / Part 3' : lp.part}</b></p>
      <p class="muted small">${esc(lp.questionText || '')}</p>
      <div class="row">
        <button class="primary" onclick="goToLastPosition()">▶ 继续学习</button>
        <button class="ghost" onclick="clearLastPosition()">清除记录</button>
      </div>
    </div>
  ` : '';

  const progressPct = learned.grandTotal
    ? (learned.total / learned.grandTotal * 100).toFixed(1)
    : '0.0';

  return `<div class="notice"><b>学习提示：</b>Part 1、Part 2、Part 3 现已统一支持题目/回答朗读及中英文切换。静态版使用浏览器内置语音，学习数据保存在本机浏览器（localStorage）。学习时长自动计时，无需手动记录。</div>
  ${lastCard}
  <div class="grid">
    ${metric('Part 1 题目', p1.length, '')}
    ${metric('Part 2 素材', mats.length, '')}
    ${metric('P2 题卡', p2s.length, '')}
    ${metric('P3 追问', p3s.length, '')}
  </div>
  <div class="grid">
    ${metric('学习天数', checkin.totalDays + ' 天', '')}
    ${metric('连续打卡', checkin.streak + ' 天' + (checkin.todayChecked ? ' 🔥' : ''), '')}
    ${metric('累计时长', mins + ' 分钟', '')}
    ${metric('预测收藏', pred.length, '')}
  </div>
  <div class="grid">
    ${metric('已学题目', learned.total + ' / ' + learned.grandTotal,
    'Part 1: ' + learned.p1 + '/' + learned.p1Total +
    ' · P2: ' + learned.p2 + '/' + learned.p2Total +
    ' · P3: ' + learned.p3 + '/' + learned.p3Total)}
    ${metric('学习进度', progressPct + '%', '')}
    ${metric('本周打卡', checkin.weekDays + ' / 7 天', '')}
    ${metric('本月打卡', checkin.monthDays + ' 天', '')}
  </div>
  <div class="grid">
    ${metric('今日已打卡', checkin.todayChecked ? '✅ 是' : '⏳ 未打卡', '')}
    ${metric('真实考试', (db.exams.items || []).length, '')}
    ${metric('复习记录', (db.study.reviews || []).length, '')}
    ${metric('学习记录数', s.length, '')}
  </div>
  <div class="card">
    <div class="section-head"><h2>开始学习</h2><span class="muted small">快速入口</span></div>
    <div class="row">
      <button class="primary" onclick="go('part1')">练习 Part 1</button>
      <button class="ghost" onclick="go('part2')">练习 Part 2 + 3</button>
      <button class="ghost" onclick="go('predictions')">预测专项</button>
      <button class="ghost" onclick="go('settings')">语音设置</button>
    </div>
  </div>
  <div class="card">
    <div class="section-head"><h2>数据完整性</h2>
      <button class="ghost" onclick="checkIntegrity()">运行检查</button>
    </div>
    <div id="integrity" class="muted small">点击运行检查，核对ID与P2/P3关联。</div>
  </div>`;
}


// ============================================================
// Part 1 —— Topic 一级 + 题目二级
// ============================================================
function _p1Bool(v) {
  if (v === true || v === 1) return true;
  const s = String(v || '').toLowerCase().trim();
  return ['true', '1', 'yes', '是', '熟练', '已掌握', 'mastered'].includes(s);
}

function _p1Match(q, s, cat, topic) {
  if (cat && q.category !== cat) return false;
  if (topic && q.topic !== topic) return false;
  if (s) {
    const hay = [
      q.id, q.category, q.topic,
      q.question_en, q.question_zh,
      q.answer_en, q.answer_zh
    ].filter(Boolean).join(' ').toLowerCase();
    if (!hay.includes(s)) return false;
  }
  return true;
}

function groupP1ByTopic(items) {
  const map = new Map();
  items.forEach(q => {
    const cat = q.category || '';
    const topic = q.topic || '未分类';
    const key = cat + '::' + topic;
    if (!map.has(key)) {
      map.set(key, { key, category: cat, topic, questions: [] });
    }
    map.get(key).questions.push(q);
  });
  return [...map.values()];
}

function questionCardP1(q, part) {
  part = part || 'Part 1';
  const sid = esc(q.id);
  const mastery = _p1Bool(q.mastery);
  const wrong = _p1Bool(q.wrong);
  const isLearned = !!(db.study?.learned?.[q.id]);

  return `<article class="item subitem" data-question-id="${sid}">
    <div class="row between">
      <span class="pill">${esc(part)} · ${sid}${isLearned ? ' · ✅ 已学' : ''}</span>
      <div class="row">
        <button class="ghost" onclick="speakText(${jsq(q.question_en || '')})">朗读题目</button>
        <button class="ghost" onclick="togglePanel('p1zh_${sid}')">题目中文</button>
        <button class="ghost" onclick="speakText(${jsq(q.question_zh || '')},'zh-CN')">朗读中文</button>
      </div>
    </div>
    <h3 class="question">${esc(q.question_en || '题目待导入')}</h3>
    <p id="p1zh_${sid}" class="translation hidden">${esc(q.question_zh || '题目中文翻译待导入')}</p>
    <div class="row">
      <button class="ghost" onclick="speakText(${jsq(q.answer_en || '')})">朗读回答</button>
      <button class="ghost" onclick="togglePanel('p1anzh_${sid}')">回答中文</button>
      <button class="ghost" onclick="speakText(${jsq(q.answer_zh || '')},'zh-CN')">朗读中文回答</button>
    </div>
    <p class="answer">${esc(q.answer_en || '参考回答待导入')}</p>
    <p id="p1anzh_${sid}" class="translation hidden">${esc(q.answer_zh || '回答中文翻译待导入')}</p>
    ${wrong ? '<span class="pill">错题</span>' : ''}
    ${mastery ? '<span class="pill">已掌握</span>' : ''}
  </article>`;
}

function topicCard(group) {
  const { key, category, topic, questions } = group;
  const masteryCount = questions.filter(q => _p1Bool(q.mastery)).length;
  const wrongCount = questions.filter(q => _p1Bool(q.wrong)).length;

  const learnedMap = db.study?.learned || {};
  const learnedCount = questions.filter(q => learnedMap[q.id]).length;

  return `<details class="item topic-card" open
      data-topic-key="${esc(key)}"
      data-category="${esc(category)}"
      data-topic="${esc(topic)}">
    <summary>
      <b>${esc(topic)}</b>
      ${category ? `<span class="pill">${esc(category)}</span>` : ''}
      <span class="pill">${questions.length} 题</span>
      ${learnedCount > 0 ? `<span class="pill good">已学 ${learnedCount}/${questions.length}</span>` : ''}
      ${masteryCount ? `<span class="pill">已掌握 ${masteryCount}</span>` : ''}
      ${wrongCount ? `<span class="pill">错题 ${wrongCount}</span>` : ''}
      <button class="ghost" style="margin-left:auto"
              onclick="event.stopPropagation();toggleFavorite(${jsq(key)},'Part 1 Topic',${jsq(topic)})">
        ⭐ 收藏主题
      </button>
    </summary>
    <div class="topic-body">
      ${questions.map(q => questionCardP1(q, 'Part 1')).join('')}
    </div>
  </details>`;
}

function part1() {
  const items = db.part1.items || [];
  const groups = groupP1ByTopic(items);
  const cats = db.categories.part1 || [];

  return `<div class="toolbar">
      <input id="p1search" type="search"
             placeholder="搜索英文题目或中文翻译…"
             oninput="filterP1()">
      <select id="p1cat" onchange="updateP1Topics()">
        <option value="">全部分类</option>
        ${cats.map(x => `<option>${esc(x)}</option>`).join('')}
      </select>
      <select id="p1topic" onchange="filterP1()">
        <option value="">全部 Topic</option>
      </select>
      <button class="ghost" onclick="randomP1()">随机抽题</button>
      <button class="ghost" onclick="expandAllP1(true)">展开全部</button>
      <button class="ghost" onclick="expandAllP1(false)">收起全部</button>
    </div>
    <div class="grid">
      ${metric('分类', cats.length, '')}
      ${metric('Topic', groups.length, '')}
      ${metric('题目', items.length, '')}
    </div>
    <div id="p1list" class="list">
      ${groups.length
      ? groups.map(g => topicCard(g)).join('')
      : empty('尚未导入 Part 1 题目。')}
    </div>`;
}

function updateP1Topics() {
  const cat = document.getElementById('p1cat')?.value || '';
  const allItems = db.part1.items || [];

  let topics;
  if (cat) {
    const fromMap = db.categories.part1_topics?.[cat];
    topics = (fromMap && fromMap.length)
      ? fromMap
      : [...new Set(allItems
        .filter(q => q.category === cat)
        .map(q => q.topic)
        .filter(Boolean))];
  } else {
    const set = new Set();
    Object.values(db.categories.part1_topics || {})
      .forEach(arr => arr.forEach(t => set.add(t)));
    allItems.forEach(q => q.topic && set.add(q.topic));
    topics = [...set];
  }

  const sel = document.getElementById('p1topic');
  if (!sel) return;

  const prev = sel.value;
  sel.innerHTML = '<option value="">全部 Topic</option>'
    + topics.map(t => `<option>${esc(t)}</option>`).join('');

  if (prev && topics.includes(prev)) sel.value = prev;
  else sel.value = '';

  filterP1();
}

function filterP1() {
  const list = document.getElementById('p1list');
  if (!list) return;

  if (list.querySelector('.notice') && list.querySelectorAll('.topic-card').length === 1) {
    const groups = groupP1ByTopic(db.part1.items || []);
    if (!groups.length) { list.innerHTML = empty('尚未导入 Part 1 题目。'); return; }
    list.innerHTML = groups.map(g => topicCard(g)).join('');
  }

  const s = (document.getElementById('p1search')?.value || '').toLowerCase().trim();
  const cat = (document.getElementById('p1cat')?.value || '');
  const topic = (document.getElementById('p1topic')?.value || '');

  let visible = 0;
  document.querySelectorAll('#p1list .topic-card').forEach(el => {
    const elCat = el.dataset.category || '';
    const elTopic = el.dataset.topic || '';
    const ok = (!cat || elCat === cat)
      && (!topic || elTopic === topic)
      && (!s || el.textContent.toLowerCase().includes(s));
    el.classList.toggle('hidden', !ok);
    if (ok) visible++;
  });

  let emptyEl = list.querySelector('.p1-empty');
  if (visible === 0 && (s || cat || topic)) {
    if (!emptyEl) {
      emptyEl = document.createElement('div');
      emptyEl.className = 'p1-empty';
      list.appendChild(emptyEl);
    }
    emptyEl.innerHTML = empty('没有匹配的题目。');
  } else if (emptyEl) {
    emptyEl.remove();
  }
}

function randomP1() {
  const list = document.getElementById('p1list');
  if (!list) return;

  const s = (document.getElementById('p1search')?.value || '').toLowerCase().trim();
  const cat = (document.getElementById('p1cat')?.value || '');
  const topic = (document.getElementById('p1topic')?.value || '');

  const filtered = (db.part1.items || []).filter(q => _p1Match(q, s, cat, topic));
  const groups = groupP1ByTopic(filtered);
  if (!groups.length) {
    list.innerHTML = empty('当前筛选条件下没有匹配的 Topic，无法随机抽题。');
    return;
  }

  const g = groups[Math.floor(Math.random() * groups.length)];

  list.innerHTML = `
    <div class="notice" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      🎲 随机抽题：<b>${esc(g.topic)}</b>
      ${g.category ? `<span class="pill">${esc(g.category)}</span>` : ''}
      <span class="pill">${g.questions.length} 题</span>
      <button class="ghost" style="margin-left:auto" onclick="filterP1()">← 返回筛选列表</button>
    </div>
    ${topicCard(g)}
  `;

  const card = list.querySelector('.topic-card');
  if (card && card.scrollIntoView) {
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function expandAllP1(open) {
  document.querySelectorAll('#p1list .topic-card').forEach(d => { d.open = !!open; });
}


// ============================================================
// Part 2 + Part 3
// ============================================================
function part2() {
  const m = db.mapping;
  const materials = m.materials || [], cards = m.p2_cards || [], p3 = m.p3_questions || [];
  return `<div class="notice">按「素材 → P2 题卡 → 对应 P3 追问」展开学习。每道题均可切换中文、朗读题目和回答；P2回答优先使用题卡答案，没有时显示关联素材答案。</div>
  <div class="toolbar">
    <input id="p23search" type="search" placeholder="搜索 Part 2 / Part 3 英文或中文…" oninput="filterP23()">
    <select id="p23cat" onchange="filterP23()">
      <option value="">全部素材分类</option>
      ${[...new Set(materials.map(x => x.category).filter(Boolean))]
      .map(x => `<option>${esc(x)}</option>`).join('')}
    </select>
    <button class="ghost" onclick="expandAllP23(true)">展开全部</button>
    <button class="ghost" onclick="expandAllP23(false)">收起全部</button>
  </div>
  <div class="grid">
    ${metric('素材', materials.length, '')}
    ${metric('P2 题卡', cards.length, '')}
    ${metric('P3 追问', p3.length, '')}
    ${metric('关联状态', m.source_status || '待导入', '')}
  </div>
  <div id="p23list" class="list">
    ${materials.length
      ? materials.map(mat => materialCard(mat, cards, p3)).join('')
      : empty('尚未导入 Part 2 / Part 3 数据。')}
  </div>`;
}

function materialCard(mat, cards, p3) {
  const related = cards.filter(c => c.material_id === mat.id);
  const title = mat.title || mat.title_en || mat.id;

  return `<details class="item material-card" open data-material-id="${esc(mat.id)}">
    <summary>
      <span class="pill">${esc(mat.id)}</span>
      <b>${esc(title)}</b>
      <span class="pill">${esc(mat.category || '未分类')} · ${related.length} 张题卡</span>
      <button class="ghost" style="margin-left:auto"
              onclick="event.stopPropagation();toggleFavorite(${jsq(mat.id)},'Part 2 素材',${jsq(title)})">
        ⭐ 收藏素材
      </button>
    </summary>
    <div class="translation-block">
      <p class="answer">${esc(mat.content_en || '素材英文待导入')}</p>
      <div class="row">
        <button class="ghost" onclick="speakText(${jsq(mat.content_en || '')})">朗读素材</button>
        <button class="ghost" onclick="togglePanel('matzh_${esc(mat.id)}')">显示/隐藏中文</button>
        <button class="ghost" onclick="speakText(${jsq(mat.content_zh || '')},'zh-CN')">朗读中文</button>
      </div>
      <p id="matzh_${esc(mat.id)}" class="translation hidden">${esc(mat.content_zh || '中文翻译待导入')}</p>
    </div>
    ${related.length
      ? related.map(c => p2Card(c, mat, p3)).join('')
      : empty('该素材尚未关联 P2 题卡')}
  </details>`;
}

function p2Card(c, mat, p3) {
  const qs = p3.filter(q => q.p2_id === c.id);
  const ans = c.answer_en || mat.content_en || '';
  const zh = c.answer_zh || mat.content_zh || '';
  const ansSource = c.answer_en
    ? '题卡独立参考回答'
    : '当前题卡未提供独立答案，以下使用关联素材作为参考回答';
  const isLearned = !!(db.study?.learned?.[c.id]);

  return `<article class="item subitem" data-question-id="${esc(c.id)}">
    <div class="row between">
      <span class="pill">Part 2 · ${esc(c.id)}${isLearned ? ' · ✅ 已学' : ''}</span>
      <div class="row">
        <button class="ghost" onclick="speakText(${jsq(c.question_en || '')})">朗读题目</button>
        <button class="ghost" onclick="togglePanel('p2zh_${esc(c.id)}')">题目中文</button>
        <button class="ghost" onclick="speakText(${jsq(c.question_zh || '')},'zh-CN')">朗读中文</button>
      </div>
    </div>
    <h3 class="question">${esc(c.question_en || '题目待导入')}</h3>
    <p id="p2zh_${esc(c.id)}" class="translation hidden">${esc(c.question_zh || '题目中文翻译待导入')}</p>
    <div class="row">
      <button class="ghost" onclick="speakText(${jsq(ans)})">朗读回答</button>
      <button class="ghost" onclick="togglePanel('p2anzh_${esc(c.id)}')">回答中文</button>
      <button class="ghost" onclick="speakText(${jsq(zh)},'zh-CN')">朗读中文回答</button>
    </div>
    <p class="small muted">${esc(ansSource)}</p>
    <p class="answer">${esc(ans || '参考回答待导入')}</p>
    <p id="p2anzh_${esc(c.id)}" class="translation hidden">${esc(zh || '回答中文翻译待导入')}</p>
    ${c['串题信息'] ? `<p class="small muted">串题信息：${esc(c['串题信息'])}</p>` : ''}
    <div class="p3-list">
      <b>关联 Part 3 追问（${qs.length}）</b>
      ${qs.length ? qs.map(q => p3Card(q)).join('') : empty('暂无关联 P3 追问')}
    </div>
  </article>`;
}

function p3Card(q) {
  const isLearned = !!(db.study?.learned?.[q.id]);
  return `<article class="item p3-item" data-question-id="${esc(q.id)}">
    <div class="row between">
      <span class="pill">Part 3 · ${esc(q.id)}${isLearned ? ' · ✅ 已学' : ''}</span>
      <div class="row">
        <button class="ghost" onclick="speakText(${jsq(q.question_en || '')})">朗读题目</button>
        <button class="ghost" onclick="togglePanel('p3zh_${esc(q.id)}')">题目中文</button>
      </div>
    </div>
    <h3>${esc(q.question_en || '')}</h3>
    <p id="p3zh_${esc(q.id)}" class="translation hidden">${esc(q.question_zh || '题目中文翻译待导入')}</p>
    <div class="row">
      <button class="ghost" onclick="speakText(${jsq(q.answer_en || '')})">朗读回答</button>
      <button class="ghost" onclick="togglePanel('p3anzh_${esc(q.id)}')">回答中文</button>
      <button class="ghost" onclick="speakText(${jsq(q.answer_zh || '')},'zh-CN')">朗读中文回答</button>
    </div>
    <p class="answer">${esc(q.answer_en || '参考回答待导入')}</p>
    <p id="p3anzh_${esc(q.id)}" class="translation hidden">${esc(q.answer_zh || '回答中文翻译待导入')}</p>
  </article>`;
}

function filterP23() {
  const s = (document.getElementById('p23search').value || '').toLowerCase();
  const cat = document.getElementById('p23cat').value;
  document.querySelectorAll('#p23list .material-card').forEach(el => {
    const catOk = !cat || el.querySelector('summary').textContent.includes(cat);
    const sOk = !s || el.textContent.toLowerCase().includes(s);
    el.classList.toggle('hidden', !(catOk && sOk));
  });
}

function expandAllP23(open) {
  document.querySelectorAll('#p23list details').forEach(x => { x.open = open; });
}

function togglePanel(id) {
  const x = document.getElementById(id);
  if (x) x.classList.toggle('hidden');
}


// ============================================================
// Predictions
// ============================================================
function predictions() {
  const a = db.predictions.items || [];

  const topicItems = a.filter(x => x.part === 'Part 1 Topic');
  const materialItems = a.filter(x => x.part === 'Part 2 素材');
  const manualItems = a.filter(x => x.part !== 'Part 1 Topic' && x.part !== 'Part 2 素材');

  const groups = groupP1ByTopic(db.part1.items || []);
  const totalP1Questions = topicItems.reduce((sum, x) => {
    const g = groups.find(g => g.key === x.question_id);
    return sum + (g ? g.questions.length : 0);
  }, 0);

  const cards = db.mapping.p2_cards || [];
  const p3s = db.mapping.p3_questions || [];
  const totalP2Cards = materialItems.reduce((sum, x) =>
    sum + cards.filter(c => c.material_id === x.question_id).length, 0);
  const totalP3Questions = materialItems.reduce((sum, x) => {
    const related = cards.filter(c => c.material_id === x.question_id);
    return sum + related.reduce((s, c) =>
      s + p3s.filter(q => q.p2_id === c.id).length, 0);
  }, 0);

  return `<div class="row between">
    <div>
      <h2>预测题收藏与专项学习</h2>
      <p class="muted small">
        收藏以「Topic」/「素材」为一级单位，二级题目（Part 1 单题、P2 题卡、P3 追问）自动统计在所属一级下。
        点击「开始学习」可跳转到原题位置。
      </p>
    </div>
    <button class="primary" onclick="predictionForm()">新增预测记录</button>
  </div>

  <div class="grid">
    ${metric('收藏总数', a.length, '')}
    ${metric('Part 1 Topic', topicItems.length, '')}
    ${metric('Part 2 素材', materialItems.length, '')}
    ${metric('手动添加', manualItems.length, '')}
  </div>

  <div class="grid">
    ${metric('收藏覆盖 P1 题目', totalP1Questions, '')}
    ${metric('收藏覆盖 P2 题卡', totalP2Cards, '')}
    ${metric('收藏覆盖 P3 追问', totalP3Questions, '')}
  </div>

  <div class="toolbar">
    <select id="predpart" onchange="filterPred()">
      <option value="">全部类型</option>
      <option>Part 1 Topic</option>
      <option>Part 2 素材</option>
      <option>手动添加</option>
    </select>
    <select id="predlevel" onchange="filterPred()">
      <option value="">全部优先级</option>
      <option>高</option><option>中</option><option>低</option>
    </select>
  </div>
  <div id="predlist" class="list">
    ${a.length
      ? a.map(predCard).join('')
      : empty('尚无预测收藏。在 Part 1 收藏 Topic，或在 Part 2 收藏素材。')}
  </div>`;
}

async function cyclePredictionPriority(id) {
  const x = (db.predictions.items || []).find(z => z.id === id);
  if (!x) return;
  const order = ['高', '中', '低'];
  const cur = order.indexOf(x.priority || '中');
  x.priority = order[(cur + 1) % order.length];
  await saveData('predictions', db.predictions);
  render();
  toast(`优先级已改为：${x.priority}`);
}

function predCard(x) {
  const isTopic = x.part === 'Part 1 Topic';
  const isMaterial = x.part === 'Part 2 素材';

  let subtitle = '';
  if (isTopic) {
    const groups = groupP1ByTopic(db.part1.items || []);
    const g = groups.find(g => g.key === x.question_id);
    const count = g ? g.questions.length : 0;
    subtitle = `<span class="pill">包含 ${count} 道 Part 1 题目</span>`;
  } else if (isMaterial) {
    const cards = (db.mapping.p2_cards || []).filter(c => c.material_id === x.question_id);
    const p3s = db.mapping.p3_questions || [];
    const p3Count = cards.reduce((s, c) =>
      s + p3s.filter(q => q.p2_id === c.id).length, 0);
    subtitle = `<span class="pill">包含 ${cards.length} 张 P2 题卡 · ${p3Count} 道 P3 追问</span>`;
  }

  return `<article class="item">
    <div class="row between">
      <div class="row" style="gap:6px;align-items:center">
        <span class="pill">${esc(x.part || '未分类')}</span>
        <span class="pill warn"
              title="点击切换优先级（高 → 中 → 低）"
              style="cursor:pointer;user-select:none"
              onclick="cyclePredictionPriority('${esc(x.id)}')">
          ${esc(x.priority || '中')} ↻
        </span>
      </div>
      <button class="danger" onclick="removePrediction('${esc(x.id)}')">取消收藏</button>
    </div>
    <h3>${esc(x.question_text || x.question_id || '未关联题目')}</h3>
    ${subtitle ? `<p class="small muted">${subtitle}</p>` : ''}
    <p>来源：${esc(x.source || '未填写')} · 预测日期：${esc(x.prediction_date || '未填写')}</p>
    <p>${esc(x.reason || '')}</p>
    <p class="small muted">${esc(x.note || '')}</p>
    <div class="row">
      ${(isTopic || isMaterial)
      ? `<button class="primary" onclick="openPredictionSource('${esc(x.id)}')">开始学习 / 跳转原题</button>`
      : ''}
      <button class="ghost" onclick="speakText(${jsq(x.question_text || '')})">朗读题目</button>
      ${x.answer_en ? `<button class="ghost" onclick="speakText(${jsq(x.answer_en)})">朗读回答</button>` : ''}
      ${x.question_zh ? `<button class="ghost" onclick="togglePanel('predzh_${esc(x.id)}')">中文翻译</button>` : ''}
    </div>
    ${x.question_zh ? `<p id="predzh_${esc(x.id)}" class="translation hidden">${esc(x.question_zh)}</p>` : ''}
    ${x.answer_en ? `<p class="answer">${esc(x.answer_en)}</p>` : ''}
    ${x.answer_zh ? `<p class="translation">${esc(x.answer_zh)}</p>` : ''}
  </article>`;
}

function filterPred() {
  const p = document.getElementById('predpart').value;
  const l = document.getElementById('predlevel').value;
  const a = (db.predictions.items || []).filter(x => {
    if (p === '手动添加') {
      if (x.part === 'Part 1 Topic' || x.part === 'Part 2 素材') return false;
    } else if (p) {
      if (x.part !== p) return false;
    }
    if (l && x.priority !== l) return false;
    return true;
  });
  document.getElementById('predlist').innerHTML =
    a.length ? a.map(predCard).join('') : empty('没有匹配记录');
}

async function predictionForm() {
  const text = prompt('输入预测题目：');
  if (!text) return;

  const part = prompt(
    '类型（输入 1 / 2 / 3）：\n1 = Part 1 Topic（需填 Topic key，如 "People::Names"）\n2 = Part 2 素材（需填 素材 ID）\n3 = 独立文本（不关联原题）',
    '3'
  ) || '3';

  let partLabel, question_id = '';
  if (part === '1') {
    partLabel = 'Part 1 Topic';
    question_id = prompt('Topic key（category::topic，例如 "People::Names"）：', '') || '';
  } else if (part === '2') {
    partLabel = 'Part 2 素材';
    question_id = prompt('素材 ID（materials.id）：', '') || '';
  } else {
    partLabel = '其他';
  }

  const question_zh = prompt('题目中文翻译（可留空）：', '') || '';
  const answer_en = prompt('参考回答英文（可留空）：', '') || '';
  const answer_zh = prompt('参考回答中文（可留空）：', '') || '';
  const priority = prompt('优先级：高 / 中 / 低', '中') || '中';

  db.predictions.items.push({
    id: uid('pred'),
    question_id,
    question_text: text,
    question_zh,
    answer_en,
    answer_zh,
    part: partLabel,
    priority,
    source: '手动添加',
    prediction_date: localDateStr(),
    reason: '',
    note: ''
  });

  await saveData('predictions', db.predictions);
  render();
  toast('预测记录已保存');
}

async function removePrediction(id) {
  db.predictions.items = db.predictions.items.filter(x => x.id !== id);
  await saveData('predictions', db.predictions);
  render();
  toast('已取消收藏，原题未删除');
}

function findSource(x) {
  const id = (x.question_id || '').trim();
  if (!id) return { where: 'none', reason: '未填写原题 ID' };

  if (x.part === 'Part 1 Topic') {
    const groups = groupP1ByTopic(db.part1.items || []);
    const g = groups.find(g => g.key === id);
    return g ? { where: 'part1-topic', group: g }
      : { where: 'none', reason: `Part 1 Topic 中找不到「${id}」` };
  }
  if (x.part === 'Part 2 素材') {
    const q = (db.mapping.materials || []).find(q => q.id === id);
    return q ? { where: 'part2', q, type: 'material' }
      : { where: 'none', reason: `素材中找不到 ID「${id}」` };
  }
  return { where: 'none', reason: `「${x.part || '未分类'}」是手动添加的预测记录，未关联原题` };
}

function _clearP1Filters() {
  const s = document.getElementById('p1search'); if (s) s.value = '';
  const c = document.getElementById('p1cat'); if (c) c.value = '';
  const t = document.getElementById('p1topic'); if (t) t.value = '';
}
function _clearP23Filters() {
  const s = document.getElementById('p23search'); if (s) s.value = '';
  const c = document.getElementById('p23cat'); if (c) c.value = '';
}

function openPredictionSource(predId) {
  const x = (db.predictions.items || []).find(z => z.id === predId);
  if (!x) return;

  const r = findSource(x);
  if (r.where === 'none') {
    toast(`无法跳转：${r.reason}。可点击"朗读题目"在此页学习。`);
    return;
  }

  if (r.where === 'part1-topic') {
    go('part1');
    _clearP1Filters();
    setTimeout(() => {
      filterP1();
      const card = [...document.querySelectorAll('#p1list details.topic-card')]
        .find(c => c.dataset.topicKey === r.group.key);
      if (!card) { toast('已到 Part 1，但未定位到该 Topic。'); return; }

      card.open = true;
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      card.classList.add('focus-item');
      setTimeout(() => card.classList.remove('focus-item'), 2000);

      if (db.settings.speech?.autoSpeakOnJump) {
        speakText(r.group.topic, 'en-GB');
      }
    }, 100);
    return;
  }

  const targetId = esc(r.q.id);

  go('part2');
  _clearP23Filters();
  setTimeout(() => {
    filterP23();
    if (r.type === 'material') {
      const mat = document.querySelector(`#p23list details.material-card[data-material-id="${targetId}"]`);
      if (!mat) { toast('已到 Part 2，但未定位到素材。'); return; }
      mat.open = true;
      mat.scrollIntoView({ behavior: 'smooth', block: 'start' });
      mat.classList.add('focus-item');
      setTimeout(() => mat.classList.remove('focus-item'), 2000);
      if (db.settings.speech?.autoSpeakOnJump) {
        speakText(r.q.content_en || '', 'en-GB');
      }
      return;
    }
    toast('已到 Part 2，但未定位到题目。');
  }, 100);
}


// ============================================================
// Exams
// ============================================================
function exams() {
  return `<div class="row between">
    <div>
      <h2>真实考试档案</h2>
      <p class="muted small">每场考试单独保存。</p>
    </div>
    <button class="primary" onclick="addExam()">新增考试记录</button>
  </div>
  <div class="list">
    ${db.exams.items.length
      ? db.exams.items.slice().reverse().map(x => `<article class="item">
          <div class="row between">
            <h3>${esc(x.date || '日期未填写')} · ${esc(x.time || '时间未填写')}</h3>
            <span class="pill">${esc(x.format || '考试形式未填写')}</span>
          </div>
          <p>地点：${esc(x.location || '未填写')}</p>
          <p>Part 1：${esc(x.part1 || '未记录')}</p>
          <p>Part 2：${esc(x.part2 || '未记录')}</p>
          <p>Part 3：${esc(x.part3 || '未记录')}</p>
          <p class="muted small">${esc(x.notes || '')}</p>
        </article>`).join('')
      : empty('还没有真实考试记录')}
  </div>`;
}

async function addExam() {
  const date = prompt('考试日期（YYYY-MM-DD）：', localDateStr());
  if (!date) return;
  const x = {
    id: uid('exam'), date,
    time: prompt('考试时间：', '09:00') || '',
    format: prompt('机考或纸笔：', '机考') || '',
    location: prompt('考试地点：', '') || '',
    part1: prompt('Part 1实际题目：', '') || '',
    part2: prompt('Part 2实际题目：', '') || '',
    part3: prompt('Part 3实际题目：', '') || '',
    notes: prompt('个人备注：', '') || ''
  };
  db.exams.items.push(x);
  await saveData('exams', db.exams);
  render();
  toast('考试记录已保存');
}


// ============================================================
// Stats（含打卡日历 + 已学进度）
// ============================================================
function stats() {
  const sessions = db.study.sessions || [];
  const mins = sessions.reduce((a, x) => a + Number(x.minutes || 0), 0);
  const reviews = db.study.reviews || [];
  const p1 = db.part1.items || [];
  const mastered = p1.filter(x => _p1Bool(x.mastery)).length;
  const checkin = computeCheckinStats();
  const learned = computeLearnedStats();

  const today = localDateStr();
  const calendarHtml = checkin.recent30.map(d => {
    const dt = new Date(d.date + 'T00:00:00');
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
    const day = dt.getDate();
    const isToday = d.date === today;
    return `<div title="${d.date}" style="
      display:inline-flex;flex-direction:column;align-items:center;justify-content:center;
      width:34px;height:34px;border-radius:6px;margin:2px;
      font-size:11px;line-height:1.1;
      background:${d.checked ? '#1677ff' : '#f5f5f5'};
      color:${d.checked ? 'white' : '#aaa'};
      ${isToday ? 'border:2px solid #ff4d4f;' : 'border:1px solid transparent;'}
      font-weight:${isToday ? 'bold' : 'normal'};
    "><span>${day}</span><span style="font-size:9px;opacity:0.8">${weekday}</span></div>`;
  }).join('');

  const progressRows = [
    { label: 'Part 1', c: learned.p1, t: learned.p1Total },
    { label: 'Part 2 题卡', c: learned.p2, t: learned.p2Total },
    { label: 'Part 3 追问', c: learned.p3, t: learned.p3Total },
  ].map(r => {
    const pct = r.t ? (r.c / r.t * 100) : 0;
    return `<div class="bar-row">
      <span>${r.label}</span>
      <div class="bar"><span style="width:${pct.toFixed(1)}%"></span></div>
      <b>${r.c}/${r.t}</b>
    </div>`;
  }).join('');

  return `<div class="grid">
    ${metric('学习天数', checkin.totalDays + ' 天', '')}
    ${metric('连续打卡', checkin.streak + ' 天' + (checkin.todayChecked ? ' 🔥' : ''), '')}
    ${metric('本周打卡', checkin.weekDays + ' / 7 天', '')}
    ${metric('本月打卡', checkin.monthDays + ' 天', '')}
  </div>
  <div class="grid">
    ${metric('累计学习时长', mins + ' 分钟', '')}
    ${metric('已学题目', learned.total + ' / ' + learned.grandTotal, '')}
    ${metric('P1已掌握', mastered, '')}
    ${metric('考试场次', db.exams.items.length, '')}
  </div>

  <div class="card">
    <div class="section-head">
      <h2>📚 学习进度</h2>
      <button class="ghost" onclick="clearLearned()">清空已学记录</button>
    </div>
    ${progressRows}
    <p class="muted small">朗读任意题目会自动标记为"已学"。总进度：${learned.grandTotal ? (learned.total / learned.grandTotal * 100).toFixed(1) : '0.0'}%</p>
  </div>

  <div class="card">
    <div class="section-head">
      <h2>近 30 天打卡记录</h2>
      <span class="muted small">今日 ${today}${checkin.todayChecked ? ' ✅ 已打卡' : ' ⏳ 未打卡'}</span>
    </div>
    <div style="display:flex;flex-wrap:wrap;padding:8px 0">${calendarHtml}</div>
    <p class="muted small">学习时长自动计时（打开页面即开始），无需手动记录。如需补充可点击下方按钮。</p>
  </div>

  <div class="card">
    <div class="section-head">
      <h2>学习时长记录</h2>
      <button class="primary" onclick="addStudy()">手动补充时长</button>
    </div>
    ${sessions.length
      ? sessions.slice().reverse().slice(0, 60).map(x => `<div class="bar-row">
          <span>${esc(x.date)}${x.auto ? ' <span class="pill" style="font-size:10px;opacity:0.7">自动</span>' : ''}</span>
          <div class="bar"><span style="width:${Math.min(100, Number(x.minutes || 0) / 120 * 100)}%"></span></div>
          <b>${Number(x.minutes || 0)}m</b>
        </div>`).join('')
      : empty('暂无学习时长记录')}
  </div>`;
}

async function addStudy() {
  const n = Number(prompt('补充学习多少分钟？', '30'));
  if (!n || n < 1) return;
  const today = localDateStr();
  const todaySession = (db.study.sessions || []).find(s => String(s.date || '').slice(0, 10) === today);
  if (todaySession) {
    todaySession.minutes = Number(todaySession.minutes || 0) + n;
    if (todaySession.auto) todaySession.auto = false;
  } else {
    db.study.sessions.push({
      id: uid('session'),
      date: today,
      minutes: n
    });
  }
  await saveData('study', db.study);
  render();
  toast(`已补充 ${n} 分钟学习`);
}


// ============================================================
// Speech / 收藏（含自动记录已学）
// ============================================================
function speakText(t, lang) {
  try {
    const e = window.event;
    const btn = e?.target;
    if (btn && (view === 'part1' || view === 'part2')) {
      const article = btn.closest('article[data-question-id]');
      const details = btn.closest('details');
      if (article) {
        const qid = article.dataset.questionId;
        recordLearned(qid);

        const questionText = (article.querySelector('h3')?.textContent || '').trim().slice(0, 120);
        if (view === 'part1' && details?.dataset?.topicKey) {
          rememberPosition('part1', {
            topicKey: details.dataset.topicKey,
            questionId: qid,
            questionText
          });
        } else if (view === 'part2' && details?.dataset?.materialId) {
          rememberPosition('part2', {
            materialId: details.dataset.materialId,
            questionId: qid,
            questionText
          });
        }
      }
    }
  } catch (err) {
    // ignore
  }

  const s = { ...(db.settings.speech || {}) };
  if (lang) s.voice = lang;
  Speech.speak(t, s);
}

async function toggleFavorite(id, part, text = '') {
  if (!id) return toast('题目尚无稳定ID');
  const arr = db.predictions.items;
  const found = arr.find(x => x.question_id === id && x.part === part);
  if (found) { toast('该题已在预测收藏中'); return; }
  arr.push({
    id: uid('pred'), question_id: id, part,
    question_text: text,
    source: '题库收藏',
    prediction_date: localDateStr(),
    priority: '中', reason: '', note: ''
  });
  await saveData('predictions', db.predictions);
  toast('已加入预测收藏');
}

async function autoCheckin() {
  const today = localDateStr();
  const sessions = db.study.sessions || [];
  if (sessions.some(s => String(s.date || '').slice(0, 10) === today)) {
    return false;
  }
  sessions.push({ id: uid('session'), date: today, minutes: 0, auto: true });
  db.study.sessions = sessions;
  try {
    await saveData('study', db.study);
    return true;
  } catch (e) {
    console.warn('[autoCheckin] 保存失败:', e);
    return false;
  }
}


// ============================================================
// Settings 页面
// ============================================================
function settingsPage() {
  const s = db.settings.speech || {};
  const curVoice = s.voice || 'en-GB';
  const curEngine = s.engine || 'browser';

  return `<div class="card">
    <h2>语音设置</h2>
    <p class="muted small">静态版使用浏览器内置语音（SpeechSynthesis），无需后端。音质取决于设备系统语音库（macOS/iOS 最佳，Windows 中英各 1-2 个，Linux 需装 espeak 等）。</p>

    <div class="field">
      <label>语音引擎</label>
      <p class="muted small">仅支持浏览器语音合成</p>
      <input type="hidden" id="speechEngine" value="browser">
    </div>

    <div class="field">
      <label>语言 / 口音</label>
      <select id="speechVoice" onchange="saveSpeechSettings()">
        <option value="en-GB" ${curVoice === 'en-GB' ? 'selected' : ''}>英式英语（English UK）</option>
        <option value="en-US" ${curVoice === 'en-US' ? 'selected' : ''}>美式英语（English US）</option>
        <option value="en-AU" ${curVoice === 'en-AU' ? 'selected' : ''}>澳大利亚英语（English AU）</option>
        <option value="zh-CN" ${curVoice === 'zh-CN' ? 'selected' : ''}>普通话（zh-CN）</option>
        <option value="zh-HK" ${curVoice === 'zh-HK' ? 'selected' : ''}>粤语（香港 · zh-HK）</option>
      </select>
    </div>

    <div class="field">
      <label>语速：<span id="rateVal">${Number(s.rate ?? 1).toFixed(2)}</span></label>
      <input id="speechRate" type="range" min="0.65" max="1.25" step="0.05"
             value="${Number(s.rate ?? 1)}"
             oninput="document.getElementById('rateVal').textContent=this.value"
             onchange="saveSpeechSettings()">
    </div>

    <div class="field">
      <label>音量：<span id="volumeVal">${Math.round(Number(s.volume ?? 1) * 100)}%</span></label>
      <input id="speechVolume" type="range" min="0" max="1" step="0.05"
             value="${Number(s.volume ?? 1)}"
             oninput="document.getElementById('volumeVal').textContent=Math.round(this.value*100)+'%'"
             onchange="saveSpeechSettings()">
    </div>

    <div class="field">
      <label><input type="checkbox" id="autoSpeakOnJump"
        ${s.autoSpeakOnJump ? 'checked' : ''}
        onchange="saveSpeechSettings()"> 从预测页跳转到原题后自动朗读题目</label>
    </div>

    <div class="row">
      <button class="primary" onclick="testSpeech('en-GB')">试听英式</button>
      <button class="ghost" onclick="testSpeech('en-US')">试听美式</button>
      <button class="ghost" onclick="testSpeech('en-AU')">试听澳洲</button>
      <button class="ghost" onclick="testSpeech('zh-CN')">试听普通话</button>
      <button class="ghost" onclick="testSpeech('zh-HK')">试听粤语</button>
      <button class="ghost" onclick="Speech.stop()">停止朗读</button>
    </div>
  </div>

  <div class="card">
    <h2>数据管理</h2>
    <p class="muted small">
      题库来自 GitHub 仓库的 <code>data/*.json</code>（只读）。<br>
      学习记录（打卡、已学、收藏、考试、设置）保存在本机浏览器（localStorage）。<br>
      建议定期导出备份；换设备可导出后在新设备导入。
    </p>
    <div class="row">
      <button class="primary" onclick="manualBackup()">导出学习数据</button>
      <button class="ghost" onclick="exportAllData()">导出全部数据 JSON</button>
    </div>
    <p class="muted small" style="margin-top:10px">
      提示：不同设备（手机 / 平板 / 电脑）的 localStorage 是独立的，如需跨设备同步：
      在 A 设备点"导出学习数据" → 传到 B 设备 → 用下面的导入功能。
    </p>
    <div class="row">
      <button class="ghost" onclick="importUserDataClick()">导入学习数据</button>
    </div>
  </div>`;
}

// ★ 静态版:导入学习数据按钮
function importUserDataClick() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!confirm('即将覆盖本机学习记录（打卡/已学/收藏/考试/设置）。\n确定继续？')) return;
      if (typeof importUserData === 'function') {
        importUserData(data);
      } else {
        // 兜底
        const keys = ['predictions', 'study', 'exams', 'settings'];
        keys.forEach(k => {
          if (data[k]) localStorage.setItem('ielts_' + k, JSON.stringify(data[k]));
        });
      }
      toast('导入成功，即将刷新页面');
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      toast('导入失败：' + err.message);
    }
    e.target.value = '';
  };
  input.click();
}

async function saveSpeechSettings() {
  const s = db.settings.speech || {};
  s.engine = document.getElementById('speechEngine').value || 'browser';
  s.voice = document.getElementById('speechVoice').value;
  s.rate = Number(document.getElementById('speechRate').value);
  s.volume = Number(document.getElementById('speechVolume').value);
  // cacheEnabled/cacheLimit 在静态版无意义,但为了兼容表单保留
  const cacheEl = document.getElementById('cacheEnabled');
  if (cacheEl) s.cacheEnabled = cacheEl.checked;
  const limitEl = document.getElementById('cacheLimit');
  if (limitEl) s.cacheLimit = Math.max(20, Math.min(2000, Number(limitEl.value) || 300));
  const jumpEl = document.getElementById('autoSpeakOnJump');
  if (jumpEl) s.autoSpeakOnJump = jumpEl.checked;
  db.settings.speech = s;
  await saveData('settings', db.settings);
  Speech.configure(s);
  toast('语音设置已保存');
}

function testSpeech(lang) {
  const s = {
    ...(db.settings.speech || {}),
    voice: lang,
    engine: 'browser',
    rate: Number(document.getElementById('speechRate')?.value || 1),
    volume: Number(document.getElementById('speechVolume')?.value || 1)
  };
  const samples = {
    'en-GB': 'Hello, this is a British voice test.',
    'en-US': 'Hello, this is an American voice test.',
    'en-AU': "G'day, this is an Australian voice test.",
    'zh-CN': '你好，这是一段普通话测试。',
    'zh-HK': '你好，呢個係粵語測試。'
  };
  Speech.speak(samples[lang] || samples['en-GB'], s);
}

function refreshVoiceOptions() { /* 静态配置，函数名保留以兼容旧调用 */ }

async function refreshCacheStats() {
  // 静态版无缓存 —— 函数保留但只更新显示为 0
  try {
    const x = await Speech.cacheStats();
    const c = document.getElementById('cacheCount');
    const sz = document.getElementById('cacheSize');
    if (c) c.textContent = x.count;
    if (sz) sz.textContent = x.kb + ' KB';
  } catch (e) {
    console.warn('[refreshCacheStats]', e);
  }
}

async function clearSpeechCache() {
  if (!confirm('确定清空所有朗读缓存吗？')) return;
  await Speech.clearCache();
  await refreshCacheStats();
  toast('已清空（静态版无缓存）');
}

// ★ 静态版:manualBackup 改为导出用户数据到 JSON 文件
function manualBackup() {
  const data = (typeof exportUserData === 'function') ? exportUserData() : db;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'IELTS_user_backup_' + localDateStr() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已导出学习数据（可在另一设备导入）');
}

function exportAllData() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'IELTS_full_backup_' + localDateStr() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('已导出全部数据 JSON');
}

function jsq(s) {
  return JSON.stringify(String(s ?? ''))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/"/g, '&quot;');
}

// ★ 静态版:checkIntegrity 改为本地校验(不再依赖后端 /api/validate)
async function checkIntegrity() {
  const issues = [];
  const p1 = db.part1.items || [];
  const mats = db.mapping.materials || [];
  const p2s = db.mapping.p2_cards || [];
  const p3s = db.mapping.p3_questions || [];

  const matIds = new Set(mats.map(x => x.id));
  const p2Ids = new Set(p2s.map(x => x.id));

  const dup = arr => arr.length !== new Set(arr).size;
  if (dup(p1.map(x => x.id))) issues.push('Part 1 有重复 ID');
  if (dup(mats.map(x => x.id))) issues.push('素材 有重复 ID');
  if (dup(p2s.map(x => x.id))) issues.push('P2 有重复 ID');
  if (dup(p3s.map(x => x.id))) issues.push('P3 有重复 ID');

  p2s.forEach(c => {
    if (c.material_id && !matIds.has(c.material_id))
      issues.push(`P2 ${c.id} → 素材 ${c.material_id} 不存在`);
  });
  p3s.forEach(q => {
    if (q.p2_id && !p2Ids.has(q.p2_id))
      issues.push(`P3 ${q.id} → P2 ${q.p2_id} 不存在`);
  });

  document.getElementById('integrity').innerHTML =
    `<span class="pill ${issues.length ? 'warn' : 'good'}">${issues.length ? '发现 ' + issues.length + ' 个问题' : '✅ 检查通过'}</span>
     ${issues.slice(0, 5).map(esc).join('；') || '目前未发现关联错误'}<br>
     <span class="muted">静态版：Part 1 ${p1.length} / 素材 ${mats.length} / P2 ${p2s.length} / P3 ${p3s.length}</span>`;
}

init();