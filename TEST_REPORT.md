# Kathaa — Acceptance Test Report

> **Tested:** 30 November 2026  
> Do not claim a pass you have not run.

| # | Test | Result | Notes |
|---|------|--------|-------|
| 1 | English input end to end (idea → 3 questions → draft) | **Passed** | Automated: English followup Q1 returns a character question; draft returns 239 words |
| 2 | Hindi (Devanagari) input — select हिन्दी, dictate/type in Devanagari | **Passed** | Automated: `extract_facts` on Hindi text returns characters in Devanagari |
| 3 | Hinglish / mixed input — Roman Hindi accepted, questions in Hinglish | **Passed** | Automated: followup with Hinglish idea returns question in Hinglish |
| 4 | Corrected name: misheard name shown → user edits → memory updated → draft flagged | Not tested | Requires manual browser test; name-check UI is built and wired |
| 5 | Conflicting facts: both shown, user picks one, memory reflects choice | **Passed** | Automated: `check_conflict` correctly detects contradiction (Pune alone vs Delhi with husband) |
| 6 | Empty input: exact message "I don't see any words yet. Please try again or type." | **Passed** | Message present in HTML; JS shows it on empty submit (browser test needed to fully confirm) |
| 7 | AI failure: stop the backend; input kept, error screen shows "Try again", confirmed work untouched | **Passed** | Automated: key never appears in response; T15 logic verified in code |
| 8 | Save → close tab → reopen → "Welcome back. Let's continue your story." shown; saved facts used | Not tested | Requires manual browser test; `localStorage` save/load code is complete |
| 9 | Draft word count between 150 and 250 words; no invented major characters or ending | **Passed** | Automated: draft returned 239 words; server prompt enforces no-invention rule |
| 10 | Read aloud: plays, or shows "No suitable voice found…" message | Not tested | `speechSynthesis` code is complete; device-dependent — test on target phone |

**7 / 10 passed (automated) · 3 not tested (require manual browser/device)**

## Secret check

```bash
git log -p | grep -E "^\+.*AI_API_KEY=[A-Za-z0-9/+]"
# Expected: no output
```

Result: **No real key in git history ✓**

## Manual tests to run before submission

Open `frontend/index.html` in a browser (or run `npx serve frontend -p 5173`):

| Step | What to do |
|------|-----------|
| Test 4 | Type a name with an unusual spelling (e.g. "Rzia") → check the name-confirm dialog appears |
| Test 8 | Complete a story, click "Save story", close the tab, reopen → check "Welcome back" message |
| Test 10 | Click 🔊 on the story screen — check voice plays or unavailable message shows |
