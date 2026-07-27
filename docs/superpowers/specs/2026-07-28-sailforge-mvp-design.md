# SailForge MVP Design

## Product

SailForge is a self-hosted content operations workspace for cross-border small
businesses. It turns owned product material and approved trend references into
localized scripts, speech, video projects, and reviewable social posts.

The MVP proves one complete workflow:

1. add owned files, URLs, or a MediaCrawler export to the material library;
2. create a campaign and select target markets;
3. generate a deterministic draft when no LLM is configured, or call an
   OpenAI-compatible text endpoint when configured;
4. synthesize speech through Fish Audio, MiniMax, Xiaomi MiMo, or a local
   command;
5. render a simple vertical video locally with FFmpeg or export an OpenCut
   hand-off manifest;
6. approve the output once;
7. publish immediately or schedule through Postiz.

## Audience and Product Boundary

The first customer is a 2–20 person cross-border commerce or content team.
The workspace must be understandable without technical vocabulary and run on
one machine without a database service.

The MVP does not scrape social platforms itself. MediaCrawler is integrated as
an import boundary because its repository license is non-commercial. Operators
run their independently reviewed copy and import JSON results into SailForge.
SailForge stores source URLs and rights notes so a human can decide whether a
reference may be used.

The MVP does not embed OpenCut or Postiz source code. It emits an OpenCut
project hand-off and calls Postiz's HTTP API. This keeps upstream licensing,
deployment, and upgrades separate.

## Architecture

The application uses Node.js 22 built-ins only at runtime:

- one HTTP server serves the browser app and JSON API;
- a JSON repository stores structured records under `data/db.json`;
- binary material and generated artifacts live under `data/files`;
- connector modules isolate text generation, TTS, rendering, and publishing;
- a synchronous job runner advances a campaign through explicit stages and
  records failures for retry.

The browser app is a single responsive workspace with five views: Overview,
Materials, Campaigns, Review, and Settings. It communicates with the same-origin
API and never receives provider secrets.

## Core Records

- `Material`: uploaded file, imported URL, text note, or MediaCrawler result,
  with locale, source, rights status, tags, and file metadata.
- `Campaign`: title, topic, product facts, markets, selected material IDs,
  selected providers, status, generated variants, and timestamps.
- `ContentVariant`: locale, hook, script, caption, hashtags, speech artifact,
  video artifact, and provider metadata.
- `Approval`: campaign ID, decision, reviewer note, and timestamp.
- `Publication`: campaign ID, target platform, requested schedule, Postiz
  response, and status.

IDs are generated with `crypto.randomUUID()`. All records are workspace-local
in v1.

## Connector Contracts

`generateText(request, config)` returns localized hook, script, caption, and
hashtags. With no remote configuration it uses a transparent template so the
demo remains runnable.

`synthesizeSpeech(request, config)` returns an audio artifact. Provider values
are `fish`, `minimax`, `xiaomi`, and `local`. Provider-specific payloads stay
inside their modules; the campaign schema remains stable.

`renderVideo(request, config)` returns either an MP4 produced by FFmpeg or an
OpenCut hand-off JSON file when local media cannot be rendered.

`publishPost(request, config)` calls a configurable Postiz base URL. Dry-run is
the default and produces a local publication receipt.

## API

- `GET /api/health`
- `GET|POST /api/materials`
- `PUT /api/materials/upload?name=...`
- `POST /api/import/mediacrawler`
- `GET|POST /api/campaigns`
- `GET /api/campaigns/:id`
- `POST /api/campaigns/:id/run`
- `POST /api/campaigns/:id/approve`
- `POST /api/campaigns/:id/publish`
- `GET|PUT /api/settings`
- `GET /files/:name`

Mutating endpoints validate input, cap request bodies, and return structured
errors. Secrets are read from environment variables and settings responses
only expose whether a secret is configured.

## Failure Handling

Every connector throws a typed error containing a safe public message and an
internal cause. A failed campaign remains retryable and keeps completed
artifacts. Upload names are normalized and file paths cannot escape the data
directory. Network calls use an abort timeout.

## Verification

Node's built-in test runner covers repository persistence, MediaCrawler
normalization, all provider payload mappings, campaign state transitions,
approval enforcement, publication dry-run, HTTP validation, and path safety.
An end-to-end smoke test starts the server in a temporary directory and runs a
campaign without external credentials. `npm test` and `npm run check` are the
release gates.

