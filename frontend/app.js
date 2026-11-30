/* ══════════════════════════════════════════════════════
   KATHAA — app.js  (Phase 1–4 complete)

   T1  Design tokens (style.css)
   T2  Home: lang choice, Start, Continue
   T3  Prompt: large textarea, Wispr note
   T4  Confirm step: editable, Use this / Correct it
   T5  App state object
   T6  AI-service notice banner
   T7  Honest copy (no "hands-free")
   T8  /api/ai calls: 5 modes
   T9  System prompt server-side; story text as content
   T10 Exactly 3 follow-ups, in order
   T11 extract_facts returns validated JSON
   T12 Draft 150-250 words, no invented content
   T13 propose_edit before/after
   T14 Server validates JSON (see server.js)
   T15 On AI error: keep input, "Try again"; demo labelled fallback
   T16 Story Memory panel: editable inline, deletable, confirmed facts only
   T17 Conflict: check_conflict API, show both, ask which to keep
   T18 Uncertain names: flag for user confirmation before saving
   T19 Create draft + word count display
   T20 Corrections flow: confirm → propose_edit → Accept / Reject
   T21 If memory edited after draft: flag "Needs review"
   T22 Save story to localStorage
   T23 Reopen: "Welcome back" message, next question uses saved facts
   T24 Delete saved story with confirmation
   T25 Exact error messages (empty, unclear)
   T26 Noise tip (no claim to detect noise)
   T27 Mixed lang accepted; Devanagari and Roman both work
   T28 Read aloud: speechSynthesis; message if voice unavailable
   T29 Scripted demo: clearly labelled, never presented as live AI
   T30 Mobile/a11y: keyboard labels, focus management
   ══════════════════════════════════════════════════════ */

'use strict';

/* ════════════════════════════════════════════════════
   APP STATE  (T5)
════════════════════════════════════════════════════ */
const INITIAL_STATE = () => ({
  language: 'en',          // 'en' | 'hi' | 'hi-en'
  step: 'home',
  pendingText: '',         // text in the confirm box waiting for Use this
  confirmContext: null,    // 'idea' | 'q1' | 'q2' | 'q3' | 'edit' | 'name'
  confirmedIdea: '',
  answers: {               // confirmed follow-up answers (null = not yet)
    character: null,
    setting:   null,
    conflict:  null,
  },
  skipped: {               // questions user skipped or said "I don't know"
    character: false,
    setting:   false,
    conflict:  false,
  },
  memory: {                // Story Memory — only confirmed facts (T16)
    characters:    [],
    relationships: [],
    places:        [],
    events:        [],
    openQuestions: [],
  },
  draft: '',
  draftNeedsReview: false, // flagged when memory edited after draft exists (T21)
  pendingEdit: null,       // { before, after } for Accept / Reject (T20)
  pendingNameCheck: null,  // { name, context } for uncertain-name flow (T18)
  demoMode: false,         // scripted demo (T29)
  loadingContext: null,    // 'followup'|'extract_idea'|'extract_ans'|'draft'|'edit'
  savedExists: false,
});

let state = INITIAL_STATE();

/* ════════════════════════════════════════════════════
   SCRIPTED DEMO DATA  (T29)
   Fixed example — not live AI.
════════════════════════════════════════════════════ */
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
  draft:
`Every evening, as the sun dipped behind the sand-coloured walls, Nani would light a small brass lamp and place it on the sill. She said it was for the river.

Razia had left the year the Ghaggar stopped running — packed into a truck with her family's belongings while Nani stood at the gate, holding an envelope she never handed over. Inside was a letter of four sentences. Nani had read it so many times the paper had softened at the fold.

Now the lamp threw long shadows across the courtyard, and Nani watched them the way you watch something you are still trying to understand. She did not say Razia's name aloud. Some things, she believed, stayed alive only if you held them quietly.

The river was gone. Razia was somewhere far. And the letter sat in a tin box under the bed, waiting for a moment that had not yet decided to arrive.`,
};

/* ════════════════════════════════════════════════════
   BACKEND / AI
════════════════════════════════════════════════════ */
const API_BASE = (() => {
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  return '';
})();

async function callAI(mode, payload) {
  if (state.demoMode) return callDemoAI(mode, payload);

  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 22000);

  try {
    const res = await fetch(`${API_BASE}/api/ai`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      // T15: confirmed work lives in state — never cleared on error
      body: JSON.stringify({ mode, language: state.language, ...payload }),
      signal: controller.signal,
    });
    clearTimeout(tid);

    if (!res.ok) {
      let msg = `The AI service returned an error (${res.status}).`;
      try { const b = await res.json(); if (b?.error) msg = b.error; } catch { /* ignore */ }
      throw new Error(msg);
    }
    return await res.json();

  } catch (err) {
    clearTimeout(tid);
    if (err.name === 'AbortError') {
      throw new Error('The request timed out. Your work is safe — please try again.');
    }
    throw err;
  }
}

/* Demo shims — deterministic, labelled (T29) */
function callDemoAI(mode, payload) {
  const delay = ms => new Promise(r => setTimeout(r, ms));
  return delay(600).then(() => {
    switch (mode) {
      case 'followup': {
        const idx = Math.min(payload.questionIndex ?? 0, 2);
        return { question: DEMO.questions[idx] };
      }
      case 'extract_facts':
        return { memory: JSON.parse(JSON.stringify(DEMO.memory)) };
      case 'draft':
        return { draft: DEMO.draft };
      case 'propose_edit':
        return { before: 'waited for a moment that had not yet decided to arrive', after: 'waited.' };
      case 'check_conflict':
        return { conflict: false };
      default:
        return {};
    }
  });
}

/* ════════════════════════════════════════════════════
   LOCAL STORAGE  (T22–T24)
════════════════════════════════════════════════════ */
const STORAGE_KEY = 'kathaa_save_v2';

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
    savedAt: Date.now(),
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
    // Merge fields (never overwrite demoMode, loadingContext, pendingEdit)
    ['language','confirmedIdea','answers','skipped','memory','draft','draftNeedsReview','step']
      .forEach(k => { if (data[k] !== undefined) state[k] = data[k]; });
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

/* ════════════════════════════════════════════════════
   SCREEN NAVIGATION
════════════════════════════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => {
    s.hidden  = (s.id !== id);
    s.classList.toggle('active', s.id === id);
  });
  // Move focus to the first heading in the new screen (T30)
  requestAnimationFrame(() => {
    const el = document.querySelector(`#${id} h1, #${id} h2`);
    if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: false }); }
  });
}

/* ════════════════════════════════════════════════════
   LANGUAGE STRINGS
════════════════════════════════════════════════════ */
const STRINGS = {
  en: {
    welcomeBack:       "Welcome back. Let's continue your story.",
    thinkingFollowup:  "Thinking of a question for you…",
    thinkingDraft:     "Writing your draft…",
    thinkingEdit:      "Working on your change…",
    thinkingFacts:     "Noting what you said…",
    stepLabel:         n => `Question ${n} of 3`,
    saved:             "Story saved!",
    deleted:           "Saved story deleted.",
    changeAccepted:    "Change accepted.",
    changeRejected:    "Change rejected.",
    draftReady:        "Here's your draft. Feel free to correct anything.",
    memoryReady:       "Here's your Story Memory so far. Ready to create a draft?",
  },
  hi: {
    welcomeBack:       "वापसी पर स्वागत है। आपकी कहानी जारी रखते हैं।",
    thinkingFollowup:  "आपके लिए एक सवाल सोच रहे हैं…",
    thinkingDraft:     "आपका मसौदा लिख रहे हैं…",
    thinkingEdit:      "आपका बदलाव तैयार हो रहा है…",
    thinkingFacts:     "आपकी बात नोट कर रहे हैं…",
    stepLabel:         n => `सवाल ${n} / 3`,
    saved:             "कहानी सहेज ली गई!",
    deleted:           "सहेजी हुई कहानी हटा दी गई।",
    changeAccepted:    "बदलाव स्वीकार किया।",
    changeRejected:    "बदलाव अस्वीकार किया।",
    draftReady:        "यह रहा आपका मसौदा। कुछ सुधारना हो तो बताएं।",
    memoryReady:       "यह रही आपकी Story Memory। मसौदा बनाएं?",
  },
  'hi-en': {
    welcomeBack:       "Welcome back. Chalo apni kahani continue karte hain.",
    thinkingFollowup:  "Aapke liye ek sawaal soch rahe hain…",
    thinkingDraft:     "Aapka draft likh rahe hain…",
    thinkingEdit:      "Badlav ready ho raha hai…",
    thinkingFacts:     "Aapki baat note kar rahe hain…",
    stepLabel:         n => `Question ${n} of 3`,
    saved:             "Kahani save ho gayi!",
    deleted:           "Saved kahani delete ho gayi.",
    changeAccepted:    "Badlav accept kiya.",
    changeRejected:    "Badlav reject kiya.",
    draftReady:        "Yeh raha aapka draft. Kuch theek karna ho toh batao.",
    memoryReady:       "Yeh rahi Story Memory. Draft banana hai?",
  },
};

function t(key, ...args) {
  const s = STRINGS[state.language] ?? STRINGS.en;
  const v = s[key] ?? STRINGS.en[key];
  return typeof v === 'function' ? v(...args) : (v ?? key);
}

/* ════════════════════════════════════════════════════
   STORY MEMORY RENDERING  (T16)
════════════════════════════════════════════════════ */
const MEM_KEYS = ['characters','relationships','places','events','openQuestions'];
const MEM_IDS  = {
  characters:    'mem-characters',
  relationships: 'mem-relationships',
  places:        'mem-places',
  events:        'mem-events',
  openQuestions: 'mem-open',
};
const MEM_LABELS = {
  characters:    'Characters',
  relationships: 'Relationships',
  places:        'Places',
  events:        'Events',
  openQuestions: 'Open questions',
};

function renderMemory() {
  MEM_KEYS.forEach(key => {
    const ul = document.getElementById(MEM_IDS[key]);
    if (!ul) return;
    const items = state.memory[key] ?? [];
    ul.innerHTML = '';

    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'mem-empty';
      li.textContent = '—';
      ul.appendChild(li);
      return;
    }

    items.forEach((item, idx) => {
      const li   = document.createElement('li');
      const span = document.createElement('span');
      span.className = 'mem-item-text';
      span.textContent = item;

      // Inline edit input (hidden by default)
      const input = document.createElement('input');
      input.type        = 'text';
      input.className   = 'mem-item-input';
      input.value       = item;
      input.hidden      = true;
      input.setAttribute('aria-label', `Edit: ${item}`);

      const editBtn = document.createElement('button');
      editBtn.className   = 'mem-item-edit';
      editBtn.textContent = '✎';
      editBtn.setAttribute('aria-label', `Edit: ${item}`);
      editBtn.dataset.key = key;
      editBtn.dataset.idx = idx;

      const saveBtn = document.createElement('button');
      saveBtn.className   = 'mem-item-save';
      saveBtn.textContent = '✓';
      saveBtn.setAttribute('aria-label', 'Save edit');
      saveBtn.hidden = true;

      const delBtn = document.createElement('button');
      delBtn.className   = 'mem-item-delete';
      delBtn.textContent = '✕';
      delBtn.setAttribute('aria-label', `Delete: ${item}`);
      delBtn.dataset.key = key;
      delBtn.dataset.idx = idx;

      // Toggle into edit mode
      editBtn.addEventListener('click', () => {
        span.hidden  = true;
        input.hidden = false;
        editBtn.hidden = true;
        saveBtn.hidden = false;
        input.focus();
        input.select();
      });

      // Save inline edit  (T16, T21)
      const commitEdit = () => {
        const newVal = input.value.trim();
        if (newVal && newVal !== state.memory[key][idx]) {
          state.memory[key][idx] = newVal;
          flagDraftIfNeeded();   // T21
        }
        renderMemory();         // re-render from state
      };
      saveBtn.addEventListener('click', commitEdit);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
        if (e.key === 'Escape') renderMemory(); // cancel
      });

      // Delete  (T16, T21)
      delBtn.addEventListener('click', () => {
        if (!confirm(`Delete "${state.memory[key][idx]}"?`)) return;
        state.memory[key].splice(idx, 1);
        flagDraftIfNeeded();    // T21
        renderMemory();
      });

      li.appendChild(span);
      li.appendChild(input);
      li.appendChild(editBtn);
      li.appendChild(saveBtn);
      li.appendChild(delBtn);
      ul.appendChild(li);
    });
  });
}

/* T21 — flag draft for review when memory changes after draft exists */
function flagDraftIfNeeded() {
  if (state.draft) {
    state.draftNeedsReview = true;
    renderDraft();
  }
}

function renderSaveBar() {
  const btn = document.getElementById('btn-delete-save');
  if (btn) btn.hidden = !state.savedExists;
}

/* ════════════════════════════════════════════════════
   DRAFT RENDERING  (T19, T21)
════════════════════════════════════════════════════ */
function renderDraft() {
  const box        = document.getElementById('draft-box');
  const textEl     = document.getElementById('draft-text');
  const wcEl       = document.getElementById('word-count');
  const badge      = document.getElementById('draft-review-badge');
  const corrSec    = document.getElementById('correction-section');
  const createBtn  = document.getElementById('btn-create-draft');

  if (state.draft) {
    box.hidden = false;
    textEl.textContent = state.draft;
    const wc = state.draft.trim().split(/\s+/).filter(Boolean).length;
    wcEl.textContent = `${wc} words`;
    corrSec.hidden = false;
    createBtn.textContent = 'Rewrite draft';
  } else {
    box.hidden = true;
    corrSec.hidden = true;
    createBtn.textContent = 'Create draft';
  }
  if (badge) badge.hidden = !state.draftNeedsReview;
}

/* ════════════════════════════════════════════════════
   TOAST
════════════════════════════════════════════════════ */
function showToast(msg, durationMs = 2600) {
  let toast = document.getElementById('kathaa-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'kathaa-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    Object.assign(toast.style, {
      position: 'fixed', bottom: '1.5rem', left: '50%',
      transform: 'translateX(-50%)',
      background: 'var(--brown)', color: 'var(--cream)',
      fontFamily: 'var(--font-ui)', fontSize: '0.9rem', fontWeight: '600',
      padding: '0.65rem 1.25rem', borderRadius: 'var(--radius-md)',
      boxShadow: 'var(--shadow-md)', zIndex: '9999',
      opacity: '0', transition: 'opacity 0.2s', pointerEvents: 'none',
    });
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.opacity = '1';
  clearTimeout(toast._tid);
  toast._tid = setTimeout(() => { toast.style.opacity = '0'; }, durationMs);
}

/* ════════════════════════════════════════════════════
   LOADING / ERROR
════════════════════════════════════════════════════ */
function showLoading(msg = 'Thinking…', context = null) {
  document.getElementById('loading-label').textContent = msg;
  state.loadingContext = context;
  showScreen('screen-loading');
}

/* T15 — keep input, show "Try again" */
function showError(detail) {
  document.getElementById('error-detail').textContent =
    detail ?? "The AI service couldn't respond. Your work is safe — please try again.";
  showScreen('screen-error');
}

/* ════════════════════════════════════════════════════
   READ ALOUD  (T28)
════════════════════════════════════════════════════ */
function readAloud(text) {
  const msgEl = document.getElementById('voice-unavailable');
  if (!window.speechSynthesis) {
    msgEl.hidden = false;
    return;
  }

  const langCode = state.language === 'hi' ? 'hi-IN' : 'en-IN';
  const voices   = speechSynthesis.getVoices();
  const voice    =
    voices.find(v => v.lang === langCode)                       ||
    voices.find(v => v.lang.startsWith(langCode.split('-')[0])) ||
    voices.find(v => v.lang.startsWith('en'))                   ||
    null;

  if (!voice && state.language === 'hi') {
    msgEl.hidden = false;
    return;
  }
  msgEl.hidden = true;

  const utt = new SpeechSynthesisUtterance(text);
  if (voice) utt.voice = voice;
  utt.lang = langCode;
  utt.rate = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(utt);
}

/* ════════════════════════════════════════════════════
   UNCERTAIN NAME CHECK  (T18)
   Simple heuristic: flag names with unusual capitalisation
   patterns or very short strings that look like transcription
   errors (single consonant clusters, e.g. "Rzia", "Kamml").
════════════════════════════════════════════════════ */
function findUncertainNames(text) {
  // Match capitalised words (potential proper names) that look mis-transcribed:
  // e.g. two consonants in a row at start, or repeated letters not in common words
  const candidates = [];
  const words = text.match(/\b[A-Z][a-z]{1,12}\b/g) ?? [];
  const commonWords = new Set([
    'The','A','An','In','On','At','By','To','Of','Or','And','But',
    'She','He','They','We','I','My','Her','His','Their','Our',
    'Is','Was','Were','Be','Been','Being','Have','Has','Had',
    'Do','Did','Done','Will','Would','Could','Should','May','Might',
    'That','This','These','Those','Which','Who','What','When','Where',
  ]);
  words.forEach(w => {
    if (commonWords.has(w)) return;
    // Flag: doubled consonant at start, or unusual digraph
    if (/^[^aeiouAEIOU]{2,}/.test(w) || /(.)\1{2,}/.test(w)) {
      candidates.push(w);
    }
  });
  return [...new Set(candidates)];
}

/* ════════════════════════════════════════════════════
   CONFLICT CHECK  (T17)
   Uses the check_conflict API mode.
   Only checks characters against characters (the most
   likely meaningful conflict). Skips if lists are empty.
   Adds a small delay between calls to avoid rate limits.
════════════════════════════════════════════════════ */
async function checkAndMergeMemory(newMemory) {
  // Only run conflict check on characters — the most user-visible category.
  // For other categories, just merge (deduplication is enough).
  const CONFLICT_KEYS = ['characters']; // extend if needed
  const MERGE_KEYS    = ['relationships','places','events','openQuestions'];

  // Merge non-conflict keys immediately
  MERGE_KEYS.forEach(key => {
    const incoming = newMemory[key] ?? [];
    incoming.forEach(item => {
      if (item && !state.memory[key].includes(item)) state.memory[key].push(item);
    });
  });

  // Conflict-check characters with a 300 ms gap between calls
  for (const key of CONFLICT_KEYS) {
    const incoming = newMemory[key] ?? [];
    const existing = state.memory[key] ?? [];

    for (const newItem of incoming) {
      if (!newItem) continue;
      if (existing.includes(newItem)) continue;

      let conflicted = false;

      // Only check against existing items (max 3 to stay under rate limit)
      const toCheck = existing.slice(0, 3);
      for (const oldItem of toCheck) {
        try {
          await sleep(300); // 300 ms between Groq calls to avoid 429
          const result = await callAI('check_conflict', {
            existingFact: oldItem,
            newFact:      newItem,
          });
          if (result?.conflict) {
            conflicted = true;
            await showConflictUI({ key, old: oldItem, new: newItem });
            break;
          }
        } catch {
          // 429 or other error — skip conflict check, just merge
          state.memory[key].push(newItem);
          conflicted = true;
          break;
        }
      }

      if (!conflicted) {
        state.memory[key].push(newItem);
      }
    }
  }

  renderMemory();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

let _conflictResolve = null;

function showConflictUI(conflict) {
  return new Promise(resolve => {
    _conflictResolve = keepNew => {
      if (keepNew) {
        const arr = state.memory[conflict.key];
        const idx = arr.indexOf(conflict.old);
        if (idx !== -1) {
          arr[idx] = conflict.new;   // replace old with new
        } else {
          arr.push(conflict.new);    // old already removed somehow
        }
      }
      // If keeping old, do nothing (new item is already excluded)
      _conflictResolve = null;
      document.getElementById('conflict-panel').hidden = true;
      renderMemory();
      resolve();
    };

    const panel   = document.getElementById('conflict-panel');
    const descEl  = document.getElementById('conflict-desc');
    descEl.innerHTML = `<strong>Original:</strong> ${escHtml(conflict.old)}<br><strong>New:</strong> ${escHtml(conflict.new)}`;
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    document.getElementById('btn-keep-old').focus();
  });
}

function escHtml(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ════════════════════════════════════════════════════
   QUESTION FLOW  (T10)
   Exactly 3, in order: character → setting → conflict
════════════════════════════════════════════════════ */
const Q_KEYS = ['character', 'setting', 'conflict'];

function currentQuestionIndex() {
  // First key where answer is null AND not skipped
  return Q_KEYS.findIndex(k => state.answers[k] === null && !state.skipped[k]);
}

async function startQuestion(idx) {
  if (idx < 0 || idx >= 3) {
    goToStoryScreen();
    return;
  }
  showLoading(t('thinkingFollowup'), 'followup');
  try {
    const { question } = await callAI('followup', {
      confirmedIdea: state.confirmedIdea,
      answers:       state.answers,
      skipped:       state.skipped,
      questionIndex: idx,
    });
    document.getElementById('step-indicator').textContent   = t('stepLabel', idx + 1);
    document.getElementById('ai-question-text').textContent = question;
    document.getElementById('question-heading').textContent = question;
    document.getElementById('answer-input').value           = '';
    document.getElementById('error-empty-answer').hidden    = true;
    showScreen('screen-question');
  } catch (err) {
    showError(err.message);
  }
}

function goToStoryScreen() {
  renderMemory();
  renderDraft();
  renderSaveBar();
  document.getElementById('ai-message').textContent =
    state.draft ? t('draftReady') : t('memoryReady');
  // Hide conflict panel if visible
  document.getElementById('conflict-panel').hidden = true;
  // Hide proposed change panel
  document.getElementById('proposed-change-panel').hidden = true;
  showScreen('screen-story');
}

/* ════════════════════════════════════════════════════
   CONFIRM STEP  (T4)
════════════════════════════════════════════════════ */
function goToConfirm(text, context) {
  state.pendingText    = text;
  state.confirmContext = context;
  document.getElementById('confirm-text').value = text;
  showScreen('screen-confirm');
  document.getElementById('confirm-text').focus();
}

async function handleConfirmUseThis() {
  const text = document.getElementById('confirm-text').value.trim();
  if (!text) return;
  state.pendingText = text; // accept any in-box edits

  const ctx = state.confirmContext;

  // ── IDEA confirmed ──
  if (ctx === 'idea') {
    state.confirmedIdea = text;
    showLoading(t('thinkingFacts'), 'extract_idea');
    try {
      const { memory } = await callAI('extract_facts', { text });
      if (memory) await checkAndMergeMemory(memory);
    } catch { /* non-fatal */ }
    await startQuestion(0);

  // ── ANSWER confirmed (Q1–Q3) ──
  } else if (ctx === 'q1' || ctx === 'q2' || ctx === 'q3') {
    const qIdx = parseInt(ctx[1], 10) - 1;
    const key  = Q_KEYS[qIdx];
    state.answers[key] = text;

    // T18 — check for uncertain names before extracting facts
    const uncertain = findUncertainNames(text);
    if (uncertain.length > 0) {
      await showNameConfirmUI(uncertain, text, ctx);
      return; // name confirm will re-call after user action
    }

    showLoading(t('thinkingFacts'), 'extract_ans');
    try {
      const { memory } = await callAI('extract_facts', { text });
      if (memory) await checkAndMergeMemory(memory);
    } catch { /* non-fatal */ }

    // Next unanswered question (after current)
    const next = Q_KEYS.findIndex((k, i) => i > qIdx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);

  // ── EDIT/CORRECTION confirmed ──
  } else if (ctx === 'edit') {
    showLoading(t('thinkingEdit'), 'edit');
    try {
      const { before, after } = await callAI('propose_edit', {
        draft:      state.draft,
        correction: text,
      });
      state.pendingEdit = { before, after };
      document.getElementById('change-before-text').textContent = before || '(no specific phrase matched)';
      document.getElementById('change-after-text').textContent  = after;
      document.getElementById('proposed-change-panel').hidden   = false;
      document.getElementById('correction-section').hidden      = true;
      goToStoryScreen();
    } catch (err) {
      showError(err.message);
    }
  }
}

/* ════════════════════════════════════════════════════
   UNCERTAIN NAME UI  (T18)
   Show the name and ask user to confirm spelling before saving.
════════════════════════════════════════════════════ */
function showNameConfirmUI(names, answerText, confirmCtx) {
  return new Promise(resolve => {
    // Build a small inline modal overlay
    const overlay = document.createElement('div');
    overlay.id = 'name-confirm-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'name-confirm-title');
    overlay.style.cssText = `
      position:fixed;inset:0;background:rgba(44,26,14,0.55);
      display:flex;align-items:center;justify-content:center;z-index:800;
      padding:1rem;
    `;

    const box = document.createElement('div');
    box.style.cssText = `
      background:var(--cream);border-radius:var(--radius-lg);
      padding:1.5rem;max-width:420px;width:100%;
      box-shadow:var(--shadow-md);display:flex;flex-direction:column;gap:1rem;
    `;

    const title = document.createElement('h3');
    title.id = 'name-confirm-title';
    title.style.cssText = 'font-size:1.1rem;color:var(--brown);';
    title.textContent = 'Please check the spelling';

    const desc = document.createElement('p');
    desc.style.cssText = 'font-size:0.95rem;color:var(--text-muted);line-height:1.6;';
    desc.textContent = `We noticed: ${names.join(', ')}. Is the spelling correct?`;

    const inputWrap = document.createElement('div');
    inputWrap.style.cssText = 'display:flex;flex-direction:column;gap:0.4rem;';

    names.forEach(name => {
      const label = document.createElement('label');
      label.style.cssText = 'font-size:0.85rem;font-weight:600;color:var(--brown-mid);';
      label.textContent = name;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = name;
      inp.className = 'story-textarea';
      inp.style.cssText = 'padding:0.5rem 0.75rem;font-size:1rem;';
      inp.setAttribute('aria-label', `Correct spelling for ${name}`);
      inp.dataset.originalName = name;
      label.appendChild(inp);
      inputWrap.appendChild(label);
    });

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:0.75rem;flex-wrap:wrap;';

    const confirmBtn = document.createElement('button');
    confirmBtn.className   = 'btn-primary';
    confirmBtn.textContent = 'Spelling is correct';

    const editBtn = document.createElement('button');
    editBtn.className   = 'btn-secondary';
    editBtn.textContent = 'Use corrected spelling';

    confirmBtn.addEventListener('click', () => {
      overlay.remove();
      resolve({ corrected: false, answerText, confirmCtx });
      continueAfterNameCheck(answerText, confirmCtx);
    });

    editBtn.addEventListener('click', () => {
      let correctedText = answerText;
      inputWrap.querySelectorAll('input').forEach(inp => {
        const original = inp.dataset.originalName;
        const corrected = inp.value.trim();
        if (corrected && corrected !== original) {
          correctedText = correctedText.replaceAll(original, corrected);
        }
      });
      overlay.remove();
      resolve({ corrected: true, answerText: correctedText, confirmCtx });
      continueAfterNameCheck(correctedText, confirmCtx);
    });

    btnRow.appendChild(confirmBtn);
    btnRow.appendChild(editBtn);
    box.appendChild(title);
    box.appendChild(desc);
    box.appendChild(inputWrap);
    box.appendChild(btnRow);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    confirmBtn.focus();
  });
}

async function continueAfterNameCheck(text, confirmCtx) {
  const qIdx = parseInt(confirmCtx[1], 10) - 1;
  showLoading(t('thinkingFacts'), 'extract_ans');
  try {
    const { memory } = await callAI('extract_facts', { text });
    if (memory) await checkAndMergeMemory(memory);
  } catch { /* non-fatal */ }
  const next = Q_KEYS.findIndex((k, i) => i > qIdx && state.answers[k] === null && !state.skipped[k]);
  await startQuestion(next >= 0 ? next : 3);
}

/* ════════════════════════════════════════════════════
   DRAFT  (T19)
════════════════════════════════════════════════════ */
async function createDraft() {
  showLoading(t('thinkingDraft'), 'draft');
  try {
    const { draft } = await callAI('draft', {
      confirmedIdea: state.confirmedIdea,
      answers:       state.answers,
      memory:        state.memory,
    });
    state.draft            = draft;
    state.draftNeedsReview = false;
    goToStoryScreen();
  } catch (err) {
    showError(err.message);
  }
}

/* ════════════════════════════════════════════════════
   DEMO MODE  (T29)
   Clearly labelled; never presented as live AI.
════════════════════════════════════════════════════ */
function activateDemoMode() {
  state.demoMode = true;
  document.getElementById('demo-badge').hidden = false;
  state.confirmedIdea    = DEMO.idea;
  state.answers          = { ...DEMO.answers };
  state.memory           = JSON.parse(JSON.stringify(DEMO.memory));
  state.draft            = DEMO.draft;
  state.draftNeedsReview = false;

  document.getElementById('ai-message').textContent =
    '[Scripted demo — not live AI] Here\'s a fixed example story.';
  goToStoryScreen();
}

/* ════════════════════════════════════════════════════
   BOOT
════════════════════════════════════════════════════ */
function boot() {
  const hasSave = loadFromStorage();
  renderSaveBar();
  checkBackend();

  const btnCont = document.getElementById('btn-continue');
  if (btnCont) {
    btnCont.disabled = !hasSave;
    btnCont.setAttribute('aria-disabled', String(!hasSave));
  }

  // Voices load asynchronously in some browsers
  if (window.speechSynthesis) {
    speechSynthesis.onvoiceschanged = () => {}; // trigger load
  }
}

async function checkBackend() {
  try {
    const res = await fetch(`${API_BASE}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`health check ${res.status}`);
  } catch (err) {
    console.info('Kathaa: backend unreachable at startup.', err.message);
    // T15: never auto-activate demo — only offer it via error screen
    if (!state.confirmedIdea) {
      const banner = document.querySelector('.notice-banner');
      if (banner) {
        const note       = document.createElement('span');
        note.style.cssText = 'margin-left:.5rem;font-weight:700;';
        note.textContent   = '⚠ AI service unreachable.';
        banner.appendChild(note);
      }
    }
  }
}

/* ════════════════════════════════════════════════════
   EVENT WIRING
════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {

  /* ── Language buttons (T2) ── */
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

  /* ── Home: Start my story ── */
  document.getElementById('btn-start').addEventListener('click', () => {
    const lang     = state.language;
    const demo     = state.demoMode;
    const saveFlag = state.savedExists;
    state          = INITIAL_STATE();
    state.language    = lang;
    state.demoMode    = demo;
    state.savedExists = saveFlag;
    if (demo) document.getElementById('demo-badge').hidden = false;
    document.getElementById('story-input').value = '';
    showScreen('screen-prompt');
    document.getElementById('story-input').focus();
  });

  /* ── Home: Continue saved story (T23) ── */
  document.getElementById('btn-continue').addEventListener('click', () => {
    if (!state.savedExists) return;
    loadFromStorage();
    document.getElementById('ai-message').textContent = t('welcomeBack');
    goToStoryScreen();
  });

  /* ── Prompt: Next → ── */
  document.getElementById('btn-submit-idea').addEventListener('click', () => {
    const val   = document.getElementById('story-input').value.trim();
    const errEl = document.getElementById('error-empty');
    if (!val) {
      // T25 exact message: empty input
      errEl.hidden = false;
      document.getElementById('story-input').focus();
      return;
    }
    errEl.hidden = true;
    goToConfirm(val, 'idea');
  });

  /* ── Confirm: Use this (T4) ── */
  document.getElementById('btn-use-this').addEventListener('click', handleConfirmUseThis);

  /* ── Confirm: Correct it ── */
  document.getElementById('btn-correct-it').addEventListener('click', () => {
    const ctx = state.confirmContext;
    if (ctx === 'idea') {
      showScreen('screen-prompt');
      document.getElementById('story-input').focus();
    } else if (ctx?.startsWith('q')) {
      showScreen('screen-question');
      document.getElementById('answer-input').focus();
    } else if (ctx === 'edit') {
      goToStoryScreen();
    }
  });

  /* ── Question: Next → ── */
  document.getElementById('btn-submit-answer').addEventListener('click', () => {
    const val   = document.getElementById('answer-input').value.trim();
    const errEl = document.getElementById('error-empty-answer');
    const noiseTip = document.getElementById('noise-tip');

    if (!val) {
      // T25 exact message: empty input
      errEl.hidden = false;
      if (noiseTip) noiseTip.hidden = false;
      document.getElementById('answer-input').focus();
      return;
    }
    errEl.hidden = true;

    // T26 noise tip: show passively if answer is suspiciously short (1 word)
    // — never claim to detect noise, just offer the tip
    if (noiseTip) noiseTip.hidden = val.split(/\s+/).length > 1;

    const idx = currentQuestionIndex();
    goToConfirm(val, `q${idx + 1}`);
  });

  /* ── Question: Skip ── */
  document.getElementById('btn-skip').addEventListener('click', async () => {
    const idx = currentQuestionIndex();
    if (idx < 0) return;
    state.skipped[Q_KEYS[idx]] = true;
    const next = Q_KEYS.findIndex((k, i) => i > idx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);
  });

  /* ── Question: I don't know ── */
  document.getElementById('btn-dont-know').addEventListener('click', async () => {
    const idx = currentQuestionIndex();
    if (idx < 0) return;
    state.skipped[Q_KEYS[idx]] = true;
    const next = Q_KEYS.findIndex((k, i) => i > idx && state.answers[k] === null && !state.skipped[k]);
    await startQuestion(next >= 0 ? next : 3);
  });

  /* ── Read aloud (T28) ── */
  document.getElementById('btn-read-aloud').addEventListener('click', () => {
    const text = document.getElementById('ai-message').textContent;
    if (text) readAloud(text);
  });

  /* ── Create / rewrite draft (T19) ── */
  document.getElementById('btn-create-draft').addEventListener('click', createDraft);

  /* ── Propose edit (T20) ── */
  document.getElementById('btn-propose-edit').addEventListener('click', () => {
    const correction = document.getElementById('correction-input').value.trim();
    if (!correction) return;
    goToConfirm(correction, 'edit');
  });

  /* ── Accept change (T20) ── */
  document.getElementById('btn-accept-change').addEventListener('click', () => {
    if (state.pendingEdit) {
      const { before, after } = state.pendingEdit;
      if (before) {
        state.draft = state.draft.replace(before, after);
      } else {
        // No verbatim match — append the correction as a note
        state.draft = state.draft + '\n\n[Correction: ' + after + ']';
      }
      state.pendingEdit = null;
    }
    document.getElementById('proposed-change-panel').hidden = true;
    document.getElementById('correction-input').value       = '';
    document.getElementById('correction-section').hidden    = false;
    renderDraft();
    showToast(t('changeAccepted'));
  });

  /* ── Reject change (T20) ── */
  document.getElementById('btn-reject-change').addEventListener('click', () => {
    state.pendingEdit = null;
    document.getElementById('proposed-change-panel').hidden = true;
    document.getElementById('correction-section').hidden    = false;
    showToast(t('changeRejected'));
  });

  /* ── Conflict: Keep original (T17) ── */
  document.getElementById('btn-keep-old').addEventListener('click', () => {
    if (_conflictResolve) _conflictResolve(false);
  });
  /* ── Conflict: Use new version ── */
  document.getElementById('btn-keep-new').addEventListener('click', () => {
    if (_conflictResolve) _conflictResolve(true);
  });

  /* ── Save story (T22) ── */
  document.getElementById('btn-save').addEventListener('click', () => {
    saveToStorage();
    showToast(t('saved'));
  });

  /* ── Delete saved story (T24) ── */
  document.getElementById('btn-delete-save').addEventListener('click', () => {
    if (!confirm('Delete your saved story? This cannot be undone.')) return;
    deleteSave();
    showToast(t('deleted'));
  });

  /* ── Error screen: Try again (T15) ── */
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

  /* ── Error screen: Scripted demo (T29) ── */
  document.getElementById('btn-use-demo').addEventListener('click', activateDemoMode);

  /* ── Cancel loading ── */
  document.getElementById('btn-cancel-load').addEventListener('click', () => {
    if (state.confirmedIdea) {
      goToStoryScreen();
    } else {
      showScreen('screen-prompt');
    }
  });

  /* ── Initial render ── */
  boot();
  showScreen('screen-home');
});
