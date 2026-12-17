---
name: upstream-check
description: Decide whether a fix belongs in this repo or upstream (Kibana OAS, Elasticsearch spec, elastic/schemas-js). Use before renaming commands, changing generated names, flags, descriptions, or types, or when a schema looks wrong.
---

# Upstream check

Run this before writing code for any change that touches names, flags, descriptions, or shapes derived from `@elastic/schemas`.

1. Trace the value to its origin:
   ```bash
   rg -n '<name or text>' node_modules/@elastic/schemas | head -20
   ```
2. Classify the owner (see "Ownership of Schema Data" in ARCHITECTURE.md):
   - specification content (`operationId`, summary, parameter types): Kibana OAS, Cloud OAS, [Elasticsearch spec](https://github.com/elastic/elasticsearch-specification).
   - Normalization, `x-` annotations, routing, sidecars: `elastic/schemas-js`.
   - Output, grouping, aliases, prompts, config: this repo.
3. If upstream owns it: **stop**. Do not add an override table or `def.name` special case. Tell the human the owner, and draft the issue (title, current value, proposed value, affected consumers).
4. If a maintainer explicitly approves a stopgap here, link the upstream issue in a code comment.
