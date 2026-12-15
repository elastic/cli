/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CloudApiDefinition } from './types.ts'
import { createDefinitionResolver, requireSchemaModule } from '../lib/json-schema-refs.ts'
import { cloudConnectManifest } from '@elastic/schemas/cloud-connect/tools/manifest.js'

/** Matches the generator's `toSafeIdentifier`: a hyphen becomes `_`, not a camelCase boundary. */
function exportStem (file: string): string {
  const sanitised = file.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return sanitised.match(/^\d/) != null ? `_${sanitised}` : sanitised
}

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
    const mod = await requireSchemaModule(`@elastic/schemas/cloud-connect/tools/apis/${file}.js`)
    const arr = mod[`${exportStem(file)}Definitions`]
    if (!Array.isArray(arr)) throw new Error(`internal error: ${file}.js did not export ${exportStem(file)}Definitions`)
    return arr as CloudApiDefinition[]
  }))

  _allCloudConnectApis = await Promise.all(defs.flat().map(resolveDefinition))
  return _allCloudConnectApis
}
