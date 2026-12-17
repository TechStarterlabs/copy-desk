# Things Razeen needs to supply or do

Each slot already exists and works while it's empty. Tick an item off when it's done.

## Before anyone can sign in locally
- [ ] **Google OAuth origin.** Go to Google Cloud Console → APIs & Services → Credentials, and open the OAuth client
      whose ID is `GOOGLE_CLIENT_ID` (the same one the CRO Audit tool uses). Under *Authorized JavaScript origins*,
      add `http://localhost:5174`, save, and wait a few minutes.
      Until then, Google shows "Error 400: origin_mismatch".
      Production (`https://automation.thestarterlabs.com`) is already listed for the CRO Audit tool and covers
      `/copy-desk` too.

## Content
- [ ] `prompts/system.md`: the chatbot system prompt. While it's empty, the model gets only a one-line framing plus
      the brand context (brief, guidelines, latest audit, who's asking).
- [ ] `prompts/output-rules.md`: the rules the refine step applies to every reply (house style, words to avoid,
      formatting). While it's empty, the refine step is skipped. Both files are re-read for every message, so no
      restart is needed.
- [ ] **PageSpeed Insights key** → `PAGESPEED_API_KEY` in `.env` (free). Google Cloud Console → APIs & Services →
      Credentials → Create API key, then enable the *PageSpeed Insights API*. Until then, the "Page speed" audit task
      says it couldn't measure. Google's shared allowance was used up (HTTP 429) when tested.
- [ ] Look over the audit tasks in `server/audit-tasks.js` (names, groups, what each asks the AI). The checklist is
      hidden now; "Fixed moments" and "Unfixed moments" have no audit task yet. Tell me what they should produce.
- [ ] Check the first few audits against what you know of those sites (sources are real pages, but judge the advice).

- [ ] Check the first few AI-made brand guidelines and briefs against what you know of those brands. The AI only uses
      what the website, PDF or notes say, but its wording and emphasis are worth a human look.

## Going live (automation.thestarterlabs.com/copy-desk)
- [x] On the VPS: `npx playwright install --with-deps chromium` (needed for "I have nothing" and for the guideline PDFs).
- [x] Create the production `tsl_copy` database and user on the VPS (Docker `copy-desk-db`, 127.0.0.1:5444).
- [x] Set up the app, PM2 and Nginx (README.md → Production). Port 3016, `BASE_PATH=/copy-desk`.
- [x] Auto-deploy workflow (.github/workflows/deploy.yml). Still to do: create the GitHub repo and set its secrets.
