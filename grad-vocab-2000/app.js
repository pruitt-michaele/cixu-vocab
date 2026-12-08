"use strict";

const words = (window.VOCAB_WORDS || []).map(([id, word, meaning]) => ({ id, word, meaning }));
const lookup = new Map(words.map(word => [word.id, word]));
const images = [
  ["hawk", "停在树枝上的猛禽"], ["boot", "一只系带登山鞋"], ["pearl", "深色布上的圆形宝石"],
  ["shell", "沙滩上的扇形硬壳"], ["pepper", "一小碟红色辣椒粉"], ["flock", "一群在天空中飞行的鸟"],
  ["tide", "正在涨潮的海岸"], ["gum", "拆开包装的粉色口香糖"], ["shelter", "林地里用来遮雨的帐篷"],
  ["scan", "用平板扫描仪读取一张纸"], ["gesture", "抬起的一只手"], ["plunge", "从跳台头朝下跃入水中"]
];
const photoByWord = new Map(images.map(([word, alt], index) => [word, { alt, index }]));
const modes = { cards: "翻卡背词", choice: "四选一", spell: "拼写练习", picture: "看图选义" };
const groups = Array.from({ length: 10 }, (_, i) => ({
  value: i + 1, from: i * 200 + 1, to: (i + 1) * 200
}));
const key = "cixu-grad-vocab-2000-v1";
const main = document.querySelector("#main");
const dialog = document.querySelector("#dialog");
const notice = document.querySelector("#status-message");
const cleanState = () => ({ words: {}, days: {}, starred: {}, goal: 50, voice: "en-US" });
const lists = { book: { query: "", group: "all", filter: "all", page: 0 }, wrong: { query: "", group: "all", filter: "all", page: 0 } };
let state = cleanState();
let session = null;
let noticeTimer;

const esc = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const dayKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const dateOffset = days => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const entry = word => state.words[word.id];
const wrongWords = () => words.filter(word => entry(word)?.wrong);
const dueWords = () => words.filter(word => entry(word)?.due <= dayKey()).sort((a, b) => entry(a).due.localeCompare(entry(b).due) || a.id - b.id);
const newWords = () => words.filter(word => !entry(word));
const today = () => state.days[dayKey()] || { fresh: 0, answers: 0 };
const readGoal = value => [20, 50, 100, 200].includes(Number(value)) ? Number(value) : 50;
const format = number => number.toLocaleString("zh-CN");
const ratio = (n, d) => Math.min(100, Math.round(100 * n / (d || 1)));
const listenButton = word => `<button type="button" class="icon-button" data-action="listen" data-id="${word.id}" aria-label="播放 ${esc(word.word)} 的发音" title="播放发音">◖))</button>`;
const favoriteButton = word => `<button type="button" class="icon-button favorite" data-action="favorite" data-id="${word.id}" aria-label="${state.starred[word.id] ? "取消收藏" : "收藏"} ${esc(word.word)}" aria-pressed="${Boolean(state.starred[word.id])}" title="收藏">${state.starred[word.id] ? "★" : "☆"}</button>`;
const progress = (value, label) => `<div class="track" role="progressbar" aria-label="${label}" aria-valuenow="${value}" aria-valuemin="0" aria-valuemax="100"><span style="width:${value}%"></span></div>`;

function normalizeState(value) {
  if (!value || typeof value !== "object" || !value.words || !value.days || !value.starred) throw new Error("Invalid progress");
  const next = cleanState();
  next.goal = readGoal(value.goal);
  next.voice = value.voice === "en-GB" ? "en-GB" : "en-US";
  for (const [id, item] of Object.entries(value.words)) {
    if (!lookup.has(Number(id)) || !item || !/^\d{4}-\d{2}-\d{2}$/.test(item.due)) continue;
    next.words[id] = {
      streak: Math.min(5, Math.max(0, Math.floor(Number(item.streak) || 0))),
      due: item.due,
      wrong: item.wrong === true
    };
  }
  for (const [date, day] of Object.entries(value.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day) continue;
    next.days[date] = {
      fresh: Math.min(words.length, Math.max(0, Math.floor(Number(day.fresh) || 0))),
      answers: Math.min(1000000, Math.max(0, Math.floor(Number(day.answers) || 0)))
    };
  }
  for (const [id, marked] of Object.entries(value.starred)) {
    if (marked === true && lookup.has(Number(id))) next.starred[id] = true;
  }
  return next;
}

function restore() {
  try {
    const saved = localStorage.getItem(key);
    if (saved) state = normalizeState(JSON.parse(saved));
    const probe = key + "-probe";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
  } catch {
    announce("当前浏览器可能无法保存学习记录，可以在设置里导出进度。");
  }
}

function save() {
  try { localStorage.setItem(key, JSON.stringify(state)); }
  catch { announce("当前浏览器无法保存记录，可以在设置里导出进度。"); }
  updateNav();
}

function announce(message) {
  clearTimeout(noticeTimer);
  notice.hidden = false;
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 3600);
}

function route() {
  const name = location.hash.slice(1);
  return ["home", "book", "wrong", "study"].includes(name) ? name : "home";
}

function updateNav() {
  const current = route();
  for (const link of document.querySelectorAll("[data-page]")) {
    if (link.dataset.page === (current === "study" ? "home" : current)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const number = wrongWords().length;
  const count = document.querySelector("#wrong-count");
  count.textContent = number;
  count.hidden = number === 0;
}

function go(where) {
  if (route() === where) render(true);
  else location.hash = where;
}

function render(scroll = false) {
  updateNav();
  if (!words.length) {
    main.innerHTML = '<article class="empty"><h1>词库暂时无法载入</h1><p>刷新页面后可以再试一次。</p></article>';
    return;
  }
  const page = route();
  if (page === "study" && !session) {
    go("home");
    return;
  }
  if (page === "home") main.innerHTML = home();
  else if (page === "study") main.innerHTML = study();
  else listPage(page);
  if (scroll) window.scrollTo(0, 0);
}

function home() {
  const learned = words.length - newWords().length;
  const due = dueWords().length;
  const fresh = today().fresh;
  const recent = Array.from({ length: 7 }, (_, i) => dateOffset(i - 6));
  const active = recent.filter(day => state.days[day]?.answers > 0).length;
  const sample = words[0];
  return `<section class="hero" aria-labelledby="home-title">
    <div class="hero-content">
      <h1 id="home-title">考研高频词</h1>
      <p>${format(words.length)} 张单词卡 · 选义、拼写与间隔复习</p>
      <div class="button-row">
        <button type="button" class="button primary" data-action="start" data-mode="cards">开始背词 <span aria-hidden="true">→</span></button>
        <a class="button outline" href="#book">浏览完整词库</a>
      </div>
    </div>
    <div class="hero-stage" aria-hidden="true"><div class="hero-card"><small>Vocabulary</small><strong>${esc(sample.word)}</strong><span>${esc(sample.meaning)}</span></div></div>
  </section>
  <section class="section" aria-labelledby="stats-title">
    <div class="section-head"><h2 id="stats-title">学习进度</h2><button type="button" class="button outline" data-action="settings">调整每日目标</button></div>
    <div class="metrics">
      <article class="metric"><div class="metric-label">今日新词</div><div class="metric-number">${fresh}<small>目标 ${state.goal}</small></div>${progress(ratio(fresh, state.goal), "今日新词目标")}</article>
      <article class="metric"><div class="metric-label">词库已学</div><div class="metric-number">${format(learned)}<small>共 ${format(words.length)}</small></div>${progress(ratio(learned, words.length), "词库学习进度")}</article>
      <article class="metric"><div class="metric-label">近七天打卡</div><div class="metric-number">${active}<small>天</small></div><div class="week" aria-label="最近七天打卡情况">${recent.map(day => `<span class="${state.days[day]?.answers ? "on" : ""}" title="${day}"></span>`).join("")}</div></article>
    </div>
  </section>
  <section class="section" aria-labelledby="practice-title">
    <div class="section-head"><h2 id="practice-title">专项练习</h2><a class="text-link" href="#wrong">查看错词本</a></div>
    <div class="shortcuts">
      <button type="button" class="shortcut" data-action="start" data-mode="choice"><span class="tile-icon" aria-hidden="true">A</span><strong>四选一</strong><small>看英文，选中文释义</small></button>
      <button type="button" class="shortcut" data-action="start" data-mode="spell"><span class="tile-icon" aria-hidden="true">abc</span><strong>拼写练习</strong><small>看中文，写英文</small></button>
      <button type="button" class="shortcut" data-action="start" data-mode="picture"><span class="tile-icon" aria-hidden="true">▧</span><strong>看图选义</strong><small>${images.length} 个配图词</small></button>
      <button type="button" class="shortcut" data-action="start" data-mode="cards" data-source="due"><span class="tile-icon" aria-hidden="true">↻</span><strong>到期复习</strong><small>${due} 词待复习</small></button>
    </div>
  </section>`;
}

function listPage(page) {
  const wrong = page === "wrong";
  const config = lists[page];
  main.innerHTML = `<div class="page-head"><div>
    <h1>${wrong ? "错词本" : "完整词库"}</h1>
    <p class="muted">${wrong ? `${wrongWords().length} 个待巩固的单词，答对后移出错词本。` : `按 PDF 原编号排列，共 ${format(words.length)} 条。`}</p>
    </div><button type="button" class="button primary" data-action="start" data-mode="${wrong ? "choice" : "cards"}" data-source="${wrong ? "wrong" : "group"}">练习${wrong ? "错词" : "当前列表"}</button>
  </div>
  <div class="filters">
    <input class="control" id="search" type="search" value="${esc(config.query)}" placeholder="搜英文、中文或编号" aria-label="搜英文、中文或编号" autocomplete="off" maxlength="80">
    <select class="control" id="group" aria-label="词表分组">
      <option value="all">全部分组</option>${groups.map(g => `<option value="${g.value}" ${String(g.value) === config.group ? "selected" : ""}>第 ${g.value} 组 · ${g.from}–${g.to}</option>`).join("")}
    </select>
    <select class="control" id="list-filter" aria-label="学习状态筛选">
      ${(wrong ? [["all","全部错词"],["star","已收藏"]] : [["all","全部单词"],["unseen","未学"],["seen","已学"],["star","已收藏"]]).map(([value,label]) => `<option value="${value}" ${value === config.filter ? "selected" : ""}>${label}</option>`).join("")}
    </select>
  </div>
  <div id="entries"></div>`;
  listEntries();
}

function filtered(page) {
  const config = lists[page];
  const query = config.query.trim().toLowerCase();
  const group = groups[Number(config.group) - 1];
  return (page === "wrong" ? wrongWords() : words).filter(word =>
    (!group || (word.id >= group.from && word.id <= group.to)) &&
    (!query || (word.word.includes(query) || word.meaning.includes(query) || String(word.id) === query)) &&
    (config.filter !== "star" || state.starred[word.id]) &&
    (config.filter !== "seen" || entry(word)) &&
    (config.filter !== "unseen" || !entry(word))
  );
}

function listEntries() {
  const page = route();
  const config = lists[page];
  const selected = filtered(page);
  const count = Math.max(1, Math.ceil(selected.length / 32));
  config.page = Math.max(0, Math.min(config.page, count - 1));
  const target = document.querySelector("#entries");
  if (!selected.length) {
    target.innerHTML = `<article class="empty"><h2>${page === "wrong" && !wrongWords().length ? "错词本是空的" : "没有匹配的单词"}</h2><p>${page === "wrong" && !wrongWords().length ? "翻卡选「不认识」或练习答错的词会出现在这里。" : "可以换个关键词或调整筛选。"}</p></article>`;
    return;
  }
  target.innerHTML = `<div class="list">
  ${selected.slice(config.page * 32, config.page * 32 + 32).map(word => `<div class="entry">
    <span class="entry-num">${word.id}</span><button type="button" class="word-link" data-action="entry" data-id="${word.id}">${esc(word.word)}</button>
    <span class="meaning">${esc(word.meaning)}</span>${listenButton(word)}${favoriteButton(word)}
  </div>`).join("")}</div>
  <div class="page-buttons">
    <button type="button" class="button outline" data-action="list-prev" ${config.page === 0 ? "disabled" : ""}>上一页</button>
    <span class="muted">第 ${config.page + 1} / ${count} 页 · ${selected.length} 条</span>
    <button type="button" class="button outline" data-action="list-next" ${config.page + 1 >= count ? "disabled" : ""}>下一页</button>
  </div>`;
}

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const other = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[other]] = [copy[other], copy[i]];
  }
  return copy;
}

function differentMeanings(left, right) {
  const meanings = word => word.meaning.split(/[，；、。]/).map(part => part.trim()).filter(Boolean);
  const remaining = new Set(meanings(left));
  return meanings(right).every(part => !remaining.has(part));
}

function choicesFor(word, mode) {
  const pool = mode === "picture"
    ? images.map(([name]) => words.find(item => item.word === name)).filter(Boolean)
    : words;
  const options = [word];
  for (const candidate of shuffled(pool)) {
    if (options.length === 4) break;
    if (options.every(item => item.word !== candidate.word && differentMeanings(item, candidate))) options.push(candidate);
  }
  return shuffled(options);
}

function start(mode, source, id) {
  let selection;
  if (source === "due") selection = dueWords();
  else if (source === "wrong") selection = filtered("wrong");
  else if (source === "group") selection = filtered("book");
  else if (source === "single") selection = [lookup.get(id)].filter(Boolean);
  else if (mode === "picture") selection = shuffled(images.map(([word]) => words.find(item => item.word === word)).filter(Boolean));
  else {
    const gap = Math.max(0, state.goal - today().fresh);
    selection = newWords().slice(0, gap);
    if (!selection.length) selection = dueWords();
    if (!selection.length && newWords().length) {
      selection = newWords().slice(0, 20);
      announce("今日新词目标已完成，继续加练 20 词。");
    }
    if (!selection.length) selection = wrongWords();
    if (!selection.length) selection = shuffled(words).slice(0, 20);
  }
  if (!selection.length) {
    announce(source === "due" ? "今天没有到期的复习词。" : "当前列表里没有可练习的词。");
    return;
  }
  const leaveTo = route() === "wrong" ? "wrong" : route() === "book" ? "book" : "home";
  const plan = selection.slice(0, mode === "cards" ? Math.max(state.goal, 20) : 20);
  session = { plan, mode, source, leaveTo, index: 0, revealed: false, answer: null, correct: 0, missed: [] };
  prepareWord();
  if (dialog.open) dialog.close();
  go("study");
}

function prepareWord() {
  const word = session.plan[session.index];
  session.revealed = false;
  session.answer = null;
  session.options = word && ["choice", "picture"].includes(session.mode) ? choicesFor(word, session.mode) : [];
}

function record(word, correct) {
  const previous = entry(word);
  const streak = correct ? Math.min(5, (previous?.streak || 0) + 1) : 0;
  const delay = [1, 1, 3, 7, 14, 30][streak];
  state.words[word.id] = { streak, due: dateOffset(delay), wrong: !correct };
  state.days[dayKey()] = { fresh: today().fresh + (previous ? 0 : 1), answers: today().answers + 1 };
  if (correct) session.correct += 1;
  else session.missed.push(word);
  save();
}

function next() {
  session.index += 1;
  prepareWord();
  render(true);
  document.querySelector(session.mode === "spell" && session.index < session.plan.length ? "#spelling-input" : "#study-title")?.focus({ preventScroll: true });
}

function answerWord(kind, input) {
  const word = session?.plan[session.index];
  if (!word || session.answer) return;
  const normalize = text => text.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
  const correct = kind === "known" || (kind === "pick" && Number(input) === word.id) ||
    (kind === "spell" && normalize(input) === normalize(word.word));
  session.answer = { correct, choice: kind === "pick" ? Number(input) : null, typed: kind === "spell" ? input : null };
  record(word, correct);
  if (kind === "known" || kind === "unknown") next();
  else {
    render();
    document.querySelector('[data-action="next"]')?.focus({ preventScroll: true });
  }
}

function optionMarkup(word, current, index) {
  const answer = session.answer;
  const photo = photoByWord.get(word.word);
  const letter = "ABCD"[index];
  const status = answer && word.id === current.id ? " correct" : answer?.choice === word.id ? " incorrect" : "";
  return `<button type="button" class="option${photo && session.mode === "picture" ? " picture-option" : ""}${status}" data-action="pick" data-id="${word.id}" ${answer ? "disabled" : ""}>
    <span class="option-key">${letter}</span>
    ${session.mode === "picture" ? `<img src="./pictures/${photo.index + 1}.webp" alt="${esc(photo.alt)}" decoding="async">` : esc(word.meaning)}
  </button>`;
}

function study() {
  const { plan, mode, index, revealed, answer, leaveTo, correct, missed } = session;
  if (index >= plan.length) return `<div class="study"><section class="completion">
    <h1 id="study-title" tabindex="-1">本轮练习完成</h1><p>${plan.length} 词 · ${mode === "cards" ? "认识" : "答对"} ${correct} 词${missed.length ? ` · ${missed.length} 词已记入错词本` : ""}</p>
    <div class="button-row"><a class="button primary" href="#${leaveTo}">返回${leaveTo === "home" ? "今日学习" : "词表"}</a>${missed.length ? '<button type="button" class="button outline" data-action="retry">重练本轮错词</button>' : ""}</div>
  </section></div>`;
  const word = plan[index];
  const spelling = mode === "spell";
  const message = answer ? `<div class="feedback ${answer.correct ? "pass" : "miss"}" role="status">${answer.correct ? "答对了" : "正确答案"} · <b>${esc(word.word)}</b>　${esc(word.meaning)}</div>` : "";
  const controls = revealed ? `<div class="study-actions">
    <button type="button" class="button outline" data-action="unknown">不认识</button><button type="button" class="button primary" data-action="known">认识</button>
    </div>` : `<div class="study-actions"><button type="button" class="button primary one" data-action="reveal">显示释义</button></div>`;
  return `<section class="study" aria-labelledby="study-title">
    <div class="study-head"><div><h1 id="study-title" tabindex="-1">${modes[mode]}</h1><span class="muted">${index + 1} / ${plan.length}${mode === "picture" ? " · 选出与单词对应的图片" : ""}</span></div><a class="button outline" href="#${leaveTo}">退出练习</a></div>
    ${progress(ratio(index, plan.length), "本轮进度")}
    <div class="flash">
      <div class="flash-main">
        ${spelling ? `<p class="prompt-note">根据释义写英文</p><h2 class="meaning">${esc(word.meaning)}</h2>` : `<h2 class="word">${esc(word.word)}</h2>`}
        <div class="button-row">${!spelling || answer ? listenButton(word) : ""}${favoriteButton(word)}</div>
        ${mode === "cards" && revealed ? `<p class="revealed" aria-live="polite">${esc(word.meaning)}</p>` : ""}
      </div>
      ${mode === "cards" ? "" : spelling
        ? `<form class="spelling" id="spelling"><input id="spelling-input" class="control" type="text" placeholder="输入单词" aria-label="输入英文单词" autocapitalize="none" spellcheck="false" autocomplete="off" maxlength="80" required ${answer ? `disabled value="${esc(answer.typed)}"` : ""}><button type="submit" class="button primary" ${answer ? "disabled" : ""}>提交</button></form><div class="spelling-result">${message}</div>`
        : `<div class="options">${session.options.map((option, i) => optionMarkup(option, word, i)).join("")}</div>${message}`}
    </div>
    ${mode === "cards" ? controls : answer ? '<div class="study-actions"><button type="button" class="button primary one" data-action="next">继续 →</button></div>' : ""}
  </section>`;
}

function play(word) {
  if (!word) return;
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    announce("当前浏览器不支持英语发音。");
    return;
  }
  const speech = new SpeechSynthesisUtterance(word.word);
  speech.lang = state.voice;
  speech.rate = 0.85;
  const voices = speechSynthesis.getVoices();
  const exact = voices.find(voice => voice.lang.replace("_", "-").toLowerCase() === state.voice.toLowerCase() && voice.localService);
  const english = voices.find(voice => voice.lang.toLowerCase().startsWith("en") && voice.localService);
  if (exact || english) speech.voice = exact || english;
  speech.onerror = event => {
    if (!["interrupted", "canceled"].includes(event.error)) announce("设备没有可用的英语语音，可检查系统朗读设置。");
  };
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
}

function settings() {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">学习设置</h2><button type="button" class="icon-button" data-action="close" aria-label="关闭">×</button></div>
  <div class="dialog-row"><label for="goal">每日新词目标</label>
    <select id="goal" class="control">${[20,50,100,200].map(goal => `<option value="${goal}" ${goal === state.goal ? "selected" : ""}>${goal} 词</option>`).join("")}</select></div>
  <div class="dialog-row"><label for="voice">朗读口音</label><select id="voice" class="control"><option value="en-US" ${state.voice === "en-US" ? "selected" : ""}>美式英语</option><option value="en-GB" ${state.voice === "en-GB" ? "selected" : ""}>英式英语</option></select></div>
  <p class="dialog-row muted">学习记录保存在当前浏览器。换设备时可以先导出，再导入备份。</p>
  <div class="button-row"><button type="button" class="button outline" data-action="export">导出进度</button><button type="button" class="button outline" data-action="import">导入进度</button><input type="file" id="backup" accept=".json,application/json" hidden></div>`;
  if (!dialog.open) dialog.showModal();
}

function exportState() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ format: key, state }, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `cixu-vocab-${dayKey()}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importState(file) {
  try {
    if (file.size > 2000000) throw new Error("File too large");
    const backup = JSON.parse(await file.text());
    if (backup.format !== key) throw new Error("Unknown backup");
    const imported = normalizeState(backup.state);
    if (!window.confirm("用这份备份替换当前浏览器中的学习记录？")) return;
    state = imported;
    save();
    settings();
    render();
    announce("学习进度已导入。");
  } catch {
    announce("无法读取这份备份，请选择从本工作台导出的 JSON 文件。");
  }
}

function showEntry(word) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(word.word)}</h2><button type="button" class="icon-button" data-action="close" aria-label="关闭">×</button></div>
  <p class="word-definition">${esc(word.meaning)}</p><div class="button-row">${listenButton(word)}${favoriteButton(word)}
  <button type="button" class="button secondary" data-action="start" data-mode="cards" data-source="single" data-id="${word.id}">练习这个词</button></div>`;
  dialog.showModal();
}

document.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, mode, source } = button.dataset;
  const id = Number(button.dataset.id);
  const word = lookup.get(id);
  switch (action) {
    case "start": start(mode, source, id); break;
    case "settings": settings(); break;
    case "close": dialog.close(); break;
    case "listen": play(word); break;
    case "entry": if (word) showEntry(word); break;
    case "favorite":
      if (!word) break;
      if (state.starred[id]) delete state.starred[id];
      else state.starred[id] = true;
      save();
      if (lists[route()]?.filter === "star" && !state.starred[id]) listEntries();
      for (const old of document.querySelectorAll(`button.favorite[data-id="${id}"]`)) {
        old.setAttribute("aria-pressed", String(Boolean(state.starred[id])));
        old.setAttribute("aria-label", `${state.starred[id] ? "取消收藏" : "收藏"} ${word.word}`);
        old.textContent = state.starred[id] ? "★" : "☆";
      }
      break;
    case "list-prev":
    case "list-next": lists[route()].page += action === "list-prev" ? -1 : 1; listEntries(); break;
    case "reveal": session.revealed = true; render(); document.querySelector('[data-action="unknown"]')?.focus(); break;
    case "known":
    case "unknown": answerWord(action); break;
    case "pick": answerWord("pick", id); break;
    case "next": next(); break;
    case "retry": {
      const { mode: previousMode, missed, leaveTo } = session;
      session = { plan: [...missed], mode: previousMode, leaveTo, index: 0, correct: 0, missed: [] };
      prepareWord();
      render(true);
      break;
    }
    case "export": exportState(); break;
    case "import": document.querySelector("#backup").click(); break;
  }
});

document.addEventListener("input", event => {
  if (event.target.id !== "search") return;
  const config = lists[route()];
  config.query = event.target.value;
  config.page = 0;
  listEntries();
});

document.addEventListener("change", event => {
  const { id, value } = event.target;
  if (id === "goal" || id === "voice") {
    state[id] = id === "goal" ? readGoal(value) : (value === "en-GB" ? "en-GB" : "en-US");
    save();
    if (route() === "home") render();
  } else if (id === "group" || id === "list-filter") {
    const config = lists[route()];
    config[id === "group" ? "group" : "filter"] = value;
    config.page = 0;
    listEntries();
  } else if (id === "backup" && event.target.files[0]) {
    importState(event.target.files[0]);
    event.target.value = "";
  }
});

document.addEventListener("submit", event => {
  if (event.target.id !== "spelling") return;
  event.preventDefault();
  const value = document.querySelector("#spelling-input").value.trim();
  if (value) answerWord("spell", value);
});

window.addEventListener("hashchange", () => render(true));
restore();
render();
