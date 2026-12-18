# CLI review guidance

Load the `code-review` skill before reviewing. When the diff changes names, flags, descriptions, or types that come from `@elastic/schemas`, also load `upstream-check`.

The skill still applies. Also flag these when the diff shows them:

- A special case keyed on a generated command name, `def.name`, or a path prefix, when the fact is a response header, an HTTP header, or the shape of an export. Match header names case-insensitively.
- A second sanitizer or schema walker next to one that already exists.
- What the product does to stored data written only as a CLI string. That belongs in the spec description `--help` prints.
- A field name that is wrong for a branch that reads it.
- New stderr on a `--json` command that is not one JSON value when the process is not a TTY.
