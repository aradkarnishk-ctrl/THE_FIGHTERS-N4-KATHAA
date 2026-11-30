# Kathaa — Acceptance Test Report

> **Instructions:** Run each test, then update the Result column with **Passed**, **Failed**, or **Not tested**.  
> Do not claim a pass you have not run.

| # | Test | Result | Notes |
|---|------|--------|-------|
| 1 | English input end to end (idea → 3 questions → draft) | Not tested | |
| 2 | Hindi (Devanagari) input — select हिन्दी, dictate/type in Devanagari | Not tested | |
| 3 | Hinglish / mixed input — Roman Hindi accepted, questions in Hinglish | Not tested | |
| 4 | Corrected name: misheard name shown → user edits → memory updated → draft flagged | Not tested | |
| 5 | Conflicting facts: both shown, user picks one, memory reflects choice | Not tested | |
| 6 | Empty input: exact message "I don't see any words yet. Please try again or type." | Not tested | |
| 7 | AI failure: stop the backend; input kept in state, error screen says "Try again", confirmed work untouched | Not tested | |
| 8 | Save → close tab → reopen → "Welcome back. Let's continue your story." shown; saved facts used in next question | Not tested | |
| 9 | Draft word count between 150 and 250 words; no invented major characters or invented ending | Not tested | |
| 10 | Read aloud: plays, or shows "No suitable voice found…" message | Not tested | |

## Secret check

```bash
git log -p | grep -i "api_key\|api-key\|secret" | grep -v "AI_API_KEY=$\|AI_API_KEY to\|api_key\|no secrets\|secret-free"
```

Expected output: nothing.

## Notes
- Tests 1–3 and 6–10 can be run against the live server locally.
- Test 4 (corrected name) requires dictating or typing a name that triggers the uncertain-name heuristic (e.g. "Rzia" or "Kamml").
- Test 5 (conflicting facts) requires entering two answers that contradict each other (e.g. "Kamla lives alone in Pune" then "Kamla lives with her daughter in Mumbai").
- Test 7 (AI failure): stop the backend (`kill <PID>`), try to proceed; restart and re-test.
