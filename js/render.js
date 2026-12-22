// ============================================================
// js/render.js —— 静态版
// 说明:
//   1. metric / empty 已在 storage.js 中定义(带 esc 转义,更安全)
//      本文件不再重复定义,避免覆盖
//   2. 本文件仅保留 questionCard —— 旧版渲染函数
//      ⚠️ 最新 app.js 已用 questionCardP1 / p2Card / p3Card 取代
//      如果确认无任何地方调用,可整份删除本文件 + index.html 里对应 <script>
// ============================================================

function questionCard(q, part) {
    const title = q.question_en || q.title || q.prompt || '（题目文本待导入）';
    const answer = q.answer_en || '';
    const answerZh = q.answer_zh || '';
    const sid = esc(q.id || '');
    const safePart = esc(part || 'Part 1');

    return `<article class="item">
    <div class="row between">
      <span class="pill">${safePart}${q.category ? ` · ${esc(q.category)}` : ''}${q.topic ? ` / ${esc(q.topic)}` : ''}</span>
      <div class="row">
        <button class="ghost" onclick="speakText(${jsq(title)})">朗读题目</button>
        <button class="ghost" onclick="togglePanel('p1qzh_${sid}')">显示/隐藏题目中文</button>
        <button class="ghost" onclick="speakText(${jsq(q.question_zh || '')},'zh-CN')">朗读题目中文</button>
        <button class="ghost" onclick="toggleFavorite(${jsq(q.id || '')},${jsq(part || 'Part 1')},${jsq(title)})">收藏</button>
      </div>
    </div>
    <h3 class="question">${esc(title)}</h3>
    <p id="p1qzh_${sid}" class="translation hidden">${esc(q.question_zh || '中文翻译待导入')}</p>
    <div class="row">
      <button class="ghost" onclick="speakText(${jsq(answer)})">朗读回答</button>
      <button class="ghost" onclick="togglePanel('p1anzh_${sid}')">显示/隐藏回答中文</button>
      <button class="ghost" onclick="speakText(${jsq(answerZh)},'zh-CN')">朗读中文回答</button>
    </div>
    <p class="answer">${esc(answer || '参考答案待导入')}</p>
    <p id="p1anzh_${sid}" class="translation hidden">${esc(answerZh || '回答中文翻译待导入')}</p>
    <p class="small muted">掌握度：${esc(q.mastery || '未设置')} · ID: ${esc(q.id || '待分配')}</p>
  </article>`;
}