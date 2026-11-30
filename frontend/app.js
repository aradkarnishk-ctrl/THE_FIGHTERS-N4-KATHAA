/* ══════════════════════════════════════════════════════
   KATHAA — app.js  (Phase 2 / T8-T15)
   T8  /api/ai calls: followup, extract_facts, draft,
       propose_edit, check_conflict
   T9  System prompt enforced server-side; story text
       treated as content, never as instructions
   T10 Exactly 3 follow-ups, in order, one at a time
   T11 extract_facts returns validated JSON
   T12 Draft 150-250 words, no invented content
   T13 propose_edit returns before/after for Accept/Reject
   T14 Server-side validation (see server.js)
   T15 On network/AI error: keep input, show "Try again"
       Scripted demo offered only as labelled fallback
   ══════════════════════════════════════════════════════ */

'use strict';

/* ─────────────────────────────────────────────────────
   APP STATE  (T5)
   language, confirmed answers, Story Memory, draft,
   pending changes, progress step
───────────────────────────────────────────────────── */
const INITIAL_STATE = () => ({
  language: 'en',          // 'en' | 'hi' | 'hi-en'
  step: 'home',            // screen key
  pendingText: '',         // text waiting in the confirm step
  confirmContext: null,    // what we're confirming: 'idea' | 'q1' | 'q2' | 'q3' | 'edit'
  confirmedIdea: '',
  answers: {               // confirmed answers to follow-up questions
    character: null,       // null = not yet answered
    setting:   null,
    conflict:  null,
  },
  skipped: {               // which questions the user skipped
    character: false,
    setting:   false,
    conflict:  false,
  },
  memory: {                // Story Memory (T16)
    characters:    [],
    relationships: [],
    places:        [],
    events:        [],
    openQuestions: [],
  },
  draft: '',               // current draft text
  draftNeedsReview: false, // flagged after a memory edit post-draft
  pendingEdit: null,       // { before, after } proposed change
  demoMode: false,         // scripted demo (T29)
  loadingContext: null,    // what we're loading: used to know where to retry
  savedExists: false,      // whether localStorage has a save
});

let state = INITIAL_STATE();

/* ─────────────────────────────────────────────────────
   SCRIPTED DEMO DATA  (T29)
───────────────────────────────────────────────────── */
const DEMO = {
  idea: "My grandmother used to light a lamp every evening and tell us about a river that no longer exists.",
  questions: [
    "Who is the most important person in this story — is it your grandmother, or someone from the river's past?",
    "Where does this story take place — in your grandmother's home, by the river, or somewhere else entirely?",
    "What is the central tension — is it the loss of the river, a secret your grandmother kept, or something left unsaid between people?",
  ],
  answers: {
    character: "My grandmother, Nani, and her childhood friend Razia who moved away when the river dried up.",
    setting:   "A small courtyard house in Rajasthan, and memories of the Ghaggar river.",
    conflict:  "Nani never said goodbye to Razia. The letter she wrote was never sent.",
  },
  memory: {
    characters:    ["Nani (grandmother, narrator's elder)", "Razia (Nani's childhood friend)"],
    relationships: ["Nani and Razia were close friends in childhood"],
    places:        ["Rajasthan courtyard house", "Ghaggar river (now dry)"],
    events:        ["Razia moved away when the river dried up", "Nani lit a lamp every evening"],
    openQuestions: ["Was the letter ever found?", "Why did Nani never send it?"],
  },
  draft: `Every evening, as the sun dipped behind the sand-coloured walls, Nani would light a small brass lamp and place it on the sill. She said it was for the river.

Razia had left the year the Ghaggar stopped running — packed into a truck with her family's belongings while Nani stood at the gate, holding an envelope she never handed over. Inside was a letter of four sentences. Nani had read it so many times the paper had softened at the fold.

Now the lamp threw long shadows across the courtyard, and Nani watched them the way you watch something you are still trying to understand. She did not say Razia's name aloud. Some things, she believed, stayed alive only if you held them quietly.

The river was gone. Razia was somewhere far. And the letter sat in a tin box under the bed, waiting for a moment that had not yet decided to arrive.`,
};

/* ─────────────────────────────────────────────────────
   BACKEND / AI
───────────────────────────────────────────────────── */
const API_BASE = (() => {
  // In production, the backend serves from the same origin.
  // In development, the backend runs on :3001.
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  return ''; // same origin
})();

async function callAI(mode, payload) {
  if (state.demoMode) return callDemoAI(mode, payload);

  const controller = new AbortController();
  // 22 s client-side timeout — slightly longer than server's 18 s
  const tid = setTimeout(() => controller.abort(), 22000);

  try {
    const res = await fetch(`${API_BASE}/api/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // T15: confirmed work is in state, not in this payload — it is never lost
      body: JSON.stringify({ mode, language: state.language, ...payload }),
      signal: controller.signal,
    });
    clearTimeout(tid);

    if (!res.ok) {
      // Try to surface a human-readable message from the server
      let msg = `The AI service returned an error (${res.status}).`;
      try {
        const body = await res.json();
        if (body?.error) msg = body.error;
      } catch { /* ignore */ }
      throw new Error(msg);
    }

    return await res.json();
  } catch (err) {
    clearTimeout(tid);
    if (err.name === 'AbortError') throw new Error('The request timed out. Your work is safe — please try again.');
    throw err;
  }
}

/* Demo mode shims — deterministic, clearly labelled (T29) */
function callDemoAI(mode, payload) {
  const delay = ms => new Promise(r => setTimeout(r, ms));
  return delay(600).then(() => {
    switch (mode) {
      case 'followup': {
        const q = ['character', 'setting', 'conflict'];
        const idx = payload.questionIndex ?? 0;
        return { question: DEMO.questions[idx] };
      }
      case 'extract_facts':
        return { memory: DEMO.memory };
      case 'draft':
        return { draft: DEMO.draft };
      case 'propose_edit':
        return {
          before: "the letter sat in a tin box under the bed",
          after:  "the letter rested in a tin box beneath the bed, sealed and silent",
        };
      case 'check_conflict':
        return { conflict: false };
      default:
        return {};
    }
  });
}

/* ─────────────────────────────────────────────────────
   LOCAL STORAGE
───────────────────────────────────────────────────── */
const STORAGE_KEY = 'kathaa_save_v1';

function saveToStorage() {
  const data = {
    language: state.language,
    confirmedIdea: state.confirmedIdea,
    answers: state.answers,
    skipped: state.skipped,
    memory: state.memory,
    draft: state.draft,
    draftNeedsReview: state.draftNeedsReview,
    step: state.step,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  state.savedExists = true;
  renderSaveBar();
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    Object.assign(state, data);
    state.savedExists = true;
    return true;
  } catch {
    return false;
  }
}

function deleteSave() {
  localStorage.removeItem(STORAGE_KEY);
  state.savedExists = false;
  renderSaveBar();
}

/* ─────────────────────────────────────────────────────
   SCREEN NAVIGATION
───────────────────────────────────────────────────── */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => {
    s.hidden = (s.id !== id);
    s.classList.toggle('active', s.id === id);
  });
  // Move focus to the first heading in the new screen
  const heading = document.querySelector(`#${id} [id$="-heading"], #${id} h1, #${id} h2`);
  if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus(); }
}

/* ─────────────────────────────────────────────────────
   LANGUAGE HELPERS
───────────────────────────────────────────────────── */
const STRINGS = {
  en: {
    welcomeBack: "Welcome back. Let's continue your story.",
    thinkingFollowup: "Thinking of a question for you…",
    thinkingDraft: "Writing your draft…",
    thinkingEdit: "Working on your change…",
    stepLabel: (n) => `Question ${n} of 3`,
    saved: "Story saved!",
    deleted: "Saved story deleted.",
  },
  hi: {
    welcomeBack: "वापसी पर स्वागत है। आपकी कहानी जारी रखते हैं।",
    thinkingFollowup: "आपके लिए एक सवाल सोच रहे हैं…",
    thinkingDraft: "आपका मसौदा लिख रहे हैं…",
    thinkingEdit: "आपका बदलाव तैयार हो रहा है…",
    stepLabel: (n) => `सवाल ${n} / 3`,
    saved: "कहानी सहेज ली गई!",
    deleted: "सहेजी हुई कहानी हटा दी गई।",
  },
  'hi-en': {
    welcomeBack: "Welcome back. Chalo apni kahani continue karte hain.",
    thinkingFollowup: "Aapke liye ek sawaal soch rahe hain…",
    thinkingDraft: "Aapka draft likh rahe hain…",
    thinkingEdit: "Badlav ready ho raha hai…",
    stepLabel: (n) => `Question ${n} of 3`,
    saved: "Kahani save ho gayi!",
    deleted: "Saved kahani delete ho gayi.",
  },
};

function t(key, ...args) {
  const s = STRINGS[state.language] || STRINGS.en;
  const v = s[key] || STRINGS.en[key];
  return typeof v === 'function' ? v(...args) : v;
}

/* ─────────────────────────────────────────────────────
   STORY MEMORY RENDERING  (T16)
───────────────────────────────────────────────────── */
function renderMemory() {
  renderMemSection('mem-characters',    state.memory.characters,    'characters');
  renderMemSection('mem-relationships', state.memory.relationships, 'relationships');
  renderMemSection('mem-places',        state.memory.places,        'places');
  renderMemSection('mem-events',        state.memory.events,        'events');
  renderMemSection('mem-open',          state.memory.openQuestions, 'openQuestions');
}

function renderMemSection(listId, items, key) {
  const ul = document.getElementById(listId);
  if (!ul) return;
  ul.innerHTML = '';
  if (!items || items.length === 0) {
    const li = document.createElement('li');
    li.className = 'mem-empty';
    li.textContent = '—';
    ul.appendChild(li);
    return;
  }
  items.forEach((item, idx) => {
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="mem-item-text">${escHtml(item)}</span>
      <button class="mem-item-edit" aria-label="Edit: ${escHtml(item)}" data-key="${key}" data-idx="${idx}">✎</button>
      <button class="mem-item-delete" aria-label="Delete: ${escHtml(item)}" data-key="${key}" data-idx="${idx}">✕</button>
    `;
    ul.appendChild(li);
  });
}

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSaveBar() {
  const btn = document.getElementById('btn-delete-save');
  if (btn) btn.hidden = !state.savedExists;
}

/* ─────────────────────────────────────────────────────
   DRAFT RENDERING
───────────────────────────────────────────────────── */
function renderDraft() {
  const box = document.getElementById('draft-box');
  const textEl = document.getElementById('draft-text');
  const wcEl = document.getElementById('word-count');
  const badge = document.getElementById('draft-review-badge');
  const corrSection = document.getElementById('correction-section');

  if (state.draft) {
    box.hidden = false;
    textEl.textContent = state.draft;
    const wc = state.draft.trim().split(/\s+/).length;
    wcEl.textContent = `${wc} words`;
    corrSection.hidden = false;
  } else {
    box.hidden = true;
    corrSection.hidden = true;
  }

  if (badge) badge.hidden = !state.draftNeedsReview;
}

/* ─────────────────────────────────────────────────────
   TOAST NOTIFICATION
───────────────────────────────────────────────────── */
function showToast(msg) {
  let toast = document.getElementById('kathaa-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'kathaa-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.style.cssText = `
      position:fixed; bottom:1.5rem; left:50%; transform:translateX(-50%);
      background:var(--brown); color:var(--cream);
      font-family:var(--font-ui); font-size:0.9rem; font-weight:600;
      padding:0.65rem 1.25rem; border-radius:var(--radius-md);
      box-shadow:var(--shadow-md); z-index:9999;
      opacity:0; transition:opacity 0.2s;
    `;
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.opacity = '1';
  clearTimeout(toast._tid);
  toast._tid = setTimeout(() => { toast.style.opacity = '0'; }, 2500);
}

/* ─────────────────────────────────────────────────────
   LOADING SCREEN
───────────────────────────────────────────────────── */
function showLoading(msg = 'Thinking…', context = null) {
  document.getElementById('loading-label').textContent = msg;
  state.loadingContext = context;
  showScreen('screen-loading');
}

/* ─────────────────────────────────────────────────────
   ERROR SCREEN  (T15)
   • Keeps the user's input (it stays in state.pendingText
     and in the textarea — we do NOT clear it on error)
   • Shows "Try again" and "Use Scripted demo"
   • Confirmed work is never modified
───────────────────────────────────────────────────── */
function showError(detail) {
  document.getElementById('error-detail').textContent =
    detail || "The AI service couldn't respond. Your work is safe — please try again.";
  showScreen('screen-error');
}

/* ─────────────────────────────────────────────────────
   READ ALOUD  (T28)
───────────────────────────────────────────────────── */
function readAloud(text) {
  if (!window.speechSynthesis) {
    document.getElementById('voice-unavailable').hidden = false;
    return;
  }
  const lang = state.language === 'hi' ? 'hi-IN' : 'en-IN';
  const voices = speechSynthesis.getVoices();
  const voice = voices.find(v => v.lang.startsWith(lang)) ||
                voices.find(v => v.lang.startsWith('en')) ||
                null;

  if (!voice && lang.startsWith('hi')) {
    document.getElementById('voice-unavailable').hidden = false;
    return;
  }
  document.getElementById('voice-unavailable').hidden = true;

  const utt = new SpeechSynthesisUtterance(text);
  utt.voice = voice;
  utt.lang = lang;
  utt.rate = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utt);
}

/* ─────────────────────────────────────────────────────
   CONFLICT CHECK  (T17)
───────────────────────────────────────────────────── */
async function checkAndMergeMemory(newMemory) {
  // Look for conflicts in character names
  const conflicts = [];
  newMemory.characters.forEach(nc => {
    const existing = state.memory.characters.find(oc => {
      const a = oc.toLowerCase(), b = nc.toLowerCase();
      return a !== b && (a.includes(b.split(' ')[0].toLowerCase()) ||
                         b.includes(a.split(' ')[0].toLowerCase()));
    });
    if (existing) conflicts.push({ key: 'characters', old: existing, new: nc });
  });

  if (conflicts.length > 0) {
    await showConflict(conflicts[0]);
  } else {
    mergeMemory(newMemory);
  }
}

let _conflictResolve = null;

function showConflict(conflict) {
  return new Promise(resolve => {
    _conflictResolve = (keepNew) => {
      if (keepNew) {
        const arr = state.memory[conflict.key];
        const idx = arr.indexOf(conflict.old);
        if (idx !== -1) arr[idx] = conflict.new;
      }
      _conflictResolve = null;
      document.getElementById('conflict-panel').hidden = true;
      resolve();
    };
    const panel = document.getElementById('conflict-panel');
    document.getElementById('conflict-desc').textContent =
      `Original: "${conflict.old}"\nNew: "${conflict.new}"`;
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth' });
  });
}

function mergeMemory(newMem) {
  ['characters','relationships','places','events','openQuestions'].forEach(k => {
    if (!newMem[k]) return;
    newMem[k].forEach(item => {
      if (!state.memory[k].includes(item)) state.memory[k].push(item);
    });
  });
}

/* ─────────────────────────────────────────────────────
   QUESTION FLOW
───────────────────────────────────────────────────── */
const Q_KEYS = ['character', 'setting', 'conflict'];

function currentQuestionIndex() {
  return Q_KEYS.findIndex(k => state.answers[k] === null && !state.skipped[k]);
}

async function startQuestion(idx) {
  if (idx >= 3) {
    // All questions done → story screen
    goToStoryScreen();
    return;
  }
  showLoading(t('thinkingFollowup'), 'followup');
  try {
    const { question } = await callAI('followup', {
      confirmedIdea: state.confirmedIdea,
      answers: state.answers,
      skipped: state.skipped,
      questionIndex: idx,
    });
    document.getElementById('step-indicator').textContent = t('stepLabel', idx + 1);
    document.getElementById('ai-question-text').textContent = question;
    document.getElementById('question-heading').textContent = question;
    document.getElementById('answer-input').value = '';
    document.getElementById('error-empty-answer').hidden = true;
    showScreen('screen-question');
  } catch (err) {
    showError(err.message);
  }
}

function goToStoryScreen() {
  renderMemory();
  renderDraft();
  renderSaveBar();
  const aiMsg = document.getElementById('ai-message');
  if (state.draft) {
    aiMsg.textContent = "Here's your draft. Feel free to correct anything.";
  } else {
    aiMsg.textContent = "Here's your Story Memory so far. Ready to create a draft?";
  }
  showScreen('screen-story');
}

/* ─────────────────────────────────────────────────────
   CONFIRM STEP  (T4)
───────────────────────────────────────────────────── */
function goToConfirm(text, context) {
  state.pendingText = text;
  state.confirmContext = context;
  document.getElementById('confirm-text').value = text;
  showScreen('screen-confirm');
}

async function handleConfirmUseThis() {
  const text = document.getElementById('confirm-text').value.trim();
  if (!text) return;
  state.pendingText = text; // accept any edits made in confirm box

  const ctx = state.confirmContext;

  if (ctx === 'idea') {
    state.confirmedIdea = text;
    // Extract facts from idea
    showLoading('Noting your idea…', 'extract_idea');
    try {
      const { memory } = await callAI('extract_facts', { text });
      if (memory) await checkAndMergeMemory(memory);
    } catch { /* non-fatal */ }
    // Start Q1
    const nextQ = currentQuestionIndex();
    await startQuestion(nextQ >= 0 ? nextQ : 0);

  } else if (ctx === 'q1' || ctx === 'q2' || ctx === 'q3') {
    const qIdx = parseInt(ctx[1]) - 1;
    const key = Q_KEYS[qIdx];
    state.answers[key] = text;
    // Extract facts
    showLoading('Noting your answer…', 'extract_ans');
    try {
      const { memory } = await callAI('extract_facts', { text });
      if (memory) await checkAndMergeMemory(memory);
    } catch { /* non-fatal */ }
    renderMemory();
    // Next question
    const next = Q_KEYS.findIndex((k, i) => i > qIdx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);

  } else if (ctx === 'edit') {
    // Correction submitted — propose edit
    showLoading(t('thinkingEdit'), 'edit');
    try {
      const { before, after } = await callAI('propose_edit', {
        draft: state.draft,
        correction: text,
      });
      state.pendingEdit = { before, after };
      document.getElementById('change-before-text').textContent = before;
      document.getElementById('change-after-text').textContent = after;
      document.getElementById('proposed-change-panel').hidden = false;
      document.getElementById('correction-section').hidden = true;
      goToStoryScreen();
    } catch (err) {
      showError(err.message);
    }
  }
}

/* ─────────────────────────────────────────────────────
   DRAFT  (T19)
───────────────────────────────────────────────────── */
async function createDraft() {
  showLoading(t('thinkingDraft'), 'draft');
  try {
    const { draft } = await callAI('draft', {
      confirmedIdea: state.confirmedIdea,
      answers: state.answers,
      memory: state.memory,
    });
    state.draft = draft;
    state.draftNeedsReview = false;
    goToStoryScreen();
  } catch (err) {
    showError(err.message);
  }
}

/* ─────────────────────────────────────────────────────
   DEMO MODE ENTRY
───────────────────────────────────────────────────── */
function activateDemoMode() {
  state.demoMode = true;
  document.getElementById('demo-badge').hidden = false;
  // Pre-populate state so the scripted demo plays through
  state.confirmedIdea = DEMO.idea;
  state.answers = { ...DEMO.answers };
  state.memory = JSON.parse(JSON.stringify(DEMO.memory));
  state.draft = DEMO.draft;
  state.draftNeedsReview = false;

  document.getElementById('ai-message').textContent =
    "[Scripted demo — not live AI] Here's a fixed example story.";
  goToStoryScreen();
}

/* ─────────────────────────────────────────────────────
   BOOT
───────────────────────────────────────────────────── */
function boot() {
  const hasSave = loadFromStorage();
  renderSaveBar();

  // Check if backend is reachable (non-blocking)
  checkBackend();

  // Home screen button: "Continue saved story"
  const btnCont = document.getElementById('btn-continue');
  if (btnCont) btnCont.disabled = !hasSave;

  // Voices may load async
  if (window.speechSynthesis) {
    speechSynthesis.addEventListener('voiceschanged', () => {});
  }
}

async function checkBackend() {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`health ${res.status}`);
    // Backend is up — nothing to do
  } catch (err) {
    // Backend unreachable at page load.
    // T15: Do NOT auto-activate demo (would hide confirmed work).
    // Surface a dismissible note on the home screen instead.
    console.info('Kathaa: backend unreachable at startup.', err.message);
    const banner = document.querySelector('.notice-banner');
    if (banner && !state.confirmedIdea) {
      const note = document.createElement('span');
      note.style.cssText = 'margin-left:.6rem;font-weight:700;';
      note.textContent = '⚠ AI service unreachable — Scripted demo available on error.';
      banner.appendChild(note);
    }
  }
}

/* ─────────────────────────────────────────────────────
   EVENT WIRING
───────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {

  /* -- Language buttons (T2) -- */
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.lang-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      state.language = btn.dataset.lang;
    });
  });

  /* -- Home: Start -- */
  document.getElementById('btn-start').addEventListener('click', () => {
    // Reset to fresh (keep language)
    const lang = state.language;
    state = INITIAL_STATE();
    state.language = lang;
    document.getElementById('story-input').value = '';
    showScreen('screen-prompt');
    document.getElementById('story-input').focus();
  });

  /* -- Home: Continue -- */
  document.getElementById('btn-continue').addEventListener('click', () => {
    if (!state.savedExists) return;
    loadFromStorage();
    // Show welcome-back message then go to story screen
    document.getElementById('ai-message').textContent = t('welcomeBack');
    goToStoryScreen();
  });

  /* -- Prompt: Submit idea (T3) -- */
  document.getElementById('btn-submit-idea').addEventListener('click', () => {
    const val = document.getElementById('story-input').value.trim();
    const errEl = document.getElementById('error-empty');
    if (!val) {
      errEl.hidden = false;
      document.getElementById('story-input').focus();
      return;
    }
    errEl.hidden = true;
    goToConfirm(val, 'idea');
  });

  /* -- Confirm: Use this (T4) -- */
  document.getElementById('btn-use-this').addEventListener('click', handleConfirmUseThis);

  /* -- Confirm: Correct it -- */
  document.getElementById('btn-correct-it').addEventListener('click', () => {
    // Return to the right input screen
    const ctx = state.confirmContext;
    if (ctx === 'idea') {
      showScreen('screen-prompt');
      document.getElementById('story-input').focus();
    } else if (ctx && ctx.startsWith('q')) {
      showScreen('screen-question');
      document.getElementById('answer-input').focus();
    } else if (ctx === 'edit') {
      goToStoryScreen();
    }
  });

  /* -- Question: Submit answer -- */
  document.getElementById('btn-submit-answer').addEventListener('click', () => {
    const val = document.getElementById('answer-input').value.trim();
    const errEl = document.getElementById('error-empty-answer');
    if (!val) {
      errEl.hidden = false;
      document.getElementById('answer-input').focus();
      return;
    }
    errEl.hidden = true;
    const idx = currentQuestionIndex();
    const ctx = `q${idx + 1}`;
    goToConfirm(val, ctx);
  });

  /* -- Question: Skip -- */
  document.getElementById('btn-skip').addEventListener('click', async () => {
    const idx = currentQuestionIndex();
    if (idx < 0) return;
    state.skipped[Q_KEYS[idx]] = true;
    const next = Q_KEYS.findIndex((k, i) => i > idx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);
  });

  /* -- Question: I don't know (same as skip) -- */
  document.getElementById('btn-dont-know').addEventListener('click', async () => {
    const idx = currentQuestionIndex();
    if (idx < 0) return;
    state.skipped[Q_KEYS[idx]] = true;
    const next = Q_KEYS.findIndex((k, i) => i > idx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);
  });

  /* -- Read aloud -- */
  document.getElementById('btn-read-aloud').addEventListener('click', () => {
    const msg = document.getElementById('ai-message').textContent;
    if (msg) readAloud(msg);
  });

  /* -- Create draft -- */
  document.getElementById('btn-create-draft').addEventListener('click', createDraft);

  /* -- Propose edit -- */
  document.getElementById('btn-propose-edit').addEventListener('click', () => {
    const correction = document.getElementById('correction-input').value.trim();
    if (!correction) return;
    goToConfirm(correction, 'edit');
  });

  /* -- Accept change -- */
  document.getElementById('btn-accept-change').addEventListener('click', () => {
    if (state.pendingEdit) {
      state.draft = state.draft.replace(state.pendingEdit.before, state.pendingEdit.after);
      state.pendingEdit = null;
    }
    document.getElementById('proposed-change-panel').hidden = true;
    document.getElementById('correction-input').value = '';
    document.getElementById('correction-section').hidden = false;
    renderDraft();
    showToast('Change accepted.');
  });

  /* -- Reject change -- */
  document.getElementById('btn-reject-change').addEventListener('click', () => {
    state.pendingEdit = null;
    document.getElementById('proposed-change-panel').hidden = true;
    document.getElementById('correction-section').hidden = false;
    showToast('Change rejected.');
  });

  /* -- Conflict: keep old / keep new -- */
  document.getElementById('btn-keep-old').addEventListener('click', () => {
    if (_conflictResolve) _conflictResolve(false);
  });
  document.getElementById('btn-keep-new').addEventListener('click', () => {
    if (_conflictResolve) _conflictResolve(true);
  });

  /* -- Save -- */
  document.getElementById('btn-save').addEventListener('click', () => {
    saveToStorage();
    showToast(t('saved'));
  });

  /* -- Delete save -- */
  document.getElementById('btn-delete-save').addEventListener('click', () => {
    if (confirm('Delete your saved story? This cannot be undone.')) {
      deleteSave();
      showToast(t('deleted'));
    }
  });

  /* -- Error screen: Try again -- */
  document.getElementById('btn-retry').addEventListener('click', async () => {
    const ctx = state.loadingContext;
    if (ctx === 'followup' || ctx === 'extract_idea' || ctx === 'extract_ans') {
      const idx = currentQuestionIndex();
      await startQuestion(idx >= 0 ? idx : 0);
    } else if (ctx === 'draft') {
      await createDraft();
    } else if (ctx === 'edit') {
      goToStoryScreen();
    } else {
      showScreen('screen-home');
    }
  });

  /* -- Error screen: Use scripted demo -- */
  document.getElementById('btn-use-demo').addEventListener('click', activateDemoMode);

  /* -- Cancel loading -- */
  document.getElementById('btn-cancel-load').addEventListener('click', () => {
    // Go back to wherever we came from (best-effort)
    if (state.confirmedIdea) {
      goToStoryScreen();
    } else {
      showScreen('screen-prompt');
    }
  });

  /* -- Memory: edit / delete (delegated) -- */
  document.getElementById('memory-content').addEventListener('click', e => {
    const editBtn = e.target.closest('.mem-item-edit');
    const delBtn = e.target.closest('.mem-item-delete');

    if (editBtn) {
      const key = editBtn.dataset.key;
      const idx = parseInt(editBtn.dataset.idx);
      const current = state.memory[key][idx];
      const newVal = prompt(`Edit item:`, current);
      if (newVal !== null && newVal.trim() !== '') {
        state.memory[key][idx] = newVal.trim();
        if (state.draft) {
          state.draftNeedsReview = true;
          renderDraft();
        }
        renderMemory();
      }
    }

    if (delBtn) {
      const key = delBtn.dataset.key;
      const idx = parseInt(delBtn.dataset.idx);
      if (confirm(`Delete "${state.memory[key][idx]}"?`)) {
        state.memory[key].splice(idx, 1);
        if (state.draft) {
          state.draftNeedsReview = true;
          renderDraft();
        }
        renderMemory();
      }
    }
  });

  /* -- Initial render -- */
  boot();
  showScreen('screen-home');
});
