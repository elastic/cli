/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { Command } from 'commander'
import { defineCommand, defineGroup } from '../factory.ts'
import type { OpaqueCommandHandle } from '../factory.ts'
import { commandDeprecation } from '../lib/deprecation.ts'
import type { CloudApiDefinition } from './types.ts'
import { validateCloudApiDefinition, buildCloudJsonSchema } from './types.ts'
import { loadCloudApis } from './apis.ts'
import { loadServerlessApis } from './serverless-apis.ts'
import { loadAutoOpsApis } from './auto-ops-apis.ts'
import { loadCloudConnectApis } from './cloud-connect-apis.ts'

import { createCloudHandler, isCreateProjectCommand } from './handler.ts'
import {
  applyCredentialPolicy,
  isCredentialCommand,
  readCredentialPolicyOptions,
} from './credentials.ts'
import type { HandlerResult, ParsedResult } from '../factory.ts'
import type { CommandIntent } from '../factory-core.ts'
import { YamlResponse } from '../lib/yaml-response.ts'

/**
 * Maps project-type namespaces from codegen to short CLI group names.
 * E.g. `elasticsearch-projects` → `search`, used to build
 * `elastic cloud serverless projects search <action>`.
 * The elasticsearch type also gets an `elasticsearch` alias.
 */
export const PROJECT_NAMESPACES: Record<string, string> = {
  'elasticsearch-projects': 'search',
  'observability-projects': 'observability',
  'security-projects': 'security',
  'vectordb-projects': 'vectordb',
}

/**
 * Cross-cutting namespaces promoted to direct children of `cloud` because their APIs
 * apply to both Hosted deployments and Serverless projects.
 * Values are the display names shown in the CLI tree.
 *
 * Defined in ./constants.ts so the lazy register path can import it without
 * pulling in the Cloud API definition modules.
 */
import { PROMOTED_NAMESPACES } from './constants.ts'

/**
 * Display name overrides for hosted namespaces.
 */
export const HOSTED_NAMESPACE_RENAMES = new Map<string, string>([
  ['deployments-traffic-filter', 'traffic-filters'],
])

/**
 * Namespaces that belong under `cloud serverless`. Enumerated rather than derived
 * from the serverless definitions so callers passing synthetic definitions to
 * `registerCloudCommands` still partition deterministically.
 */
export const SERVERLESS_NAMESPACES = new Set<string>([
  'elasticsearch-projects',
  'observability-projects',
  'security-projects',
  'regions',
  'traffic-filters',
  'capabilities',
  'vectordb-projects',
])

/** AutoOps namespaces that belong under `cloud monitoring` (Elastic Cloud Monitoring API). */
export const MONITORING_NAMESPACES = new Set<string>(['insights'])

/**
 * Strips the project-type identifier from a codegen command name to produce
 * a short action name for the restructured tree.
 *
 * E.g. `list-elasticsearch-projects` → `list`,
 *      `reset-elasticsearch-project-credentials` → `reset-credentials`,
 *      `get-elasticsearch-project-status` → `get-status`.
 */
export function simplifyProjectCommandName (name: string, namespace: string): string {
  const singular = namespace.endsWith('s') ? namespace.slice(0, -1) : namespace
  let simplified = name.replace(`-${namespace}`, '')
  if (simplified === name) simplified = name.replace(`-${singular}`, '')
  return simplified || name
}

function groupByNamespace (definitions: CloudApiDefinition[]): Map<string, CloudApiDefinition[]> {
  const byNamespace = new Map<string, CloudApiDefinition[]>()
  for (const def of definitions) {
    let group = byNamespace.get(def.namespace)
    if (group == null) {
      group = []
      byNamespace.set(def.namespace, group)
    }
    group.push(def)
  }
  return byNamespace
}

function checkDuplicates (defs: CloudApiDefinition[], namespace: string): void {
  const seen = new Set<string>()
  for (const def of defs) {
    if (seen.has(def.name)) throw new Error(`duplicate command name "${def.name}" in namespace "${namespace}"`)
    seen.add(def.name)
  }
}

function leafIntent (def: CloudApiDefinition, descriptionOnDelete: boolean): CommandIntent {
  if (descriptionOnDelete && def.method === 'DELETE' && def.description.length > 0) {
    return { destructive: def.destructive, warning: def.description }
  }
  return { destructive: def.destructive }
}

function buildFlatLeaf (def: CloudApiDefinition, descriptionOnDelete: boolean): OpaqueCommandHandle {
  const schema = buildCloudJsonSchema(def)
  const deprecated = commandDeprecation(def)
  return defineCommand({
    name: def.name,
    description: def.description,
    ...(deprecated !== undefined ? { deprecated } : {}),
    input: schema,
    readOnly: def.method === 'GET',
    handler: createCloudHandler(def),
    intent: leafIntent(def, descriptionOnDelete),
  })
}

/**
 * Builds flat namespace group handles.
 * `renames` maps internal namespace keys to the display names used in the CLI tree;
 * if a namespace is not in the map its key is used as-is.
 */
function buildFlatNamespaceGroups (
  defsByNamespace: Map<string, CloudApiDefinition[]>,
  descriptionPrefix: string,
  renames: ReadonlyMap<string, string> = new Map(),
  descriptionOnDelete: boolean = false,
): OpaqueCommandHandle[] {
  const handles: OpaqueCommandHandle[] = []
  for (const [namespace, defs] of defsByNamespace) {
    const displayName = renames.get(namespace) ?? namespace
    checkDuplicates(defs, displayName)
    const leaves = defs.map((def) => buildFlatLeaf(def, descriptionOnDelete))
    handles.push(
      defineGroup({ name: displayName, description: `${descriptionPrefix} ${displayName} commands` }, ...leaves),
    )
  }
  return handles
}

/**
 * Builds a single project-type subgroup for use inside `cloud serverless projects`.
 * E.g. `elasticsearch-projects` → `search|elasticsearch` group with shortened action names.
 */
function buildServerlessTypeGroup (
  namespace: string,
  defs: CloudApiDefinition[],
): OpaqueCommandHandle {
  const typeShort = PROJECT_NAMESPACES[namespace]!
  const typeLabel = namespace.replace(/-projects$/, '')

  const leaves = defs.map((def) => {
    const shortName = simplifyProjectCommandName(def.name, namespace)
    const schema = buildCloudJsonSchema(def)
    const baseHandler = createCloudHandler(def)
    const deprecated = commandDeprecation(def)
    const handler: (parsed: ParsedResult) => Promise<HandlerResult> = isCredentialCommand(def.name)
      ? async (parsed) => wrapWithCredentialPolicy(def.name, baseHandler, parsed)
      : baseHandler
    const cmd = defineCommand({
      name: shortName,
      description: def.description,
      ...(deprecated !== undefined ? { deprecated } : {}),
      input: schema,
      readOnly: def.method === 'GET',
      handler,
      intent: { destructive: def.destructive },
    })
    if (isCreateProjectCommand(def.name)) {
      (cmd as Command).option('--wait', 'Wait for the project to reach "initialized" phase before returning')
    }
    if (isCredentialCommand(def.name)) {
      (cmd as Command)
        .option('--save-as <name>', 'store returned credentials in the OS keychain and upsert a context of this name')
        .option('--credentials-file <path>', 'write credentials to a standalone YAML config fragment at this path (0600)')
        .option('--config-file <path>', 'override the config file written by --save-as (defaults to the discovered ~/.elasticrc* file)')
        .option('--force', 'overwrite an existing context (--save-as) or file (--credentials-file)')
        .option('--show-credentials', 'print credentials in plain text (default: redacted)')
    }
    return cmd
  })

  const group = defineGroup(
    { name: typeShort, description: `Manage ${typeLabel} projects` },
    ...leaves,
  )
  // elasticsearch gets an explicit alias so both `search` and `elasticsearch` resolve
  if (typeShort === 'search') {
    ;(group as Command).alias('elasticsearch')
  }
  return group
}

function buildHostedGroup (defs: CloudApiDefinition[]): OpaqueCommandHandle {
  const byNamespace = groupByNamespace(defs)
  const namespaceHandles = buildFlatNamespaceGroups(byNamespace, 'Cloud hosted', HOSTED_NAMESPACE_RENAMES)
  return defineGroup({ name: 'hosted', description: 'Manage Elastic Cloud Hosted deployments' }, ...namespaceHandles)
}

function buildServerlessGroup (defs: CloudApiDefinition[]): OpaqueCommandHandle {
  const projectDefs = new Map<string, CloudApiDefinition[]>()
  const otherDefs = new Map<string, CloudApiDefinition[]>()

  for (const def of defs) {
    if (PROJECT_NAMESPACES[def.namespace] != null) {
      let group = projectDefs.get(def.namespace)
      if (group == null) { group = []; projectDefs.set(def.namespace, group) }
      group.push(def)
    } else {
      let group = otherDefs.get(def.namespace)
      if (group == null) { group = []; otherDefs.set(def.namespace, group) }
      group.push(def)
    }
  }

  const children: OpaqueCommandHandle[] = []

  // Inverted axis: cloud serverless projects <type> <action>
  if (projectDefs.size > 0) {
    const typeGroups: OpaqueCommandHandle[] = []
    for (const [namespace, nsDefs] of projectDefs) {
      typeGroups.push(buildServerlessTypeGroup(namespace, nsDefs))
    }
    children.push(defineGroup({ name: 'projects', description: 'Manage Serverless projects' }, ...typeGroups))
  }

  children.push(...buildFlatNamespaceGroups(otherDefs, 'Serverless'))

  return defineGroup({ name: 'serverless', description: 'Manage Elastic Serverless projects and resources' }, ...children)
}

interface PartitionedDefinitions {
  promoted: Map<string, CloudApiDefinition[]>
  hosted: CloudApiDefinition[]
  serverless: CloudApiDefinition[]
  monitoring: Map<string, CloudApiDefinition[]>
  connected: Map<string, CloudApiDefinition[]>
}

function partitionDefinitions (definitions: CloudApiDefinition[], connectedDefs: Set<CloudApiDefinition>): PartitionedDefinitions {
  const promoted = new Map<string, CloudApiDefinition[]>()
  const hosted: CloudApiDefinition[] = []
  const serverless: CloudApiDefinition[] = []
  const monitoring = new Map<string, CloudApiDefinition[]>()
  const connected = new Map<string, CloudApiDefinition[]>()

  for (const def of definitions) {
    if (connectedDefs.has(def)) {
      let group = connected.get(def.namespace)
      if (group == null) { group = []; connected.set(def.namespace, group) }
      group.push(def)
    } else if (PROMOTED_NAMESPACES.has(def.namespace)) {
      let group = promoted.get(def.namespace)
      if (group == null) {
        group = []
        promoted.set(def.namespace, group)
      }
      group.push(def)
    } else if (MONITORING_NAMESPACES.has(def.namespace)) {
      let group = monitoring.get(def.namespace)
      if (group == null) { group = []; monitoring.set(def.namespace, group) }
      group.push(def)
    } else if (SERVERLESS_NAMESPACES.has(def.namespace)) {
      serverless.push(def)
    } else {
      hosted.push(def)
    }
  }

  return { promoted, hosted, serverless, monitoring, connected }
}

/**
 * Runs the base cloud handler, then applies the credential-saving policy if
 * the user passed `--save-as` / `--credentials-file`. Passthrough otherwise.
 * Policy errors (name collisions, missing contexts) are converted to the
 * factory's structured error shape so the CLI exits non-zero cleanly.
 */
async function wrapWithCredentialPolicy (
  cmdName: string,
  baseHandler: (parsed: ParsedResult) => Promise<HandlerResult>,
  parsed: ParsedResult,
): Promise<HandlerResult> {
  const body = await baseHandler(parsed)
  // Credential commands never return YAML; pass any YAML body straight through untouched.
  if (body instanceof YamlResponse) return body
  // If the base handler itself returned an error envelope, don't touch it.
  if (body != null && typeof body === 'object' && !Array.isArray(body) && 'error' in body) return body
  const opts = readCredentialPolicyOptions(parsed.options)
  try {
    const result = await applyCredentialPolicy(cmdName, body, opts)
    for (const w of result.log.warnings) process.stderr.write(`Warning: ${w}\n`)
    return result.body
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { error: { code: 'credential_policy_error', message } }
  }
}

/**
 * Registers the unified Cloud command tree under a top-level `cloud` group.
 *
 * The tree has three kinds of children:
 * - **Promoted cross-cutting namespaces** (`account`, `authentication`, `organizations`,
 *   `user-role-assignments`) as direct children of `cloud`, since their APIs apply to
 *   both Hosted and Serverless.
 * - **`cloud hosted <namespace> <command>`** for Hosted-specific APIs (deployments,
 *   deployment-templates, extensions, stack versions, etc.).
 * - **`cloud monitoring <namespace> <command>`** for AutoOps (Elastic Cloud
 *   Monitoring) APIs, e.g. `cloud monitoring insights search-insights`.
 * - **`cloud connected <namespace> <command>`** for Cloud Connect APIs, e.g.
 *   `cloud connected clusters list-clusters`.
 * - **`cloud serverless <...>`** for Serverless APIs. Project namespaces are
 *   restructured into `serverless projects <type> <action>` (e.g.
 *   `serverless projects search list`); other namespaces (regions, traffic-filters, …)
 *   remain as flat groups with their codegen command names.
 *
 * @param definitions - flat array of API definitions; defaults to the full built-in
 *   registry (hosted + serverless + AutoOps + Cloud Connect APIs), loaded on demand.
 * @returns an `OpaqueCommandHandle` for the top-level `cloud` group.
 */
export async function registerCloudCommands (
  definitions?: CloudApiDefinition[],
): Promise<OpaqueCommandHandle> {
  const connectedDefs = definitions == null ? await loadCloudConnectApis() : []
  const allDefs = definitions ?? [
    ...(await loadCloudApis()),
    ...(await loadServerlessApis()),
    ...(await loadAutoOpsApis()),
    ...connectedDefs,
  ]
  for (const def of allDefs) {
    validateCloudApiDefinition(def)
  }

  const { promoted, hosted, serverless, monitoring, connected } = partitionDefinitions(allDefs, new Set(connectedDefs))
  const promotedGroups = buildFlatNamespaceGroups(promoted, 'Cloud', PROMOTED_NAMESPACES)
  const hostedGroup = buildHostedGroup(hosted)
  const serverlessGroup = buildServerlessGroup(serverless)

  return defineGroup(
    { name: 'cloud', description: 'Manage Elastic Cloud (hosted deployments and serverless projects)' },
    ...promotedGroups,
    hostedGroup,
    serverlessGroup,
    defineGroup(
      { name: 'monitoring', description: 'Elastic Cloud Monitoring (AutoOps) for deployments, projects, and connected clusters' },
      ...buildFlatNamespaceGroups(monitoring, 'Cloud monitoring'),
    ),
    defineGroup(
      { name: 'connected', description: 'Elastic Cloud Connect clusters, organizations, and API keys' },
      ...buildFlatNamespaceGroups(connected, 'Cloud Connect', new Map(), true),
    ),
  )
}
