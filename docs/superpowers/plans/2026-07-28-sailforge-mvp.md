# SailForge MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a self-hosted MVP that moves material from ingestion through localized copy, selectable TTS, review, and Postiz-ready publication.

**Architecture:** A dependency-free Node.js HTTP service serves a browser workspace and persists JSON plus files locally. Small connector modules isolate external providers, while a campaign service owns workflow state and keeps dry-run fallbacks available.

**Tech Stack:** Node.js 22 ESM, built-in `node:test`, browser HTML/CSS/JavaScript, optional FFmpeg, external HTTP APIs.

## Global Constraints

- Runtime dependencies: zero.
- External provider secrets are environment-only and are never returned by the API.
- Supported TTS providers are exactly `fish`, `minimax`, `xiaomi`, and `local`.
- Publishing is dry-run unless Postiz is explicitly configured.
- MediaCrawler is import-only and its source code is not bundled.
- A campaign cannot publish before approval.
- Every non-trivial behavior is introduced by a failing test.

---

### Task 1: Persistent domain core

**Files:**
- Create: `package.json`
- Create: `src/lib/errors.js`
- Create: `src/lib/files.js`
- Create: `src/repository.js`
- Create: `test/repository.test.js`

**Interfaces:**
- Produces: `createRepository({ dataDir })` with `list`, `get`, `insert`,
  `update`, and `settings` operations.
- Produces: `safeFileName(name)` and `resolveInside(root, name)`.

- [ ] Write repository and path-safety tests using a temporary directory.
- [ ] Run `node --test test/repository.test.js` and confirm missing modules fail.
- [ ] Implement atomic JSON persistence and safe file helpers.
- [ ] Re-run the test and confirm it passes.

### Task 2: Material library and MediaCrawler import

**Files:**
- Create: `src/materials.js`
- Create: `test/materials.test.js`

**Interfaces:**
- Consumes: `createRepository`.
- Produces: `createMaterialService({ repository, filesDir })` with
  `addNote`, `addUrl`, `addUpload`, and `importMediaCrawler`.

- [ ] Write failing tests for upload metadata, URL records, common
  MediaCrawler JSON shapes, duplicate source URLs, and rights defaults.
- [ ] Run `node --test test/materials.test.js` and confirm expected failures.
- [ ] Implement normalization and storage without importing crawler code.
- [ ] Re-run the test and confirm it passes.

### Task 3: Generation, TTS, rendering, and publishing connectors

**Files:**
- Create: `src/connectors/text.js`
- Create: `src/connectors/tts.js`
- Create: `src/connectors/render.js`
- Create: `src/connectors/postiz.js`
- Create: `test/connectors.test.js`

**Interfaces:**
- Produces: `generateText(request, config, fetchImpl)`.
- Produces: `synthesizeSpeech(request, config, dependencies)`.
- Produces: `renderVideo(request, config, dependencies)`.
- Produces: `publishPost(request, config, fetchImpl)`.

- [ ] Write failing tests that assert the exact public result shape and each
  remote provider's request headers/body.
- [ ] Run `node --test test/connectors.test.js` and confirm missing modules fail.
- [ ] Implement remote calls with timeouts, local command execution, and
  deterministic dry-run fallbacks.
- [ ] Re-run the test and confirm it passes.

### Task 4: Campaign workflow

**Files:**
- Create: `src/campaigns.js`
- Create: `test/campaigns.test.js`

**Interfaces:**
- Consumes: repository, material service, and all connector functions.
- Produces: `createCampaignService(dependencies)` with `create`, `get`, `run`,
  `approve`, and `publish`.

- [ ] Write failing tests for draft creation, multi-locale run, retryable
  failure, approval enforcement, and publication receipts.
- [ ] Run `node --test test/campaigns.test.js` and confirm expected failures.
- [ ] Implement explicit `draft → processing → review → approved → published`
  transitions.
- [ ] Re-run the test and confirm it passes.

### Task 5: HTTP API and browser workspace

**Files:**
- Create: `src/server.js`
- Create: `public/index.html`
- Create: `public/styles.css`
- Create: `public/app.js`
- Create: `test/server.test.js`

**Interfaces:**
- Consumes: material and campaign services.
- Produces: `createApp(options)` returning a Node request listener.

- [ ] Write failing HTTP tests for health, materials, campaign lifecycle,
  upload size limits, error envelopes, settings redaction, and static files.
- [ ] Run `node --test test/server.test.js` and confirm expected failures.
- [ ] Implement the API and responsive five-view workspace.
- [ ] Re-run the test and confirm it passes.

### Task 6: Operator documentation and release verification

**Files:**
- Create: `.env.example`
- Create: `README.md`
- Create: `docs/connectors.md`
- Create: `test/e2e.test.js`

**Interfaces:**
- Consumes: the public HTTP API only.
- Produces: reproducible local setup and connector configuration instructions.

- [ ] Write an end-to-end test that starts on an ephemeral port, imports a
  material, runs and approves a campaign, then publishes in dry-run mode.
- [ ] Run `node --test test/e2e.test.js` and confirm it fails before wiring.
- [ ] Add operator documentation and any minimal wiring required by the test.
- [ ] Run `npm test`, `npm run check`, and a manual HTTP smoke check.
- [ ] Commit with the repository's Lore commit protocol and push the branch.

