---
description: Configure the Elastic CLI by creating a config file with connection contexts for Elasticsearch, Kibana, and Elastic Cloud.
applies_to:
  stack: preview
  serverless: preview
type: how-to
---

# Configure the Elastic CLI

This guide covers the configuration file format, managing connection contexts with `elastic config`, and using external credential resolvers to keep secrets out of your configuration file.

## Before you begin

[Install the Elastic CLI](./installation.md) before continuing.

## Configure contexts

The CLI organizes connection settings into named contexts. Each context can contain connection and authentication details for one {{es}} endpoint, one {{kib}} endpoint, and one {{ecloud}} endpoint.

One context can be set as the current context. The CLI uses it when a command doesn't specify another context with `--use-context <name>`.

To keep an agent in the current context, set `allow_context_override: false` on that context. The CLI then rejects `--use-context` with `command_blocked`. This does not reject `--config-file` or `ELASTIC_CLI_CONFIG_FILE`.

Contexts are stored in the CLI configuration file. You can edit this file directly or use `elastic config` to update it.

### Edit the configuration file

The CLI looks for a config file in your home directory. The following file names are checked in order:

1. `.elasticrc`
2. `.elasticrc.json`
3. `.elasticrc.yaml`
4. `.elasticrc.yml`

Place your config at `~/.elasticrc.yml` (recommended). To use a file in a different location, pass `--config-file <path>` or set the `ELASTIC_CLI_CONFIG_FILE` environment variable. The flag takes precedence over the environment variable.

`elastic config` and `--save-as` write to the file the CLI loads: the one found by this search, or the one you select with `--config-file` or `ELASTIC_CLI_CONFIG_FILE`. If no config file exists, the CLI creates `~/.elasticrc.yml`. When the target is a `.json` file, the CLI writes JSON instead of YAML.

```yaml
current_context: local <1>

contexts:
  local:
    description: Local development cluster
    elasticsearch:
      url: http://localhost:9200
      auth:
        api_key: your-api-key-here
    kibana:
      url: http://localhost:5601
      auth:
        api_key: your-api-key-here
  staging:
    elasticsearch:
      url: https://my-cluster.es.us-east-1.aws.elastic.cloud
      auth:
        api_key: your-api-key-here
    cloud:
      url: https://api.elastic-cloud.com
      auth:
        api_key: your-cloud-api-key-here
```
1. Sets `local` as the context used when `--use-context` is not specified.

A context can contain any combination of the `elasticsearch`, `kibana`, and `cloud` service blocks. Each block specifies an endpoint URL and optional authentication details. {{es}} and {{kib}} support API key or username and password authentication; {{ecloud}} requires an API key.

:::{include} _snippets/api-key-types.md
:::

Refer to the [CLI configuration reference](./configuration_reference.md) for all available config options.

### Use `elastic config`

The `elastic config` command group creates and maintains contexts and stores secrets in the operating system's credential store when available (macOS Keychain, Linux libsecret, `pass`, Windows Credential Manager). In that case, the configuration file contains a resolver expression such as `$(keychain:...)` instead of the secret value.

```bash
# Add a new context (API key goes to the keychain)
elastic config context add local \
  --description 'Local development cluster' \
  --es-url http://localhost:9200 \
  --es-api-key your-api-key

# List contexts
elastic config context list

# Switch the active context
elastic config current-context set staging

# Patch an existing context
elastic config context edit local --es-url http://localhost:9201

# Change what the context is used for
elastic config context edit local --description 'Local integration tests'

# Open the context as YAML in $EDITOR
elastic config context edit local

# Remove a context (keychain entries are cleaned up)
elastic config context remove old-lab
```

`elastic config context list` shows each context's description when available. Use `--json` for structured output. To clear a description, pass `--description ''` to `context edit`.

When you pass only `--es-url` or only `--kb-url`, `context add` tries to infer the other URL and prints a warning naming it. Pass both flags to skip inference.

- If the hostname has an `es` or `kb` label, as {{serverless-short}} and {{ech}} alias URLs do, the CLI swaps the label. For example, `https://my-project.es.us-east-1.aws.elastic.cloud` becomes `https://my-project.kb.us-east-1.aws.elastic.cloud`.
- Otherwise, if you passed `--es-url` with {{es}} credentials, the CLI reads the {{kib}} URL from the cluster's SAML realm settings, which {{ech}} configures. This requires the `monitor` cluster privilege. If the lookup fails, the context is added without a {{kib}} URL and without a warning.

If no operating system credential store is available or you pass `--inline-secrets`, the CLI writes secrets directly to the configuration file and restricts access to the current user (file mode `0600` on Linux and macOS). It warns you if a configuration file containing inline secrets has broader permissions.

## Verify your configuration

Run `elastic status` to check connectivity and authentication for the services configured in the current context:

```bash
elastic status
```

To check another context without making it the current context, pass `--use-context`:

```bash
elastic --use-context staging status
```

The command reports a result for each configured service (`elasticsearch`, `kibana`, or `cloud`) in the selected context.

## Supported versions and version filtering [versions]

The CLI supports {{serverless-full}} and any 9.x version of the {{stack}}.

The first time you run an `elastic stack` (or `es`/`kb`) command targeting an {{es}} or {{kib}} instance that has no version set in the configuration file, or a version has not been checked in at least 30 days, it auto-detects the version running and filters commands and fields to match:

* For a 9.x version, it hides APIs and fields introduced in a later minor version, and those that exist only in {{serverless-short}}.
* For `serverless`, it hides APIs and fields that are not supported by {{serverless-short}}.

The detected version is stored in your configuration file. Refer to the `version` property in the [configuration file reference](./configuration_reference.md#service-block) for the stored format, when it is refreshed, and when detection is skipped.

Filtering never blocks you:

* If the CLI cannot detect the version, because detection failed or is turned off, all APIs supported by both {{serverless-full}} and hosted clusters will be available.
* If detection fails, for example because the cluster is unreachable, the CLI prints a warning and records the attempt so it does not slow down every command. It tries again after 1 hour. If an earlier detected version exists, the CLI keeps using it and tries again after 30 days.
* If you upgrade your cluster, all existing APIs will still work. Newly added APIs and fields won't be supported until the CLI is upgraded and the `version` value is set appropriately in the configuration file.

If detection picks the wrong version, set `version` to a string such as `"9.1"` or `serverless` in the service block to pin it. To turn detection off, set `detect_version: false` at the top level. To see what was detected, run `elastic status` and read `version.value` under the service in your configuration file.

## Credential-safe project creation
```{applies_to}
serverless: preview
```

When you create a {{serverless-short}} project, the {{ecloud}} API returns default administrator credentials for immediate access. The CLI redacts the password by default. You can access the project with either these credentials or an [API key](docs-content://deploy-manage/api-keys.md). For ongoing access, we recommend using an API key with only the permissions required for your use case.

The CLI provides the following options for handling the default credentials:

- `--save-as <context>` stores the project's endpoints and credentials in a named context. The CLI uses the operating system's credential store when available.
- `--credentials-file <path>` writes a standalone YAML configuration file with file mode `0600` without modifying the main configuration file.
- `--show-credentials` prints the credentials to standard output in plain text. Avoid this option unless you need to capture the password manually.

:::{note}
`--save-as` and `--credentials-file` retain the credentials while keeping the password redacted in standard output, making command output safe to capture in agent and LLM workflows.
:::

For example, create a project and store its endpoints and credentials in a context named `scratch`:

```bash
elastic cloud serverless projects search create \
  --name scratch-es \
  --region-id aws-us-east-1 \
  --wait \
  --save-as scratch
```

You can then use the context to access the project:

```bash
elastic --use-context scratch es info
```

To create a separate configuration file instead, use `--credentials-file`:

```bash
elastic cloud serverless projects search create \
  --name scratch-es \
  --region-id aws-us-east-1 \
  --wait \
  --credentials-file ./scratch.yml
```

You can then use the file as a standalone CLI configuration:

```bash
elastic --config-file ./scratch.yml es info
```

To rotate the default credentials and update an existing context, run:

```bash
elastic cloud serverless projects search reset-credentials \
  --id <project-id> \
  --save-as scratch \
  --force
```

## External credentials

Any string value in the config file can use `$(resolver:params)` expressions to fetch secrets from external sources at runtime.

:::{warning}
Review config files before using them if you didn't write them yourself. The `$(cmd:...)` and `$(file:...)` resolvers run programs and read files on your behalf. This applies especially to CI/CD environments where a repo-checked-in config (for example, via `ELASTIC_CLI_CONFIG_FILE`) can run arbitrary commands on the runner.
:::

`file`
:   Reads the contents of a file (trimmed). Useful for Docker/Kubernetes secrets mounted at `/run/secrets/`.

    ```yaml
    auth:
      api_key: $(file:/run/secrets/elastic_api_key)
    ```

`env`
:   Reads an environment variable.

    ```yaml
    auth:
      api_key: $(env:ELASTIC_API_KEY)
    ```

`cmd`
:   Executes a shell command and uses its stdout (trimmed) as the value.

    ```yaml
    auth:
      api_key: $(cmd:pass show elastic/api-key)
    ```

`keychain` *(macOS only)*
:   Reads a password from the macOS Keychain using `service/account` format.

    ```yaml
    auth:
      api_key: $(keychain:elastic-cli/api-key)
    ```

    To store a value: `security add-generic-password -s elastic-cli -a api-key -w`

`secret_service` *(Linux only)*
:   Reads a secret from GNOME Keyring or KWallet via `secret-tool`.

    ```yaml
    auth:
      api_key: $(secret_service:elastic-cli/api-key)
    ```

    To store a value: `secret-tool store --label='Elastic API Key' service elastic-cli account api-key`

`pass` *(cross-platform)*
:   Reads the first line from `pass show`. Works on Linux, macOS, and Windows (WSL).

    ```yaml
    auth:
      api_key: $(pass:elastic/api-key)
    ```

    To store a value: `pass insert elastic/api-key`

`credential_manager` *(Windows only)*
:   Reads a credential from Windows Credential Manager. Requires the `CredentialManager` PowerShell module.

    ```yaml
    auth:
      api_key: $(credential_manager:elastic-cli/api-key)
    ```

    To store a value: `New-StoredCredential -Target elastic-cli/api-key -UserName _ -Password <key>`

Expressions can appear in any string field, including URLs:

```yaml
elasticsearch:
  url: https://$(env:ES_HOST):9200
  auth:
    api_key: $(keychain:elastic-cli/api-key)
```

## Next steps

- Run `elastic --help` to explore available commands.
- Refer to the [CLI command reference](./index.md) for the full list of available commands.
- Follow [Connect to {{ecloud}} with the Elastic CLI](./manage-elastic-cloud.md) to configure a connection and run example operations against the {{ecloud}} API.
