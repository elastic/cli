/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/*
 * CLI names for Kibana commands.
 *
 * Kibana command names come from `@elastic/schemas`, which derives them from Kibana's
 * OpenAPI `operationId`s (e.g. `find-slos-op`). This table gives selected commands a
 * short CLI name (`list*` for paginated results, `get*` for a single element).
 * Commands without an entry keep their upstream name. A renamed command answers to its
 * CLI name only: while the CLI is in technical preview, renames are clean breaks.
 *
 * Keys are upstream `@elastic/schemas` names (`def.name`), which also drive
 * `loadKbApi` and request building. When upstream renames one, re-key the entry.
 *
 * No imports: this module is on the `kb --help` startup path and must not pull in
 * schema definitions.
 */

/** CLI names keyed by Kibana namespace, then by upstream `@elastic/schemas` command name. */
export const KB_COMMAND_NAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  slo: {
    'find-slos-op': 'list',
    'create-slo-op': 'create',
    'get-slo-op': 'get',
    'update-slo-op': 'update',
    'delete-slo-op': 'delete',
    'enable-slo-op': 'enable',
    'disable-slo-op': 'disable',
    'reset-slo-op': 'reset',
    'get-definitions-op': 'list-definitions',
    'get-snapshot-op': 'get-snapshot',
    'bulk-snapshot-op': 'bulk-snapshot',
    'bulk-delete-op': 'bulk-delete',
    'bulk-delete-status-op': 'bulk-delete-status',
    'delete-rollup-data-op': 'delete-rollup-data',
    'delete-slo-instances-op': 'delete-instances',
  },
}

/**
 * Resolves the CLI name of a Kibana command.
 *
 * @param namespace - Kibana namespace of the command (e.g. `slo`)
 * @param upstreamName - command name from `@elastic/schemas` (e.g. `find-slos-op`)
 * @returns the CLI name; the upstream name when unmapped
 */
export function resolveKbCommandName (namespace: string, upstreamName: string): string {
  const entries = Object.hasOwn(KB_COMMAND_NAMES, namespace) ? KB_COMMAND_NAMES[namespace] : undefined
  const name = entries != null && Object.hasOwn(entries, upstreamName) ? entries[upstreamName] : undefined
  return name ?? upstreamName
}
