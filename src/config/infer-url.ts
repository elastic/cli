/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

type Service = 'elasticsearch' | 'kibana'

const LABEL: Record<Service, string> = { elasticsearch: 'es', kibana: 'kb' }

// Only Cloud hosted and serverless hostnames follow a predictable `<id>.<es|kb>.<region>.<provider>.<domain>` shape.
const CLOUD_HOST = /^([^.]+)\.(es|kb)\.([^.]+\.[^.]+\.(?:found\.io|cloud\.es\.io|elastic\.cloud|elastic-cloud\.com))$/

/**
 * Guesses the URL of `target` from the other service's URL by swapping the
 * `es`/`kb` hostname label. Returns undefined when the host is not a known
 * Cloud pattern or already belongs to `target`.
 */
export function inferCounterpartUrl (url: string, target: Service): string | undefined {
  let parsed: URL
  try { parsed = new URL(url) } catch { return undefined }
  const m = CLOUD_HOST.exec(parsed.hostname)
  if (m == null || m[2] === LABEL[target]) return undefined
  parsed.hostname = `${m[1]}.${LABEL[target]}.${m[3]}`
  return `${parsed.protocol}//${parsed.host}`
}
