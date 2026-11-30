# Kathaa — Your story begins with your voice

Kathaa is a mobile-friendly story thinking partner that helps creators develop their own story through guided questions. Users dictate with [Wispr Flow](https://wisprflow.ai/) (a separate app) or type into the text box; the app asks three targeted questions, builds a Story Memory, and produces a short draft — all without adding ideas the user didn't provide.

---

## Quick start (local)

**Prerequisites:** Node ≥ 18

```bash
# 1. Clone
git clone https://github.com/<your-org>/kathaa.git
cd kathaa

# 2. Install backend dependencies
cd backend && npm install && cd ..

# 3. Set your AI key
cp .env.example .env
# Then edit .env and add your AI_API_KEY

# 4. Start the backend
cd backend && node server.js &

# 5. Open the frontend
# Open frontend/index.html in your browser, or run a static server:
npx serve frontend -p 5173
```

Open `http://localhost:5173` in your browser.

---

## What it does

1. Choose reply language (English / हिन्दी / Hinglish).
2. Dictate or type a story idea.
3. Confirm your words before anything is used.
4. Answer three questions (character, setting, conflict) one at a time.
5. Review the Story Memory panel — editable and deletable.
6. Generate a 150–250 word draft that uses only your confirmed facts.
7. Correct the draft; accept or reject each proposed change.
8. Save everything to `localStorage`; reopen and continue.

---

## Stack

| Layer | Choice |
|-------|--------|
| Frontend | Single-page HTML + CSS + vanilla JS (mobile-first) |
| Backend | Node/Express, one `/api/ai` endpoint |
| Model | Gemini 2.0 Flash (or any OpenAI-compatible model) |
| Storage | `localStorage` (browser) |
| Deploy | Vercel / Render (key set as env variable — never in the repo) |

---

## Scripted demo mode

If the backend is unreachable, the app offers a **Scripted demo** that plays through a fixed example story. The label "Scripted demo — not live AI" is shown at all times in that mode. It is not a real AI session.

---

## Running tests

See [`TEST_REPORT.md`](TEST_REPORT.md) for the full acceptance-test table and results.

---

## Limits and known gaps

- Voice input depends on Wispr Flow being installed and configured separately. The app itself does not record audio.
- Hindi `speechSynthesis` voice availability varies by device. The app shows a message when no suitable voice is found.
- Save/reopen uses `localStorage`; clearing browser data removes the saved story.
- No login, no server-side persistence, no marketplace.

---

## Privacy notice

Your story text is sent to a third-party AI service to generate follow-up questions and your draft. See your AI provider's privacy policy for details.

---

## Repository secrets check

```bash
# Verify no key is in git history
git log -p | grep -i "api_key\|api-key\|secret"
```

Expected output: nothing.
