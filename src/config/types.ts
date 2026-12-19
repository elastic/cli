/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BuiltInProfile } from './profiles.ts'
export type { BuiltInProfile } from './profiles.ts'

/**
 * TypeScript types for the configuration system.
 *
 * - Auth: union of authentication methods (api_key | basic)
 * - ServiceBlock: a service endpoint with auth (url + auth)
 * - Context: a collection of service blocks and optional metadata
 * - ConfigFile: the root config file structure (current_context + contexts map)
 * - ResolvedContext: the active context with only its configured service blocks
 * - ResolvedConfig: typed config passed to command handlers, wrapping ResolvedContext
 */

/** API key authentication credentials. */
export interface ApiKeyAuth {
  api_key: string
}

/** Basic (username + password) authentication credentials. */
export interface BasicAuth {
  username: string
  password: string
}

/** Union of all supported authentication variants. */
export type Auth = ApiKeyAuth | BasicAuth

/** Endpoint URL and authentication credentials for a single service. */
export interface ServiceBlock {
  url: string
  auth?: Auth
}

/**
 * An auto-detected version and when it was last checked (ISO 8601). Expires after
 * 30 days. `value` is absent when detection failed; that is retried after 1 hour.
 */
export interface DetectedVersion {
  value?: string
  checked_ts: string
}

/** A {@link ServiceBlock} for a service whose commands are availability-filtered by version. */
export interface VersionedServiceBlock extends ServiceBlock {
  /**
   * Target version hint: a semver string (e.g. "9.2" or "9.2.3") or "serverless".
   * A plain string is user-pinned and never sniffed; the object form is auto-detected.
   */
  version?: string | DetectedVersion
}

/** Policy controlling which commands are permitted to run. */
export interface CommandPolicy {
  profile?: BuiltInProfile
  allowed?: string[]
  blocked?: string[]
}

/** A named configuration with at least one service block. */
export interface Context {
  /** Literal text describing what the context is used for. */
  description?: string
  elasticsearch?: VersionedServiceBlock
  kibana?: VersionedServiceBlock
  cloud?: ServiceBlock
  commands?: CommandPolicy
  /**
   * When false, the CLI rejects `--use-context` while this context is current.
   * Does not reject `--config-file` or `ELASTIC_CLI_CONFIG_FILE`.
   */
  allow_context_override?: boolean
}

/** The root configuration file structure. */
export interface ConfigFile {
  current_context: string
  contexts: Record<string, Context>
  commands?: CommandPolicy
  default_profile?: BuiltInProfile
  banner?: boolean
  telemetry?: boolean
  /** Auto-detect Elasticsearch/Kibana versions. Defaults to true when absent. */
  detect_version?: boolean
}

/** The active context after resolution — only its configured service blocks, no extras. */
export interface ResolvedContext {
  elasticsearch?: VersionedServiceBlock
  kibana?: VersionedServiceBlock
  cloud?: ServiceBlock
}

/** Typed configuration object passed to command handlers after loading and context resolution. */
export interface ResolvedConfig {
  context: ResolvedContext
  /** Optional command allow/deny policy from the config file. */
  commands?: CommandPolicy
  /** Whether to show the startup banner. Defaults to true when absent. */
  banner?: boolean
  /** Whether to send the x-elastic-client-meta telemetry header. Defaults to true when absent. */
  telemetry?: boolean
  /** Whether to auto-detect service versions. Defaults to true when absent. */
  detect_version?: boolean
}
