# Architecture Decisions

Read this before proposing structural changes. Each section documents a deliberate choice made for startup performance or memory efficiency, validated by `scripts/perf-check` (startup latency) and `scripts/heap-check` (heap allocation). Do not refactor these unless benchmarks prove the change is neutral.

## Factory Core Split (`factory-core.ts` / `factory.ts`)

`factory-core.ts` contains types and lightweight functions needed to build command groups and render `--help`. It deliberately avoids importing `json-schema-args.ts`, output formatters, and the config store.

`factory.ts` re-exports everything from `factory-core.ts` and adds the heavy command-definition logic.

**Why**: Callers that only need group structure (e.g. lazy namespace registration) import `factory-core.ts` and skip the transitive cost of schema-arg extraction and friends. Merging the two files would regress `--help` latency for every namespace.

**Consumers**: `cli.ts`, `cloud/register-lazy.ts`, `namespaces.ts`, `es/register.ts` all import from `factory-core.ts` directly.

## Lazy API Definition Loading (`src/es/apis.ts`, `src/kb/apis.ts`)

API input schemas are no longer generated into this repo. They ship as JSON Schema in the published `@elastic/schemas` package, one file per endpoint namespace under `@elastic/schemas/es/tools/apis/*.js` (Kibana: `@elastic/schemas/kibana/tools/apis/*.js`). `src/es/api-manifest.ts` / `src/kb/api-manifest.ts` re-export the static per-endpoint metadata (name, HTTP method, path) from `@elastic/schemas`' own manifest.

**Why**: Loading every endpoint's schema at once allocates several gigabytes of heap (see `elastic/cli#171`). `loadEsApi()` / `loadEsApisInFile()` (and their `kb` equivalents) load only the namespace file for the endpoint actually invoked, memoized in a per-file module cache so repeated lookups in the same file are free. `src/lib/json-schema-refs.ts` then inlines each definition's sidecar `$ref`s (e.g. `_types.json`, shared by hundreds of definitions) into a self-contained schema, with sidecar files themselves loaded and expanded once and shared across every definition that references them.

Loading goes through `requireSchemaModule()` (`src/lib/json-schema-refs.ts`), a `createRequire()` wrapper, not `import.meta.resolve()` + dynamic `import()`: the standalone binaries built by `.github/workflows/release-artifacts.yml` (esbuild bundle + `pkg`) can resolve `require()` against the snapshot's `node_modules`, but not ESM URL resolution. Laziness is unchanged — `require()` is synchronous but still only runs for the namespace actually needed, and `scripts/perf-check` shows parity with the previous dynamic-`import()` form.

**Do not**: Eagerly load every namespace file at startup, or bypass `createSidecarResolver`'s per-file memoization when resolving `$ref`s — either regresses the heap/latency numbers this design fixed. There is currently no local regeneration path for these schemas; they come from whatever `@elastic/schemas` version is installed.

**Bun binaries embed schemas via a generated loader map.** `bun build --compile` only embeds modules reached through a string-literal `import()`, so `scripts/generate-schema-loaders.mjs` emits `dist/schema-loaders.generated.js` and `src/bun-entry.ts` installs it with `setSchemaLoaders()`. When you add a new `@elastic/schemas` subpath that is loaded at runtime (a new `requireSchemaModule()` prefix or `createDefinitionResolver()` base, e.g. a new product like `auto-ops`), add both its `tools/apis/*.js` dir and its `json/*.json` manifest to the `groups` list in that script. Otherwise unit tests pass but the CI `Binary smoke` job fails with `Cannot find module '@elastic/schemas/...'`.

## Schema Composition and `x-` Metadata

As of `@elastic/schemas` 0.5.1, every request document in all four namespaces is a plain `{ type: 'object', properties, required }` object. Composition survives only *inside* properties (`$ref`, `anyOf`, `oneOf`), which `src/lib/json-schema-refs.ts` inlines from the sidecar `_defs.json` / `_types.json` files. `flattenComposition()` in `src/kb/apis.ts` and `resolveRootRef()` in `src/lib/json-schema-refs.ts` handle root-level `allOf` / `oneOf` / `$ref`; no current definition reaches either, and both are kept so an upstream regression degrades into correct behaviour rather than silently-missing CLI flags. `resolveRootRef()` throws instead of returning an empty schema when a root `$ref` does not resolve to an object with properties.

Properties and roots carry `x-` annotations. Two classes, and the distinction matters:

| Key | Level | Class | Consumer |
|---|---|---|---|
| `x-found-in` | property | routing | request builders (`path`, `query`, `body`, `header`; Kibana-only `space` becomes a `/s/<space>` path prefix) |
| `x-body-root` | property | routing | body promotion in the ES, Kibana, and Cloud request builders |
| `x-api`, `x-method`, `x-path`, `x-urls`, `x-body-format` | root | routing | duplicates of the definition's own fields |
| `x-availability`, `x-deprecated` | root + property | user-facing | not yet surfaced |
| `x-destructive`, `x-response-type` | root | user-facing | duplicates of the definition's own fields |

**Do not**: strip `x-` keys by prefix. `stripTransportMeta()` in `src/factory-core.ts` removes the routing class by explicit name so user-facing annotations survive into `--help --json`. Routing metadata leaking into schema output violates the transport-abstraction requirement in AGENTS.md.

## Ownership of Schema Data

| Defect | Owner |
|---|---|
| `operationId`s, summaries, parameter names or types in the spec | Kibana / Elasticsearch / Cloud spec source |
| Name normalization, `x-` annotations, path/body routing, sidecar `_defs.json` / `_types.json` | [`elastic/schemas-js`](https://github.com/elastic/schemas-js) (published as `@elastic/schemas`) |
| Client generation shared with other SDKs | `elastic/elastic-client-generator-js` |
| Output format, grouping, aliases, prompts, policy, config | this repo |

**Do not**: work around upstream data in this repo with override tables or special cases. File an issue in the owning repo and link it. Precedent: schemas-js#67 fixed a malformed operation name upstream. See "Fix at the source" in AGENTS.md.

## `cli-schema.ts` — CLI Structure Emitter

Module that introspects the registered Commander tree and each command's attached JSON Schema `input` to build the `elastic cli-schema` output consumed by agents.

**Why**: Project requirement — every command must emit its full JSON Schema so agents can introspect valid inputs. It reads `properties`/`required`/`enum`/`anyOf` directly off the already-resolved `input` schema (see `src/lib/json-schema-refs.ts`); it does not run a schema validator over anything itself.

## Lazy Loading in `es/register.ts`

`defineCommand`, the request handler, and the per-endpoint API definitions are all loaded lazily via dynamic `import()`. The top-level import graph for `elastic es --help` touches only Commander and the manifest.

**Why**: `elastic es --help` must render in ~59 ms. Eagerly importing the handler module or any endpoint's schema adds measurable latency.

## AJV Validation (`src/lib/ajv-validate.ts`)

Input validation runs the command's JSON Schema `input` through `ajv@8`. The `Ajv` instance is created once per process on first use (`getAjv()`) with `allErrors: true` and `useDefaults: true` (load-bearing: hand-authored helper schemas declare `default` values their handlers rely on). `validateSchema: false` is set because `@elastic/schemas` output contains cosmetic meta-schema violations (e.g. nullable enums with a repeated `null`) that ajv would otherwise reject before validating any input. `strictSchema: false` stops ajv's strict mode from rejecting `x-` annotations (e.g. `x-found-in`) as unknown keywords, and `validateFormats: false` ignores `format` values ajv doesn't recognize.

**Why a static import**: `ajv` is imported statically rather than via `createRequire`, so `bun build --compile` (release binaries) can see and embed it. Upstream schemas declare `$schema` draft 2020-12; `validateWithJsonSchema` strips it before compiling because the default `Ajv` class is draft-07 and has no 2020-12 meta-schema registered.

## Probes Do Not Throw (`src/status/checks.ts`)

Probes are functions that ask a remote service a question (connectivity, auth, version) on behalf of a caller that can carry on without the answer, such as `elastic status` and version detection. They return a discriminated result (`{ ok: true, ... } | { ok: false, error }`) and never throw: transport, HTTP, and response-shape failures are all classified into the `error` string. Callers decide whether a failure is fatal, a warning, or ignorable, and need no try/catch to fail open. New probes follow this shape. Handlers that must abort on failure should throw instead.

## Dependencies

| Dependency | Used by | Why it stays |
|---|---|---|
| `cli-table3` | `src/output.ts` | Table rendering for human-readable output. `console.table` lacks formatting control. |
| `csv-parse` | `src/es/helpers/bulk-ingest.ts` | Full RFC 4180 CSV parsing for bulk ingest. A naive `split()` breaks on quoted fields, escapes, and multi-line values. |
| `marked` | `src/docs/renderer.ts` (4 consumers) | Markdown parsing for `elastic docs` commands. Terminal styling is a small custom renderer on `node:util` `styleText`. |
| `@elastic/config-resolver` | Config subsystem | Internal Elastic package. |
| `@elastic/schemas` | `src/es/apis.ts`, `src/kb/apis.ts`, `src/es/api-manifest.ts`, `src/kb/api-manifest.ts` | Published source of API manifests and per-endpoint JSON Schema definitions. Replaces the removed Zod-based codegen pipeline (see git history). The CLI tracks the latest stable release; the caret range in `package.json` is the source of truth for the supported version. There is no local regeneration path. |
| `ajv` (^8.0.0) | `src/lib/ajv-validate.ts` | Validates command input against the JSON Schema `@elastic/schemas` provides, and against hand-authored schemas for helper commands. |
| `cross-spawn` | `src/extension/installer.ts` | Spawns `npm` and other extension install commands with an explicit args array. On Windows, npm is a `.cmd` shim that Node's own `spawnSync` cannot invoke without `shell: true`; `cross-spawn` resolves `.cmd`/`.bat` shims and escapes arguments itself instead of relying on unsafe shell string concatenation. |

## `cli-schema-intent.ts`

30-line helper that infers `CommandIntent` from HTTP methods. Used by `es/register.ts` and `kb/register.ts`. Small enough to inline, but kept as a separate module for clarity. No performance implications either way.
