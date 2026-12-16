---
name: code-review
description: Review every pull request for CLI behavior, tests that cannot fail, and special cases keyed on generated names.
---

CI checks formatting, SPDX headers, lint, and commit titles. Do not report those.

- Command authoring rules and the security checklist in `AGENTS.md` apply. Read `ARCHITECTURE.md` before flagging a structural change.
- Config schema changes in `src/config/schema.ts` belong in `docs/cli/configuration_reference.md`.
- New global flags or environment variables belong in `docs/cli/`.
- A behavior change needs a unit test. A changed test can still fail. If deleting the new behavior leaves the test green, flag the test. Assert the behavior on the command that has it, and its absence on a sibling that takes the same path.
- Honor global flags. `--json` stderr is one JSON value when the process is not a TTY. `--no-color` suppresses ANSI.
- Reuse the factory (`hasGlobalJsonFlag`, the handler return value). Do not read `process.argv` or write `process.stdout` for output the factory already owns.
- A new `@elastic/schemas` subpath loaded at runtime is registered in `scripts/generate-schema-loaders.mjs`.
- Do not patch upstream schema data in this repo. Flag an override table keyed by schema names, a `def.name` check, or a rename of a generated command, unless a maintainer approved the stopgap and an upstream issue is linked. See "Fix at the source" in `AGENTS.md`.
- Key a special case on the fact. A generated command name, `def.name`, or a path prefix is the wrong key when the fact is a response header, an HTTP header, or the shape of an export. Match header names case-insensitively.
- Do not add a second sanitizer or schema walker next to one that already exists. Search the sibling file first.
- Put what the product does to stored data in the spec description that `--help` prints.
- Flag a field whose name is wrong for a branch that reads it.
