/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CloudApiDefinition } from './types.ts'
import { createDefinitionResolver, requireSchemaModule } from '../lib/json-schema-refs.ts'
import { cloudConnectManifest } from '@elastic/schemas/cloud-connect/tools/manifest.js'

/** Lazily loaded cache of all Cloud Connect API definitions. */
let _allCloudConnectApis: CloudApiDefinition[] | null = null

const resolveDefinition = createDefinitionResolver<CloudApiDefinition>('@elastic/schemas/cloud-connect/json')

/**
 * Returns all Cloud Connect API definitions, lazy-loading the per-namespace modules
 * listed in the upstream manifest on first call. They are served by the Cloud
 * API host, so they reuse `CloudClient` (ApiKey auth).
 */
export async function loadCloudConnectApis (): Promise<CloudApiDefinition[]> {
  if (_allCloudConnectApis != null) return _allCloudConnectApis

  const files = [...new Set(cloudConnectManifest.map((m) => m.namespaceFile))]
  const defs = await Promise.all(files.map(async (file) => {
    const mod = await requireSchemaModule(`@elastic/schemas/cloud-connect/tools/apis/${file}.js`) as Record<string, unknown>
    const defKey = Object.keys(mod).find((k) => Array.isArray(mod[k]) && k.endsWith('Definitions'))
    if (defKey == null) throw new Error(`internal error: ${file}.js has no *Definitions array export`)
    return mod[defKey] as CloudApiDefinition[]
  }))

  _allCloudConnectApis = await Promise.all(defs.flat().map(resolveDefinition))
  return _allCloudConnectApis
}
