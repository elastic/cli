/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { kbApiManifest } from '../../src/kb/api-manifest.ts'

/**
 * Returns the `@elastic/schemas` namespace file that holds a Kibana API, as
 * the installed manifest names it. Tests look it up instead of hard-coding it
 * so they keep passing when schemas-js changes its file-naming scheme.
 */
export function kbNamespaceFile (namespace: string, name: string): string {
  const meta = kbApiManifest.find((m) => m.namespace === namespace && m.name === name)
  if (meta == null) throw new Error(`no Kibana manifest entry for "${namespace} ${name}"`)
  return meta.namespaceFile
}
