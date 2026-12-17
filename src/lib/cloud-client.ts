/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { HttpMethod } from '../cloud/types.ts'
import { getResolvedConfig } from '../config/store.ts'
import { clientHeaders } from './meta.ts'
import { YamlResponse, isYamlContentType } from './yaml-response.ts'
import { HttpResponseError } from './http-errors.ts'
import { buildUrl, readText, send, warnIfPlaintext } from './http-core.ts'

/**
 * Parameters for a single Cloud API request.
 */
export interface CloudRequestParams {
  method: HttpMethod
  path: string
  querystring?: Record<string, string>
  headers?: Record<string, string>
  body?: unknown
}

function hasIfMatch (headers: Record<string, string> | undefined): boolean {
  if (headers == null) return false
  return Object.keys(headers).some((name) => name.toLowerCase() === 'if-match')
}

/**
 * Lightweight HTTP client for Elastic Cloud control plane APIs.
 *
 * Uses the native `fetch` API rather than `@elastic/transport`, since the
 * Cloud API is a standard REST service with no ES-specific connection
 * pooling, sniffing, or product-check requirements.
 */
export class CloudClient {
  readonly baseUrl: string
  private readonly apiKey: string
  private _fetch: typeof fetch = globalThis.fetch

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.apiKey = apiKey
    warnIfPlaintext(this.baseUrl)
  }

  /**
   * Sends an HTTP request to the Cloud API and returns the parsed JSON response.
   *
   * @throws {HttpResponseError} on non-2xx responses
   * @throws {ConnectionError} when the request never reached the server
   */
  async request(params: CloudRequestParams): Promise<unknown> {
    return (await this.requestWithMeta(params)).body
  }

  /** Same request as {@link request}, plus the response ETag when the server sent one. */
  async requestWithMeta(params: CloudRequestParams): Promise<{ body: unknown, etag?: string }> {
    const path = process.env['ELASTIC_CLOUD_ADMIN_API'] === 'true'
      ? params.path.replace('/api/v1/serverless/', '/api/v1/admin/serverless/')
      : params.path
    const url = buildUrl(this.baseUrl, path, params.querystring)

    const headers: Record<string, string> = {
      ...clientHeaders(),
      'Authorization': `ApiKey ${this.apiKey}`,
      'Accept': 'application/json',
    }
    for (const [name, value] of Object.entries(params.headers ?? {})) {
      if (name.toLowerCase() === 'authorization' || name.toLowerCase() === 'content-type') continue
      headers[name] = value
    }

    const init: RequestInit = { method: params.method, headers, redirect: 'error' }

    if (params.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(params.body)
    }

    const response = await send(this._fetch, url, init)

    if (!response.ok) {
      const text = await readText(response)
      const message = response.status === 412 && hasIfMatch(params.headers)
        ? 'ETag mismatch, GET again'
        : `Cloud API error ${response.status}: ${text}`
      throw new HttpResponseError(response.status, text, message)
    }

    const etag = response.headers.get('etag') ?? undefined
    const contentType = response.headers.get('content-type') ?? ''
    const text = await readText(response)
    const meta = etag != null && etag !== '' ? { etag } : {}
    if (text.length === 0) return { body: {}, ...meta }
    // YAML bodies are wrapped so the output layer prints them verbatim by default and parses
    // them to JSON only under `--json`.
    if (isYamlContentType(contentType)) return { body: new YamlResponse(text), ...meta }
    return { body: JSON.parse(text), ...meta }
  }

  /**
   * @internal test seam — replaces the fetch implementation for unit tests
   */
  _testSetFetch(fn: typeof fetch): void {
    this._fetch = fn
  }
}

let _client: CloudClient | undefined

/**
 * Returns a lazily-created, cached `CloudClient` configured from the
 * resolved config context's `cloud` service block.
 *
 * @throws {Error} with `missing_config` when no Cloud service is configured
 */
export function getCloudClient(): CloudClient {
  if (_client != null) return _client

  const config = getResolvedConfig()
  const cloud = config?.context.cloud

  if (cloud == null) {
    throw new Error(
      'missing_config: No Cloud connection configured in the active context. ' +
      'Run `elastic config context add` with `--cloud-api-key`.'
    )
  }

  const { url, auth } = cloud

  const apiKey = auth != null && 'api_key' in auth ? auth.api_key : undefined

  if (apiKey == null) {
    throw new Error(
      'missing_config: Cloud auth requires an api_key. ' +
      'Run `elastic config context add` with `--cloud-api-key`.'
    )
  }

  _client = new CloudClient(url, apiKey)
  return _client
}

/**
 * Resets the cached CloudClient instance.
 *
 * @internal test seam — call in `afterEach` to prevent instance reuse across tests
 */
export function _testResetCloudClient(): void {
  _client = undefined
}
