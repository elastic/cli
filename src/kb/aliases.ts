/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/*
 * Canonical CLI names and aliases for Kibana commands.
 *
 * Kibana command names come from `@elastic/schemas`, which derives them from Kibana's
 * OpenAPI `operationId`s (e.g. `find-slos-op`). This table gives selected commands a
 * short canonical name (`list*` for paginated results, `get*` for a single element) and
 * keeps the upstream name as a Commander alias so existing scripts keep working.
 * Commands without an entry keep their upstream name and have no aliases.
 *
 * Keys are upstream `@elastic/schemas` names (`def.name`), which also drive
 * `loadKbApi` and request building. When upstream renames one, re-key the entry and keep
 * every name already shipped (canonical and legacy) in `aliases`.
 *
 * No imports: this module is on the `kb --help` startup path and must not pull in
 * schema definitions.
 */

/** Canonical CLI name and alternate names for one Kibana command. */
export interface KbCommandNaming {
  /** Name shown in help, completion, and the CLI schema. */
  readonly name: string
  /** Alternate names that invoke the same command; include every previously shipped name. */
  readonly aliases?: readonly string[]
}

/** Naming overrides keyed by Kibana namespace, then by upstream `@elastic/schemas` command name. */
export const KB_COMMAND_NAMING: Readonly<Record<string, Readonly<Record<string, KbCommandNaming>>>> = {
  slo: {
    'find-slos-op': { name: 'list', aliases: ['find-slos-op'] },
    'create-slo-op': { name: 'create', aliases: ['create-slo-op'] },
    'get-slo-op': { name: 'get', aliases: ['get-slo-op'] },
    'update-slo-op': { name: 'update', aliases: ['update-slo-op'] },
    'delete-slo-op': { name: 'delete', aliases: ['delete-slo-op'] },
    'enable-slo-op': { name: 'enable', aliases: ['enable-slo-op'] },
    'disable-slo-op': { name: 'disable', aliases: ['disable-slo-op'] },
    'reset-slo-op': { name: 'reset', aliases: ['reset-slo-op'] },
    'get-definitions-op': { name: 'list-definitions', aliases: ['get-definitions-op'] },
    'get-snapshot-op': { name: 'get-snapshot', aliases: ['get-snapshot-op'] },
    'bulk-snapshot-op': { name: 'bulk-snapshot', aliases: ['bulk-snapshot-op'] },
    'bulk-delete-op': { name: 'bulk-delete', aliases: ['bulk-delete-op'] },
    'bulk-delete-status-op': { name: 'bulk-delete-status', aliases: ['bulk-delete-status-op'] },
    'delete-rollup-data-op': { name: 'delete-rollup-data', aliases: ['delete-rollup-data-op'] },
    'delete-slo-instances-op': { name: 'delete-instances', aliases: ['delete-slo-instances-op'] },
  },
}

/**
 * Resolves the CLI name and aliases for a Kibana command.
 *
 * @param namespace - Kibana namespace of the command (e.g. `slo`)
 * @param upstreamName - command name from `@elastic/schemas` (e.g. `find-slos-op`)
 * @returns the canonical name and aliases; the upstream name with no aliases when unmapped
 */
export function resolveKbCommandNaming (namespace: string, upstreamName: string): { name: string; aliases: readonly string[] } {
  const entries = Object.hasOwn(KB_COMMAND_NAMING, namespace) ? KB_COMMAND_NAMING[namespace] : undefined
  const naming = entries != null && Object.hasOwn(entries, upstreamName) ? entries[upstreamName] : undefined
  if (naming == null) return { name: upstreamName, aliases: [] }
  return { name: naming.name, aliases: naming.aliases ?? [] }
}

/**
 * Returns true when `token` invokes the Kibana command, by its CLI name or one of its aliases.
 *
 * @param namespace - Kibana namespace of the command (e.g. `slo`)
 * @param upstreamName - command name from `@elastic/schemas` (e.g. `find-slos-op`)
 * @param token - command token typed on the command line
 * @returns whether the token names the command
 */
export function matchesKbCommandToken (namespace: string, upstreamName: string, token: string): boolean {
  const { name, aliases } = resolveKbCommandNaming(namespace, upstreamName)
  return token === name || aliases.includes(token)
}
