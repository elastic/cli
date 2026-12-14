---
name: schemas-chain
description: Maps a missing CLI flag, a bad request type, or a schemas-js CI failure to elastic-client-generator-js, schemas-js, or elastic/cli. Use when changing commands or flags that come from @elastic/schemas, regenerating schemas, or when the elastic/cli integration job fails on a schemas-js pull request.
---

# Schema chain

Spec, then `elastic/elastic-client-generator-js`, then `elastic/schemas-js` (published as `@elastic/schemas`), then `elastic/cli`. The CLI installs the published package. It does not run the generator.

## Who changes what

- The spec is wrong (Kibana OpenAPI, the Elasticsearch spec, Cloud or Serverless OpenAPI). Fix the spec, then regenerate.
- The generator drops or mis-shapes a field. A `$ref` parameter, a root array body, or `allOf` around a string enum are this kind of bug. Fix `elastic-client-generator-js`. Do not hand-edit `schemas-js` `src/`. Do not special-case the flag in the CLI.
- The request JSON already has the field, and the Kibana tool file has no `input`. The extractor is `extractOperations` in `elastic-client-generator-js` `cli/kibana/codegen.ts`. The JSON schema path already calls `collectParameters`. Cloud and AutoOps do too. Serverless loads a dereferenced spec. Fix that extractor, then regenerate. A tool file with no `input` builds no CLI flags.
- The schema is right and the request bytes are wrong. Repeated query keys, or one JSON string, or `x-body-root`, are this kind of bug. Fix `elastic/cli`. Kibana encoding is `src/kb/request-builder.ts` and `src/lib/kibana-client.ts`. Elasticsearch and Cloud keep their own encoding.
- A CLI test hardcodes a generated filename. Fix the test in `elastic/cli`. The `elastic/cli integration` job on a schemas-js pull request runs this repo's unit tests against that schemas build.

## What the CLI reads

Tool definitions in `@elastic/schemas`. For Kibana, `input` is the request JSON (`kibana/json/<namespace>.<name>.request.json`). Multipart builds `input` inline instead. Top-level properties become flags. `x-found-in` is path, query, or body. `x-body-root` means that value is the whole body.

## Regenerate

Check `elastic-client-generator-js` out at the commit that has the fix. From a `schemas-js` checkout next to it:

```sh
npm install
GENERATOR_PATH=../elastic-client-generator-js npm run generate
```

The script installs the generator, deletes generated files under `schemas-js` `src/`, and copies the new output. Commit that diff. A `fix:` or `feat:` subject is what makes release-please publish `@elastic/schemas`. A `chore:` subject does not.

Then bump `@elastic/schemas` in `elastic/cli`. New flags show up in a CLI build that depends on that version. A CLI encoding change can merge before the bump. It has no new flags to encode until the bump is installed.

## Order

1. Merge the generator fix.
2. Regenerate and merge `schemas-js`. Wait for the npm publish.
3. Bump `@elastic/schemas` in `elastic/cli`.
4. CLI behavior (encoding, help, prompts) is its own pull request.
