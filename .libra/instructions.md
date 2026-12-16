# CLI review guidance

Load the `code-review` skill before reviewing. When the diff changes names, flags, descriptions, or types that come from `@elastic/schemas`, also load `upstream-check`.

Report a finding only when the diff or pinned code shows a wrong behavior, a test that stays green if the change is deleted, or a special case keyed on the wrong fact. If that evidence is missing, withhold the finding.
