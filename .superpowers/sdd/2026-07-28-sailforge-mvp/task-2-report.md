## Status

Complete.

## Changes

- Added `src/materials.js` with `createMaterialService({ repository, filesDir })`.
- Added `test/materials.test.js` covering upload metadata, URL records, notes, MediaCrawler list shapes, duplicate source URLs, rights defaults, safe duplicate upload names, JSON text imports, and filesystem-path rejection.

## TDD Evidence

RED:

```text
node --test test/materials.test.js
Error [ERR_MODULE_NOT_FOUND]: Cannot find module .../src/materials.js
tests 1, pass 0, fail 1
```

GREEN:

```text
node --test test/materials.test.js
tests 7, pass 7, fail 0
```

Full check:

```text
npm test
tests 13, pass 13, fail 0

npm run check
tests 13, pass 13, fail 0
```

## Concerns

- MediaCrawler support is intentionally import-boundary normalization only. It accepts common array, `items`, `list`, `results`, `posts`, and `data.list`-style exports without importing crawler code.
- Upload filename collision handling is local filesystem based and uses `-1`, `-2` suffixes.

## Review Fix Evidence

RED:

```text
node --test test/materials.test.js
tests 10, pass 7, fail 3
failures:
- addUrl rejects non-http URL schemes: Missing expected rejection
- importMediaCrawler rejects non-http source URL schemes: Missing expected rejection
- importMediaCrawler rejects filesystem paths: Missing expected rejection
```

GREEN:

```text
node --test test/materials.test.js
tests 10, pass 10, fail 0
```

Full check:

```text
npm test
tests 16, pass 16, fail 0

npm run check
tests 16, pass 16, fail 0
```
