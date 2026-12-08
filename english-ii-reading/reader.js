'use strict';

const articles = window.READER_ARTICLES;
const get = (id) => document.getElementById(id);
const LETTERS = 'ABCD';
const storageKey = 'coral-english-ii-reading-v1';
const chapterPattern = /^#text-(\d+)$/;
const reader = get('reader');
const sidebar = get('sidebar');
const catalog = get('catalog');
const quiz = get('quiz');
const audio = get('audio');
const speed = get('speed');
const questions = get('questions');
const submit = get('submit');
const redo = get('redo');
const score = get('score');
const passage = get('passage');
const search = get('search');
const audioStatus = get('audio-status');
const knownTypes = {
  Detail: '细节理解', Vocabulary: '语境词义', Inference: '推理判断',
  Purpose: '写作目的', 'Main idea': '主旨概括', Attitude: '观点态度',
};

function readStorage() {
  try {
    const item = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return item && typeof item === 'object' ? item : {};
  } catch {
    return {};
  }
}

const stored = readStorage();
const state = {
  current: 0,
  translate: stored.translate !== false,
  progress: stored.progress && typeof stored.progress === 'object' ? stored.progress : {},
  rate: Array.from(speed.options).some((choice) => choice.value === stored.rate) ? stored.rate : '1',
};
let rows = [];
let playingRow = null;
let pendingSeek = null;

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      id: articles[state.current].id, translate: state.translate, progress: state.progress, rate: state.rate,
    }));
  } catch {
    // Private browsing and external file viewers can restrict local storage.
  }
}

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function activeArticle() {
  return articles[state.current];
}

function record() {
  const id = activeArticle().id;
  if (!state.progress[id]) state.progress[id] = { choices: Array(5).fill(null), submitted: false };
  return state.progress[id];
}

function displayDirectory(keepPosition = true) {
  const previousScroll = catalog.scrollTop;
  const term = search.value.trim().toLowerCase();
  const entries = [];
  for (const [index, item] of articles.entries()) {
    if (term && !`${index + 1} ${item.id} ${item.title} ${item.titleZh}`.toLowerCase().includes(term)) continue;
    const link = el('button', 'entry');
    link.type = 'button';
    link.dataset.index = index;
    if (index === state.current) link.setAttribute('aria-current', 'page');
    const en = el('span', 'entry-en', item.title);
    en.lang = 'en';
    link.append(el('span', 'entry-no', String(index + 1).padStart(2, '0')),
      makeEntryTitles(en, item.titleZh));
    if (state.progress[item.id]?.submitted) link.append(el('span', 'done', '已练'));
    entries.push(link);
  }
  catalog.replaceChildren(...entries);
  if (!entries.length) catalog.append(el('p', 'entry-zh', '没有找到匹配的文章'));
  catalog.scrollTop = keepPosition ? previousScroll : 0;
  get('catalog-count').textContent = term ? `${entries.length} / ${articles.length} 篇` : `${articles.length} 篇`;
  get('overall').textContent = `已完成 ${articles.filter((a) => state.progress[a.id]?.submitted).length} / ${articles.length} 篇练习`;
}

function makeEntryTitles(english, chinese) {
  const title = el('span');
  title.append(english, el('span', 'entry-zh', chinese));
  return title;
}

function setDrawer(open, focusToggle = false) {
  sidebar.classList.toggle('open', open);
  get('shade').hidden = !open;
  get('menu').setAttribute('aria-expanded', String(open));
  if (open) {
    revealCurrent();
    sidebar.querySelector('[aria-current]')?.focus({ preventScroll: true });
  } else if (focusToggle) {
    get('menu').focus();
  }
}

function revealCurrent() {
  const current = catalog.querySelector('[aria-current]');
  if (!current) return;
  const navBox = catalog.getBoundingClientRect();
  const itemBox = current.getBoundingClientRect();
  if (itemBox.top < navBox.top || itemBox.bottom > navBox.bottom) {
    catalog.scrollTop += itemBox.top - navBox.top - 20;
  }
}

function updateTranslation() {
  reader.classList.toggle('single', !state.translate);
  get('translate').textContent = state.translate ? '隐藏译文' : '显示译文';
  get('translate').setAttribute('aria-pressed', String(state.translate));
}

function setText(id, value) {
  const node = get(id);
  node.textContent = value || '';
  node.hidden = !value;
}

function renderPassage(item) {
  const paragraphs = [];
  rows = [];
  playingRow = null;
  const repeated = new Map();
  for (const p of item.paragraphs) {
    const counter = (repeated.get(p.number) || 0) + 1;
    repeated.set(p.number, counter);
    const block = el('section', 'paragraph');
    block.id = `p-${p.number}${counter === 1 ? '' : '-' + counter}`;
    const header = el('div', 'paragraph-header');
    const label = `P${p.number}${counter === 1 ? '' : ' · 续'}`;
    const play = el('button', 'para-play', '播放本段');
    play.type = 'button';
    play.setAttribute('aria-label', `播放 ${label}`);
    play.addEventListener('click', () => playFrom(p.pairs[0][2]));
    header.append(el('span', 'para-label', label), play);
    block.append(header);
    for (const [en, zh, time] of p.pairs) {
      const pair = el('div', 'pair');
      const enNode = el('div', 'en', en);
      enNode.lang = 'en';
      pair.append(enNode, el('div', 'zh', zh));
      block.append(pair);
      rows.push({ node: pair, time });
    }
    paragraphs.push(block);
  }
  passage.replaceChildren(...paragraphs);
}

function playFrom(time) {
  audioStatus.hidden = true;
  pendingSeek = null;
  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
    audio.currentTime = time;
  } else {
    pendingSeek = time;
  }
  audio.play().catch(() => {
    audioStatus.textContent = '音频暂时无法播放。可以使用播放器的播放键重试。';
    audioStatus.hidden = false;
  });
}

function highlightCurrent() {
  let active = null;
  if (!audio.paused && !audio.ended) {
    for (const row of rows) {
      if (row.time > audio.currentTime + .03) break;
      active = row.node;
    }
  }
  if (active === playingRow) return;
  playingRow?.classList.remove('playing');
  active?.classList.add('playing');
  playingRow = active;
}

function renderQuiz(item) {
  const result = record();
  const fields = item.quiz.map((question, index) => {
    const group = el('fieldset', 'question');
    const legend = el('legend', '', `${index + 1}. ${question.stem}`);
    legend.lang = 'en';
    group.append(legend);
    for (const [option, text] of question.options.entries()) {
      const label = el('label', 'option');
      label.lang = 'en';
      const choice = el('input');
      choice.type = 'radio';
      choice.name = `question-${index}`;
      choice.value = option;
      choice.checked = result.choices[index] === option;
      choice.disabled = result.submitted;
      const wording = el('span', '', `${LETTERS[option]}.  ${text}`);
      label.append(choice, wording);
      if (choice.checked) label.classList.add('selected');
      if (result.submitted && option === question.answer) {
        label.classList.add('correct');
        wording.append(el('span', 'done', ' ✓'));
      }
      if (result.submitted && choice.checked && option !== question.answer) {
        label.classList.add('wrong');
        wording.append(el('span', 'done', ' ✗'));
      }
      choice.addEventListener('change', () => {
        result.choices[index] = option;
        group.querySelector('.selected')?.classList.remove('selected');
        label.classList.add('selected');
        save();
        setQuizStatus();
      });
      group.append(label);
    }
    if (result.submitted) {
      const explanation = el('div', 'explanation');
      explanation.append(el('strong', '', `答案 ${LETTERS[question.answer]} · ${knownTypes[question.type] || question.type}　`),
        document.createTextNode(question.note));
      for (const paragraph of question.p) {
        const evidence = el('a', 'evidence', `定位 P${paragraph}`);
        evidence.href = `#p-${paragraph}`;
        evidence.addEventListener('click', (event) => {
          event.preventDefault();
          get(`p-${paragraph}`)?.scrollIntoView({ block: 'start' });
        });
        explanation.append(evidence);
      }
      group.append(explanation);
    }
    return group;
  });
  questions.replaceChildren(...fields);
  submit.hidden = result.submitted;
  redo.hidden = !result.submitted;
  setQuizStatus();
}

function setQuizStatus() {
  const result = record();
  if (result.submitted) {
    const correct = activeArticle().quiz.reduce((sum, question, i) => sum + Number(question.answer === result.choices[i]), 0);
    score.textContent = `答对 ${correct} / 5 题 · 得分 ${correct * 2} / 10`;
  } else {
    score.textContent = `已作答 ${result.choices.filter(Number.isInteger).length} / 5`;
  }
}

function openArticle(index, options = {}) {
  if (index < 0 || index >= articles.length) return;
  const { move = true, historyEntry = false } = options;
  state.current = index;
  const item = activeArticle();
  if (historyEntry) history.pushState(null, '', `#text-${item.id}`);
  get('position').textContent = `第 ${index + 1} / ${articles.length} 篇`;
  setText('title', item.title);
  setText('title-zh', item.titleZh);
  setText('subtitle', item.subtitle);
  setText('subtitle-zh', item.subtitleZh);
  const pages = item.page === item.endPage ? `${item.page}` : `${item.page}–${item.endPage}`;
  setText('source', [
    item.publication, `PDF 第 ${pages} 页`, `原篇目 ${item.id}`,
    item.id === 6 ? '原 PDF 省略第 3 段' : '',
  ].filter(Boolean).join(' · '));
  get('prev').disabled = index === 0;
  get('next').disabled = index === articles.length - 1;
  get('next-bottom').hidden = index === articles.length - 1;
  audioStatus.hidden = true;
  pendingSeek = null;
  audio.src = `audio/${item.id}.mp3`;
  audio.playbackRate = Number(state.rate);
  speed.value = state.rate;
  renderPassage(item);
  renderQuiz(item);
  updateTranslation();
  displayDirectory();
  revealCurrent();
  save();
  if (move) {
    window.scrollTo(0, 0);
    reader.focus({ preventScroll: true });
  }
}

function indexFromHash() {
  const ordinal = Number(location.hash.match(chapterPattern)?.[1]);
  return articles.findIndex((article) => article.id === ordinal);
}

catalog.addEventListener('click', (event) => {
  const entry = event.target.closest('button[data-index]');
  if (!entry) return;
  openArticle(Number(entry.dataset.index), { historyEntry: true });
  setDrawer(false);
});
search.addEventListener('input', () => displayDirectory(false));
get('menu').addEventListener('click', () => setDrawer(!sidebar.classList.contains('open'), true));
get('shade').addEventListener('click', () => setDrawer(false, true));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar.classList.contains('open')) setDrawer(false, true);
});
get('prev').addEventListener('click', () => openArticle(state.current - 1, { historyEntry: true }));
get('next').addEventListener('click', () => openArticle(state.current + 1, { historyEntry: true }));
get('next-bottom').addEventListener('click', () => openArticle(state.current + 1, { historyEntry: true }));
get('translate').addEventListener('click', () => {
  state.translate = !state.translate;
  updateTranslation();
  save();
});
speed.addEventListener('change', () => {
  state.rate = speed.value;
  audio.playbackRate = Number(state.rate);
  save();
});
audio.addEventListener('loadedmetadata', () => {
  audio.playbackRate = Number(state.rate);
  if (pendingSeek !== null) {
    audio.currentTime = pendingSeek;
    pendingSeek = null;
  }
});
for (const event of ['timeupdate', 'play', 'pause', 'ended', 'seeked']) audio.addEventListener(event, highlightCurrent);
audio.addEventListener('error', () => {
  audioStatus.textContent = '未能载入朗读音频。请刷新后重试。';
  audioStatus.hidden = false;
});
get('quiz-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const result = record();
  if (result.submitted) return;
  const nextOpen = result.choices.findIndex((choice) => !Number.isInteger(choice));
  if (nextOpen >= 0) {
    score.textContent = `还有 ${result.choices.filter((choice) => !Number.isInteger(choice)).length} 道题未作答。`;
    questions.children[nextOpen].querySelector('input').focus();
    return;
  }
  result.submitted = true;
  save();
  renderQuiz(activeArticle());
  displayDirectory();
  redo.focus({ preventScroll: true });
});
redo.addEventListener('click', () => {
  delete state.progress[activeArticle().id];
  save();
  renderQuiz(activeArticle());
  displayDirectory();
  quiz.scrollIntoView();
  questions.querySelector('input').focus({ preventScroll: true });
});
window.addEventListener('popstate', () => {
  const index = indexFromHash();
  if (index >= 0 && index !== state.current) openArticle(index);
});
const startIndex = indexFromHash();
const lastIndex = articles.findIndex((item) => item.id === stored.id);
openArticle(startIndex >= 0 ? startIndex : Math.max(lastIndex, 0), { move: false });
