import { questions } from './questions.js';
import { learningChapters } from './learning.js';

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Constants & Metadata                                                      */
/* ═══════════════════════════════════════════════════════════════════════════ */

const CATEGORIES = [
  { id: 1, name: 'Demokratie und Föderalismus', icon: '🏛️' },
  { id: 2, name: 'Sozialstaat und Zivilgesellschaft', icon: '🤝' },
  { id: 3, name: 'Geschichte', icon: '📜' },
  { id: 4, name: 'Geografie', icon: '🏔️' },
  { id: 5, name: 'Kultur und Alltagskultur', icon: '🎭' },
];

const CATEGORY_CHAPTER_MAP = {
  1: [2, 3],
  2: [4, 5, 10],
  3: [1],
  4: [7, 8],
  5: [6, 9],
};

const EINSTUFUNG_PER_CAT = 5;
const EINSTUFUNG_TOTAL = EINSTUFUNG_PER_CAT * CATEGORIES.length;
const PRUEFUNG_PER_CAT = 10;
const PRUEFUNG_TOTAL = PRUEFUNG_PER_CAT * CATEGORIES.length;
const STORAGE_KEY = 'gkt-zh-progress';
const SESSION_KEY = 'gkt-zh-quiz-session';
const OPTION_KEYS = ['a', 'b', 'c', 'd'];
const WEAK_THRESHOLD = 60;

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  State                                                                     */
/* ═══════════════════════════════════════════════════════════════════════════ */

function freshState() {
  return {
    einstufung: null,
    answered: {},
    pruefungBest: null,
  };
}

let state = freshState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state = { ...freshState(), ...JSON.parse(raw) };
      migrateAnswered();
    }
  } catch { /* corrupt — start fresh */ }
}

function migrateAnswered() {
  const a = state.answered;
  for (const id of Object.keys(a)) {
    if (typeof a[id] === 'boolean') {
      a[id] = a[id]
        ? { correct: 1, total: 1, streak: 1 }
        : { correct: 0, total: 1, streak: 0 };
    }
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* quota exceeded — ignore */ }
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Utilities                                                                 */
/* ═══════════════════════════════════════════════════════════════════════════ */

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function byCategory(catId) {
  return questions.filter(q => q.categoryId === catId);
}

function pickRandom(arr, n) {
  return shuffle(arr).slice(0, n);
}

function el(id) {
  return document.getElementById(id);
}

function show(element) {
  if (typeof element === 'string') element = el(element);
  element.hidden = false;
}

function hide(element) {
  if (typeof element === 'string') element = el(element);
  element.hidden = true;
}

function pct(n, total) {
  return total === 0 ? 0 : Math.round((n / total) * 100);
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Quiz Session Persistence                                                  */
/* ═══════════════════════════════════════════════════════════════════════════ */

function onFinishForPrefix(prefix) {
  switch (prefix) {
    case 'einstufung': return finishEinstufung;
    case 'ueben': return finishUeben;
    case 'pruefung': return finishPruefung;
    default: return () => {};
  }
}

function saveQuizSession() {
  if (!activeQuiz) { clearQuizSession(); return; }
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      questionIds: activeQuiz.questions.map(q => q.id),
      index: activeQuiz.index,
      results: activeQuiz.results,
      prefix: activeQuiz.prefix,
      catId: activeQuiz.catId,
      showFeedback: activeQuiz.showFeedback,
      answeredKey: activeQuiz._answeredKey ?? null,
    }));
  } catch { /* quota exceeded */ }
}

function clearQuizSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}

function restoreQuizSession() {
  let raw;
  try { raw = localStorage.getItem(SESSION_KEY); } catch { return false; }
  if (!raw) return false;

  try {
    const data = JSON.parse(raw);
    const qMap = new Map(questions.map(q => [q.id, q]));
    const restored = data.questionIds.map(id => qMap.get(id)).filter(Boolean);

    if (restored.length !== data.questionIds.length) {
      clearQuizSession();
      return false;
    }

    activeQuiz = {
      questions: restored,
      index: data.index,
      results: data.results,
      prefix: data.prefix,
      catId: data.catId ?? null,
      showFeedback: data.showFeedback ?? true,
      onFinish: onFinishForPrefix(data.prefix),
      _answeredKey: data.answeredKey,
    };
    return true;
  } catch {
    clearQuizSession();
    return false;
  }
}

function replayAnswerVisuals(selectedKey) {
  const q = activeQuiz;
  const question = q.questions[q.index];
  const prefix = q.prefix;
  const isCorrect = selectedKey === question.correct;

  const optionsEl = el(`${prefix}-options`);
  const buttons = optionsEl.querySelectorAll('.option');
  buttons.forEach(btn => {
    btn.disabled = true;
    btn.style.pointerEvents = 'none';
    const key = btn.querySelector('.option__key').textContent.toLowerCase();

    if (q.showFeedback) {
      if (key === question.correct) btn.classList.add('option--correct');
      else if (key === selectedKey && !isCorrect) btn.classList.add('option--wrong');
    } else {
      if (key === selectedKey) btn.classList.add('option--selected');
    }
  });

  if (q.showFeedback) {
    const feedbackEl = el(`${prefix}-feedback`);
    show(feedbackEl);
    feedbackEl.className = isCorrect ? 'feedback feedback--ok' : 'feedback feedback--err';
    if (isCorrect) {
      feedbackEl.innerHTML = '<strong>✓ Richtig!</strong>';
    } else {
      const correctText = question.options[question.correct];
      feedbackEl.innerHTML = `<strong>✗ Falsch.</strong> Richtige Antwort: <strong>${question.correct.toUpperCase()}</strong> — ${correctText}`;
    }
  }

  show(`${prefix}-actions`);
  if (q.index + 1 >= q.questions.length) {
    el(`${prefix}-next`).textContent = 'Ergebnis anzeigen';
  }
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Router                                                                    */
/* ═══════════════════════════════════════════════════════════════════════════ */

const VIEWS = ['start', 'einstufung', 'lernen', 'ueben', 'pruefung', 'ergebnis'];

let currentView = null;

function navigate(view) {
  if (!VIEWS.includes(view)) view = 'start';

  if ((view === 'einstufung' || view === 'pruefung') && !activeQuiz) {
    view = 'start';
    location.replace('#start');
  }
  if (view === 'ergebnis' && !hasErgebnis) {
    view = 'start';
    location.replace('#start');
  }

  VIEWS.forEach(v => {
    const section = el(`view-${v}`);
    if (v === view) {
      show(section);
      section.classList.remove('view-enter');
      void section.offsetWidth;
      section.classList.add('view-enter');
    } else {
      hide(section);
    }
  });
  currentView = view;
  window.scrollTo({ top: 0, behavior: 'smooth' });

  const resetBtn = el('reset-btn');
  resetBtn.hidden = view !== 'start' || (!state.einstufung && Object.keys(state.answered).length === 0);

  if (view !== 'ergebnis') hasErgebnis = false;

  if (view === 'start') renderStartProgress();
  if (view === 'lernen') renderLernen();
  if (view === 'ueben') {
    renderUebenSelect();
  }
}

function hashRoute() {
  const hash = location.hash.replace('#', '') || 'start';
  navigate(hash);
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Start View — Progress Summary                                            */
/* ═══════════════════════════════════════════════════════════════════════════ */

function renderStartProgress() {
  const wrap = el('start-progress');
  const hasProgress = state.einstufung || Object.keys(state.answered).length > 0 || state.pruefungBest !== null;
  if (!hasProgress) { hide(wrap); return; }
  show(wrap);

  let html = '<h3 style="margin:0 0 .5rem">Dein Fortschritt</h3>';

  if (state.einstufung) {
    const scores = state.einstufung;
    html += '<div class="stat-grid" style="margin-bottom:1rem">';
    CATEGORIES.forEach(cat => {
      const s = scores[cat.id] ?? { correct: 0, total: EINSTUFUNG_PER_CAT };
      const p = pct(s.correct, s.total);
      html += `
        <div class="stat" data-category="${cat.id}">
          <span class="stat__label">${cat.icon} ${cat.name}</span>
          <span class="stat__value">${p} %</span>
        </div>`;
    });
    html += '</div>';
  }

  const answeredEntries = Object.values(state.answered);
  const totalAnswered = answeredEntries.length;
  if (totalAnswered > 0) {
    const totalMastered = answeredEntries.filter(r => r.streak >= MASTERY_STREAK).length;
    html += `<p class="text-muted" style="font-size:.9rem">Übungsmodus: ${totalAnswered} / ${questions.length} Fragen beantwortet · ${totalMastered} gemeistert</p>`;
  }

  if (state.pruefungBest !== null) {
    html += `<p class="text-muted" style="font-size:.9rem">Beste Prüfungssimulation: ${state.pruefungBest} %</p>`;
  }

  wrap.innerHTML = html;
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Quiz Engine (shared by Einstufung, Üben, Prüfung)                        */
/* ═══════════════════════════════════════════════════════════════════════════ */

let activeQuiz = null;
let hasErgebnis = false;

function startQuiz(cfg) {
  activeQuiz = {
    questions: cfg.questions,
    index: 0,
    results: {},
    prefix: cfg.prefix,
    catId: cfg.catId ?? null,
    onFinish: cfg.onFinish,
    showFeedback: cfg.showFeedback ?? true,
    _answeredKey: null,
  };
  CATEGORIES.forEach(c => { activeQuiz.results[c.id] = { correct: 0, total: 0 }; });
  saveQuizSession();
  renderQuizQuestion();
}

function uebenQuizScoreTotals(q) {
  let correct = 0;
  let answered = 0;
  CATEGORIES.forEach(c => {
    correct += q.results[c.id].correct;
    answered += q.results[c.id].total;
  });
  return { correct, answered };
}

function updateUebenScoreText(q) {
  const scoreEl = el('ueben-score-text');
  if (!scoreEl || !q || q.prefix !== 'ueben') return;
  const { correct, answered } = uebenQuizScoreTotals(q);
  scoreEl.textContent = `${correct} / ${answered} richtig`;
}

function renderQuizQuestion() {
  const q = activeQuiz;
  const question = q.questions[q.index];
  const prefix = q.prefix;
  const total = q.questions.length;
  const catId = question.categoryId;

  const progressText = el(`${prefix}-progress-text`);
  const progressFill = el(`${prefix}-progress-fill`);
  const questionEl = el(`${prefix}-question`);
  const optionsEl = el(`${prefix}-options`);
  const feedbackEl = el(`${prefix}-feedback`);
  const actionsEl = el(`${prefix}-actions`);

  if (progressText) progressText.textContent = `Frage ${q.index + 1} / ${total}`;
  if (progressFill) progressFill.style.width = `${pct(q.index, total)}%`;
  if (prefix === 'ueben') updateUebenScoreText(q);

  const badge = el(`${prefix}-badge`);
  if (badge) {
    badge.className = `badge badge--${catId}`;
    const cat = CATEGORIES.find(c => c.id === catId);
    badge.textContent = cat ? cat.name : '';
  }

  if (prefix === 'pruefung') updatePruefungMulti();

  questionEl.innerHTML = '';
  questionEl.textContent = question.question;
  if (question.image) {
    const img = document.createElement('img');
    img.src = question.image;
    img.alt = question.question;
    img.className = 'question-image';
    questionEl.appendChild(img);
  }
  hide(feedbackEl);
  hide(actionsEl);

  const nextBtn = el(`${prefix}-next`);
  if (nextBtn) nextBtn.textContent = 'Nächste Frage';

  const hasOptionImages = !!question.optionImages;
  optionsEl.innerHTML = '';
  optionsEl.classList.add('category-palette');
  optionsEl.dataset.category = catId;
  if (hasOptionImages) {
    optionsEl.classList.add('options--images');
  } else {
    optionsEl.classList.remove('options--images');
  }

  OPTION_KEYS.forEach((key, i) => {
    if (!question.options[key]) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option' + (hasOptionImages ? ' option--image' : '');
    btn.style.setProperty('--opt-delay', `${i * 0.06}s`);

    if (hasOptionImages && question.optionImages[key]) {
      btn.innerHTML = `
        <span class="option__key">${key.toUpperCase()}</span>
        <img class="option__img" src="${question.optionImages[key]}" alt="${question.options[key]}">`;
    } else {
      btn.innerHTML = `
        <span class="option__key">${key.toUpperCase()}</span>
        <span class="option__label">${question.options[key]}</span>`;
    }
    btn.addEventListener('click', () => handleAnswer(key));
    optionsEl.appendChild(btn);
  });
}

function handleAnswer(selectedKey) {
  const q = activeQuiz;
  const question = q.questions[q.index];
  const prefix = q.prefix;
  const isCorrect = selectedKey === question.correct;
  const catId = question.categoryId;

  q.results[catId].total++;
  if (isCorrect) q.results[catId].correct++;

  const optionsEl = el(`${prefix}-options`);
  const buttons = optionsEl.querySelectorAll('.option');
  buttons.forEach(btn => {
    btn.disabled = true;
    btn.style.pointerEvents = 'none';
    const keySpan = btn.querySelector('.option__key');
    const key = keySpan.textContent.toLowerCase();

    if (q.showFeedback) {
      if (key === question.correct) {
        btn.classList.add('option--correct');
      } else if (key === selectedKey && !isCorrect) {
        btn.classList.add('option--wrong');
      }
    } else {
      if (key === selectedKey) btn.classList.add('option--selected');
    }
  });

  if (q.showFeedback) {
    const feedbackEl = el(`${prefix}-feedback`);
    show(feedbackEl);
    feedbackEl.className = isCorrect ? 'feedback feedback--ok' : 'feedback feedback--err';
    if (isCorrect) {
      feedbackEl.innerHTML = '<strong>✓ Richtig!</strong>';
    } else {
      const correctText = question.options[question.correct];
      feedbackEl.innerHTML = `<strong>✗ Falsch.</strong> Richtige Antwort: <strong>${question.correct.toUpperCase()}</strong> — ${correctText}`;
    }
  }

  show(`${prefix}-actions`);

  if (q.index + 1 >= q.questions.length) {
    el(`${prefix}-next`).textContent = 'Ergebnis anzeigen';
  }

  q._answeredKey = selectedKey;
  if (prefix === 'ueben') updateUebenScoreText(q);
  saveQuizSession();
}

function advanceQuiz() {
  const q = activeQuiz;
  if (!q) return;
  q.index++;
  if (q.index >= q.questions.length) {
    activeQuiz = null;
    clearQuizSession();
    q.onFinish(q.results);
  } else {
    q._answeredKey = null;
    saveQuizSession();
    renderQuizQuestion();
  }
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Einstufungstest                                                           */
/* ═══════════════════════════════════════════════════════════════════════════ */

function startEinstufung() {
  const pool = [];
  CATEGORIES.forEach(cat => {
    pool.push(...pickRandom(byCategory(cat.id), EINSTUFUNG_PER_CAT));
  });
  const mixed = shuffle(pool);

  location.hash = 'einstufung';
  startQuiz({
    questions: mixed,
    prefix: 'einstufung',
    showFeedback: true,
    onFinish: finishEinstufung,
  });
}

function finishEinstufung(results) {
  state.einstufung = {};
  CATEGORIES.forEach(cat => {
    state.einstufung[cat.id] = {
      correct: results[cat.id].correct,
      total: results[cat.id].total,
    };
  });
  saveState();
  showErgebnis('einstufung', results);
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Lernmodus                                                                 */
/* ═══════════════════════════════════════════════════════════════════════════ */

let activeChapter = null;

function renderLernen() {
  const nav = el('chapter-nav');
  const scoresWrap = el('lernen-scores');
  nav.innerHTML = '';

  scoresWrap.hidden = true;
  scoresWrap.innerHTML = '';

  const chapterMap = new Map(learningChapters.map(ch => [ch.id, ch]));

  CATEGORIES.forEach(cat => {
    const chapterIds = CATEGORY_CHAPTER_MAP[cat.id] || [];
    if (chapterIds.length === 0) return;

    const group = document.createElement('div');
    group.className = 'chapter-group';

    const header = document.createElement('div');
    header.className = 'chapter-group__header';
    header.dataset.category = cat.id;

    let label = `${cat.icon} ${cat.name}`;
    if (state.einstufung) {
      const s = state.einstufung[cat.id];
      if (s && s.total > 0) {
        const p = pct(s.correct, s.total);
        const ok = p >= WEAK_THRESHOLD;
        label += ` <span class="chapter-group__score" style="color:var(--${ok ? 'success' : 'danger'})">${p} %</span>`;
      }
    }
    header.innerHTML = label;
    group.appendChild(header);

    const chips = document.createElement('div');
    chips.className = 'chapter-group__chips';

    chapterIds.forEach(chId => {
      const ch = chapterMap.get(chId);
      if (!ch) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      if (activeChapter === ch.id) btn.classList.add('chip--active');
      btn.textContent = ch.title;
      btn.addEventListener('click', () => selectChapter(ch.id));
      chips.appendChild(btn);
    });

    group.appendChild(chips);
    nav.appendChild(group);
  });

  if (activeChapter) {
    const ch = learningChapters.find(c => c.id === activeChapter);
    if (ch) {
      el('learning-content').innerHTML = `<div class="prose">${ch.html}</div>`;
    }
  }
}

function selectChapter(chapterId) {
  activeChapter = chapterId;
  renderLernen();
  el('learning-content').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Übungsmodus                                                               */
/* ═══════════════════════════════════════════════════════════════════════════ */

const MASTERY_STREAK = 3;

function uebenCategoryStats(catId) {
  const catQuestions = byCategory(catId);
  let mastered = 0, review = 0, unseen = 0, correct = 0, answered = 0, attempts = 0;
  for (const q of catQuestions) {
    const rec = state.answered[q.id];
    if (!rec) { unseen++; continue; }
    const streak = typeof rec.streak === 'number' ? rec.streak : 0;
    answered++;
    attempts += rec.total;
    correct += rec.correct;
    if (streak >= MASTERY_STREAK) mastered++;
    else review++;
  }
  return { total: catQuestions.length, mastered, review, unseen, correct, answered, attempts };
}

function renderUebenSelect() {
  show('ueben-select');
  hide('ueben-quiz');

  CATEGORIES.forEach(cat => {
    const fill = el(`ueben-progress-cat-${cat.id}`);
    if (!fill) return;
    const stats = uebenCategoryStats(cat.id);
    fill.style.width = `${pct(stats.answered, stats.total)}%`;

    const subtitle = el(`ueben-subtitle-cat-${cat.id}`);
    if (subtitle) {
      subtitle.textContent =
        `${stats.mastered} gemeistert · ${stats.review} zu wiederholen · ${stats.unseen} neu`;
    }

    const scoreLine = el(`ueben-score-cat-${cat.id}`);
    if (scoreLine) {
      scoreLine.textContent =
        stats.attempts > 0 ? `${stats.correct} / ${stats.attempts} richtig` : '';
    }
  });
}

function startUebenCategory(catId) {
  const catQuestions = byCategory(catId);

  const unseen = [];
  const errored = [];
  const notMastered = [];

  for (const q of catQuestions) {
    const rec = state.answered[q.id];
    if (!rec) { unseen.push(q); continue; }
    const streak = typeof rec.streak === 'number' ? rec.streak : 0;
    if (streak >= MASTERY_STREAK) continue;
    if (rec.correct < rec.total) { errored.push(q); continue; }
    notMastered.push(q);
  }

  let pool = [...shuffle(unseen), ...shuffle(errored), ...shuffle(notMastered)];
  if (pool.length === 0) pool = shuffle(catQuestions);

  hide('ueben-select');
  show('ueben-quiz');

  startQuiz({
    questions: pool,
    prefix: 'ueben',
    catId,
    showFeedback: true,
    onFinish: finishUeben,
  });
}

function finishUeben(results) {
  showErgebnis('ueben', results);
}

function recordUebenAnswer(questionId, isCorrect) {
  const prev = state.answered[questionId];
  if (prev) {
    prev.total++;
    if (isCorrect) { prev.correct++; prev.streak++; }
    else { prev.streak = 0; }
  } else {
    state.answered[questionId] = {
      correct: isCorrect ? 1 : 0,
      total: 1,
      streak: isCorrect ? 1 : 0,
    };
  }
  saveState();
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Prüfungssimulation                                                        */
/* ═══════════════════════════════════════════════════════════════════════════ */

function startPruefung() {
  const pool = [];
  CATEGORIES.forEach(cat => {
    pool.push(...pickRandom(byCategory(cat.id), PRUEFUNG_PER_CAT));
  });
  const mixed = shuffle(pool);

  location.hash = 'pruefung';
  startQuiz({
    questions: mixed,
    prefix: 'pruefung',
    showFeedback: false,
    onFinish: finishPruefung,
  });
}

function updatePruefungMulti() {
  if (!activeQuiz) return;
  const segs = el('pruefung-multi-progress').children;
  CATEGORIES.forEach((cat, i) => {
    const catQs = activeQuiz.questions.filter(q => q.categoryId === cat.id);
    const answered = activeQuiz.results[cat.id].total;
    const scale = catQs.length > 0 ? Math.max(0.15, answered / catQs.length) : 0.15;
    if (segs[i]) segs[i].style.transform = `scaleX(${scale})`;
  });
}

function finishPruefung(results) {
  let totalCorrect = 0;
  let totalQuestions = 0;
  CATEGORIES.forEach(cat => {
    totalCorrect += results[cat.id].correct;
    totalQuestions += results[cat.id].total;
  });
  const score = pct(totalCorrect, totalQuestions);

  if (state.pruefungBest === null || score > state.pruefungBest) {
    state.pruefungBest = score;
    saveState();
  }

  showErgebnis('pruefung', results);
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Ergebnis                                                                  */
/* ═══════════════════════════════════════════════════════════════════════════ */

function showErgebnis(mode, results) {
  hasErgebnis = true;
  location.hash = 'ergebnis';

  let totalCorrect = 0;
  let totalQuestions = 0;
  CATEGORIES.forEach(cat => {
    totalCorrect += results[cat.id].correct;
    totalQuestions += results[cat.id].total;
  });
  const score = pct(totalCorrect, totalQuestions);

  const titleEl = el('ergebnis-title');
  const scoreEl = el('ergebnis-score');
  const summaryEl = el('ergebnis-summary');
  const ringVal = el('ergebnis-ring-value');
  const statsEl = el('ergebnis-stats');

  if (mode === 'einstufung') {
    titleEl.textContent = 'Einstufungsergebnis';
  } else if (mode === 'pruefung') {
    titleEl.textContent = 'Prüfungsergebnis';
  } else {
    titleEl.textContent = 'Übungsergebnis';
  }

  scoreEl.textContent = `${score} %`;
  summaryEl.textContent = `${totalCorrect} von ${totalQuestions} Fragen richtig beantwortet.`;

  const circumference = 2 * Math.PI * 45;
  const offset = circumference - (score / 100) * circumference;
  ringVal.style.strokeDasharray = circumference;
  ringVal.style.strokeDashoffset = circumference;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      ringVal.style.strokeDashoffset = offset;
    });
  });

  if (score >= 80) {
    ringVal.style.stroke = 'var(--success)';
    ringVal.style.filter = 'drop-shadow(0 0 8px var(--success-soft))';
  } else if (score >= WEAK_THRESHOLD) {
    ringVal.style.stroke = 'var(--warning)';
    ringVal.style.filter = 'drop-shadow(0 0 8px var(--warning-soft))';
  } else {
    ringVal.style.stroke = 'var(--danger)';
    ringVal.style.filter = 'drop-shadow(0 0 8px var(--danger-soft))';
  }

  statsEl.innerHTML = '';
  CATEGORIES.forEach(cat => {
    const r = results[cat.id];
    if (r.total === 0) return;
    const p = pct(r.correct, r.total);
    const div = document.createElement('div');
    div.className = 'stat';
    div.dataset.category = cat.id;
    div.innerHTML = `
      <span class="stat__label">${cat.icon} ${cat.name}</span>
      <span class="stat__value">${p} %</span>
      <span class="text-muted" style="font-size:.8rem">${r.correct} / ${r.total}</span>`;
    statsEl.appendChild(div);
  });

  const weakCats = CATEGORIES.filter(cat => {
    const r = results[cat.id];
    return r.total > 0 && pct(r.correct, r.total) < WEAK_THRESHOLD;
  });

  const recsWrap = el('ergebnis-recommendations');
  const recsNav = el('ergebnis-chapters');

  if (weakCats.length > 0 && (mode === 'einstufung' || mode === 'pruefung')) {
    show(recsWrap);
    recsNav.innerHTML = '';
    const chapterIds = new Set();
    weakCats.forEach(cat => {
      (CATEGORY_CHAPTER_MAP[cat.id] || []).forEach(id => chapterIds.add(id));
    });
    [...chapterIds].forEach(chId => {
      const ch = learningChapters.find(c => c.id === chId);
      if (!ch) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip chip--weak';
      btn.textContent = ch.title;
      btn.addEventListener('click', () => {
        activeChapter = ch.id;
        location.hash = 'lernen';
      });
      recsNav.appendChild(btn);
    });
  } else {
    hide(recsWrap);
  }

  const retryBtn = el('ergebnis-retry');
  const toLernenBtn = el('ergebnis-to-lernen');

  if (mode === 'einstufung') {
    hide(retryBtn);
    if (weakCats.length > 0) { show(toLernenBtn); } else { hide(toLernenBtn); }
  } else if (mode === 'pruefung') {
    show(retryBtn);
    retryBtn.textContent = 'Nochmal simulieren';
    retryBtn.onclick = () => startPruefung();
    if (weakCats.length > 0) { show(toLernenBtn); } else { hide(toLernenBtn); }
  } else {
    show(retryBtn);
    retryBtn.textContent = 'Weiter üben';
    retryBtn.onclick = () => { location.hash = 'ueben'; };
    hide(toLernenBtn);
  }
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Event Wiring                                                              */
/* ═══════════════════════════════════════════════════════════════════════════ */

function wireEvents() {
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (mode === 'einstufung') startEinstufung();
      else if (mode === 'pruefung') startPruefung();
      else location.hash = mode;
    });
  });

  el('einstufung-next').addEventListener('click', () => advanceQuiz());
  el('ueben-next').addEventListener('click', () => {
    if (activeQuiz) {
      const question = activeQuiz.questions[activeQuiz.index];
      const optionsEl = el('ueben-options');
      const correctBtn = optionsEl.querySelector('.option--correct');
      const wrongBtn = optionsEl.querySelector('.option--wrong');
      const isCorrect = !!correctBtn && !wrongBtn;
      recordUebenAnswer(question.id, isCorrect);
    }
    advanceQuiz();
  });
  el('pruefung-next').addEventListener('click', () => advanceQuiz());

  document.querySelectorAll('#ueben-categories [data-category]').forEach(btn => {
    btn.addEventListener('click', () => {
      startUebenCategory(Number(btn.dataset.category));
    });
  });

  el('lernen-back').addEventListener('click', () => { location.hash = 'start'; });
  el('lernen-to-ueben').addEventListener('click', () => { location.hash = 'ueben'; });
  el('ueben-select-back').addEventListener('click', () => { location.hash = 'start'; });

  el('ueben-quiz-back').addEventListener('click', () => {
    if (activeQuiz && activeQuiz.prefix === 'ueben') {
      activeQuiz = null;
      clearQuizSession();
    }
    renderUebenSelect();
  });
  el('ergebnis-back').addEventListener('click', () => { location.hash = 'start'; });
  el('ergebnis-to-lernen').addEventListener('click', () => { location.hash = 'lernen'; });

  el('reset-btn').addEventListener('click', () => {
    if (!confirm('Fortschritt wirklich zurücksetzen? Alle gespeicherten Ergebnisse werden gelöscht.')) return;
    state = freshState();
    saveState();
    clearQuizSession();
    activeQuiz = null;
    activeChapter = null;
    location.hash = 'start';
    navigate('start');
  });

  window.addEventListener('hashchange', hashRoute);
}

/* ═══════════════════════════════════════════════════════════════════════════ */
/*  Init                                                                      */
/* ═══════════════════════════════════════════════════════════════════════════ */

function init() {
  loadState();
  wireEvents();

  const restored = restoreQuizSession();
  if (restored && activeQuiz) {
    const view = activeQuiz.prefix === 'ueben' ? 'ueben' : activeQuiz.prefix;
    location.hash = view;
  }

  hashRoute();

  if (restored && activeQuiz) {
    if (activeQuiz.prefix === 'ueben') {
      hide('ueben-select');
      show('ueben-quiz');
    }
    renderQuizQuestion();
    if (activeQuiz._answeredKey) {
      replayAnswerVisuals(activeQuiz._answeredKey);
    }
  }
}

init();
