/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Lazy registration path for the `cloud` namespace.
 *
 * Imports only the minimal set of modules needed to display `elastic cloud
 * --help`: commander, the factory group builder, and the lightweight
 * PROMOTED_NAMESPACES constant.  The `@elastic/schemas` API definition modules
 * (reached via `loadCloudApis` / `loadServerlessApis`) and the JSON Schema `$ref`
 * resolution they trigger are NOT loaded at module evaluation time, keeping
 * startup heap bounded.
 *
 * When the user invokes any actual cloud sub-command, `cli.ts` passes
 * `targetSubNamespace` and the full command tree is loaded eagerly instead.
 */

import { Command } from 'commander'
import { defineGroup } from '../factory-core.ts'
import type { OpaqueCommandHandle } from '../factory-core.ts'
import { PROMOTED_NAMESPACES } from './constants.ts'

/**
 * Returns a lightweight `cloud` command group whose sub-trees are empty stub
 * `Command` objects, enough to render `cloud --help`.
 *
 * When `targetSubNamespace` is set (forwarded from `cli.ts` via `LoadOptions`),
 * the full tree is loaded eagerly so help shows real sub-commands.
 */
export async function registerCloudCommandsLazy (targetSubNamespace?: string): Promise<OpaqueCommandHandle> {
  if (targetSubNamespace != null) {
    const { registerCloudCommands } = await import('./register.js')
    return await registerCloudCommands()
  }

  // Top-level `cloud --help` path: build minimal stubs for the top-level groups.
  const STUB_GROUPS: ReadonlyArray<{ name: string; description: string }> = [
    ...Array.from(PROMOTED_NAMESPACES.values()).map(name => ({
      name,
      description: `Cloud ${name} commands`,
    })),
    { name: 'hosted',     description: 'Manage Elastic Cloud Hosted deployments' },
    { name: 'serverless', description: 'Manage Elastic Serverless projects and resources' },
    { name: 'monitoring', description: 'Elastic Cloud Monitoring (AutoOps) for deployments, projects, and connected clusters' },
    { name: 'connected', description: 'Elastic Cloud Connect clusters, organizations, and API keys' },
  ]

  const cloudGroup = defineGroup(
    { name: 'cloud', description: 'Manage Elastic Cloud (hosted deployments and serverless projects)' },
  )

  for (const stub of STUB_GROUPS) {
    const cmd = new Command(stub.name)
    cmd.description(stub.description)
    cmd.allowUnknownOption(true)
    ;(cloudGroup as Command).addCommand(cmd)
  }

  return cloudGroup
}
