---
name: elastic
description: Run the Elastic CLI from an agent host. Configure a context, run read commands, and handle output and errors without prompting.
---

# Elastic CLI for agents

## Discover and run a command

1. Start with `elastic --help` and follow the relevant namespace with `elastic <namespace> --help` until you find the command.
2. Run `elastic <command> --help --json` to inspect its flags, types, and required fields. For example, run `elastic es search --help --json`.
3. If you're unsure which API to use or how it behaves, look up the API with `elastic docs search` or `elastic docs ask`, then use `elastic docs read` to fetch the relevant documentation.
4. Use `--dry-run` where supported to validate the inputs without executing. Then run the command, preferring `--json` for structured output.

Use `elastic cli-schema` if you need the full command tree. Don't load `docs/cli/schema.json` directly; query the command you need.

## Interactivity

Run the CLI noninteractively. Before any mutation, run the command with `--dry-run` to validate the inputs. For a destructive command, show the planned action to the user and pass `--yes` only after the user explicitly approves that specific command.

## Contexts and credentials

Target a context with `--use-context <name>`. Never pass API keys, passwords, or tokens as flags. They belong in the config file or environment variables.

To start from no configuration, create `~/.elasticrc.yml` with an environment-backed credential (or pass a different path with `--config-file` or `ELASTIC_CLI_CONFIG_FILE`):

```yaml
current_context: default
contexts:
  default:
    elasticsearch:
      url: http://localhost:9200
      auth:
        api_key: $(env:ELASTIC_API_KEY)
```

Then export the key and run a read command to verify the connection:

```bash
export ELASTIC_API_KEY=...
elastic es info --json
```

## Environment

- `ELASTIC_CLI_CONFIG_FILE`: config file path override
- `ELASTIC_CLI_TELEMETRY`: telemetry opt-out
- `ELASTIC_NO_BANNER`: hide the startup banner
- `NO_COLOR`: disable ANSI colors

## Diagnose before retry

Run `elastic status --json` before retrying a failed API call. On `confirmation_required`, read `error.message` to see which flags the command needs. If it calls for `--yes`, get the user's explicit approval before retrying.
