/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CloudApiDefinition } from './types.ts'
import { createDefinitionResolver, requireSchemaModule } from '../lib/json-schema-refs.ts'
import { toExportStem } from '../lib/namespace-file-export.ts'
import { autoOpsManifest } from '@elastic/schemas/auto-ops/tools/manifest.js'

/** Lazily loaded cache of all AutoOps (Elastic Cloud Monitoring) API definitions. */
let _allAutoOpsApis: CloudApiDefinition[] | null = null

const resolveDefinition = createDefinitionResolver<CloudApiDefinition>('@elastic/schemas/auto-ops/json')

/**
 * Returns all AutoOps API definitions, lazy-loading the per-namespace modules
 * listed in the upstream manifest on first call. They are served by the Cloud
 * API host, so they reuse `CloudClient` (ApiKey auth).
 */
export async function loadAutoOpsApis (): Promise<CloudApiDefinition[]> {
  if (_allAutoOpsApis != null) return _allAutoOpsApis

  const files = [...new Set(autoOpsManifest.map((m) => m.namespaceFile))]
  const defs = await Promise.all(files.map(async (file) => {
    const mod = await requireSchemaModule(`@elastic/schemas/auto-ops/tools/apis/${file}.js`)
    const arr = mod[`${toExportStem(file)}Definitions`]
    if (!Array.isArray(arr)) throw new Error(`internal error: ${file}.js did not export ${toExportStem(file)}Definitions`)
    return arr as CloudApiDefinition[]
  }))

  _allAutoOpsApis = await Promise.all(defs.flat().map(resolveDefinition))
  return _allAutoOpsApis
}
