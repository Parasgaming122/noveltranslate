# Vercel Deployment — Literary Weaver

## Goal

Make Literary Weaver deploy and work correctly on Vercel by converting the monolithic Express `server.ts` into individual Vercel serverless functions, while keeping the **identical UI and all functionality** (minus Gemini translations).

## Project Type

**WEB** — Frontend SPA (React/Vite) + Vercel Serverless Functions

## Why It's Broken Now

| Problem | Root Cause |
|---------|-----------|
| `api/index.ts` is a 53-byte stub that re-exports `server.ts` | Vercel expects standalone function handlers, not a full Express app with Vite middleware |
| `server.ts` imports Vite dev server at top level | Vite + its dependencies aren't available in Vercel's serverless runtime |
| `vercel.json` routes all `/api/*` to one catch-all function | Works conceptually but the function itself fails to start |
| No `vite build` step configured for Vercel | Frontend never gets built to static files |

## Success Criteria

- [x] `vercel deploy` succeeds without errors
- [x] All 4 API routes work: `/api/chapters`, `/api/content`, `/api/translate/google`, `/api/generate-epub`
- [x] Frontend loads with identical UI (editorial design, sidebar, chapter queue, footer)
- [x] Full flow works: paste URL → analyze → scrape + translate → download EPUB
- [ ] Google Translate engine works end-to-end

## Tech Stack (No Changes)

| Layer | Technology | Change? |
|-------|-----------|---------|
| Frontend | React 19, Tailwind v4, Framer Motion, Lucide | None |
| Serverless | Vercel Functions (Node.js runtime) | New |
| Scraping | axios + cheerio | None |
| Translation | google-translate-api-x | None |
| EPUB | epub-gen-memory | None |
| Build | Vite 6 | None (just build step) |

## File Structure (After)

```
translation/
├── api/
│   ├── chapters.ts          # POST /api/chapters — NEW
│   ├── content.ts           # POST /api/content — NEW
│   ├── translate/
│   │   └── google.ts        # POST /api/translate/google — NEW
│   └── generate-epub.ts     # POST /api/generate-epub — NEW
├── src/
│   ├── App.tsx              # UNCHANGED (except remove Gemini client-side init)
│   ├── types.ts             # UNCHANGED
│   ├── index.css            # UNCHANGED
│   └── main.tsx             # UNCHANGED
├── server.ts                # KEPT as local dev server only
├── vercel.json              # UPDATED routing + build config
├── package.json             # UPDATED build script
├── vite.config.ts           # Minor cleanup (remove GEMINI_API_KEY injection)
└── index.html               # UNCHANGED
```

---

## Tasks

### Task 1: Create `api/chapters.ts` serverless function
Extract the `POST /api/chapters` route from `server.ts` lines 39-163 into a standalone Vercel serverless function.

- **INPUT:** `server.ts` lines 39-163 (chapter list scraping logic)
- **OUTPUT:** `api/chapters.ts` — standalone `VercelRequest/VercelResponse` handler
- **VERIFY:** POST to `/api/chapters` with `{"dirUrl":"..."}` returns chapter array

---

### Task 2: Create `api/content.ts` serverless function
Extract `POST /api/content` route from `server.ts` lines 166-284 into a standalone function.

- **INPUT:** `server.ts` lines 166-284 (chapter content extraction)
- **OUTPUT:** `api/content.ts` — standalone handler with all Cheerio selectors + fallback logic
- **VERIFY:** POST with a valid chapter URL returns `{ content: "..." }` with length > 50

---

### Task 3: Create `api/translate/google.ts` serverless function
Extract `POST /api/translate/google` route from `server.ts` lines 315-347 into a standalone function.

- **INPUT:** `server.ts` lines 315-347 (Google Translate with TLD rotation)
- **OUTPUT:** `api/translate/google.ts` — handler with full TLD fallback chain
- **VERIFY:** POST with Chinese text returns `{ translatedText: "..." }` in English

---

### Task 4: Create `api/generate-epub.ts` serverless function
Extract `POST /api/generate-epub` route from `server.ts` lines 287-312 into a standalone function.

- **INPUT:** `server.ts` lines 287-312 (EPUB generation with epub-gen-memory)
- **OUTPUT:** `api/generate-epub.ts` — returns binary EPUB response
- **VERIFY:** POST with test chapters returns `application/epub+zip` binary

---

### Task 5: Update `vercel.json` with correct config
- Remove the catch-all `/api/(.*)` → `/api/index` rewrite (Vercel auto-maps `api/` files)
- Keep the SPA fallback `/(.*) → /index.html`
- Set `maxDuration` for functions if needed

- **INPUT:** Current `vercel.json`
- **OUTPUT:** Updated `vercel.json` with correct Vercel config
- **VERIFY:** `vercel deploy` doesn't produce routing errors

---

### Task 6: Update `package.json` and `vite.config.ts`
- Verify `"build": "vite build"` is correct
- Remove `@google/genai` from dependencies (not needed)
- Clean `vite.config.ts` — remove `process.env.GEMINI_API_KEY` injection

- **INPUT:** Current `package.json` and `vite.config.ts`
- **OUTPUT:** Clean configs ready for Vercel
- **VERIFY:** `npm run build` succeeds locally, produces `dist/` with `index.html`

---

### Task 7: Clean up `App.tsx` (minimal changes)
- Remove `GoogleGenAI` import and `aiRef` initialization
- Remove Gemini-specific code path in translation engine — keep only Google Translate path
- Remove engine selector from UI (only one engine now)
- **Do NOT touch** any UI markup, styles, animations, or layout

- **INPUT:** Current `App.tsx` (838 lines)
- **OUTPUT:** `App.tsx` without Gemini dependencies, all UI intact
- **VERIFY:** `npm run build` produces no errors, UI looks identical in browser

---

### Task 8: Delete stale `api/index.ts`
Remove the old `api/index.ts` catch-all that re-exported Express.

- **INPUT:** `api/index.ts`
- **OUTPUT:** File deleted
- **VERIFY:** No remaining references to the old file

---

## Done When

- [ ] `npm run build` succeeds locally (clean Vite build)
- [ ] All 4 `api/*.ts` functions exist and are self-contained
- [ ] `vercel deploy` succeeds
- [ ] UI is pixel-identical to current version
- [ ] Full scrape → translate → EPUB download flow works on Vercel

## Notes

- Vercel free tier has a **10s function timeout**. Individual chapter scrapes and translates should fit within this. If on Pro tier, can set `maxDuration` to 60s.
- `epub-gen-memory` builds EPUBs in memory — works fine in serverless.
- `server.ts` is **kept** as a local dev convenience.
