# Changelog

## Unreleased

## 0.1.1 — 2026-12-25

- A mistyped threshold is refused instead of switching the check off. `--noise "50 tokens"` or `--budget 5k` became
  NaN, and every comparison with NaN is false: a list that grew from 1,000 to 9,000 tokens passed `check`, and the
  budget was never exceeded. `--fail-on critical` or `--fail-on HIGH` matched no severity and the scan exited 0
  whatever it found. The report looked normal each time. `--noise`, `--budget`, `--max-increase`, `--top` and
  `--window` now must be numbers and `--fail-on` one of high, medium, low, info (any letter case); anything else
  ends with exit code 2 and a line naming the option, before anything is scanned.

## 0.1.0 — first release

- `scan`: every MCP server in the configs of Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Gemini CLI and
  Codex, or one server (`--stdio`, `--url`, `--tools`). Live over stdio, streamable HTTP and the older HTTP+SSE
  transport, or `--offline` from HISTOR's stored definitions; a server that cannot be started falls back to HISTOR.
- Counting: HISTOR's method (each tool `{name, description, input_schema}` in compact JSON, a list is the sum of its
  tools, parts as their JSON values), `o200k_base`; per tool, per part, heaviest schema property; server
  instructions on their own line. `--claude`: Claude's count through Anthropic's token counting API, including the
  tool-use system prompt.
- Rank of each server among 45,922 MCP packages and remote hosts (one list each) from HISTOR's snapshot of
  2026-11-16 (53,399 listed servers).
- Findings: `LIST_ORDER_UNSTABLE`, `LIST_CONTENT_UNSTABLE`, `VOLATILE_TEXT`, `CONTEXT_SHARE`, `DUPLICATE_TOOL_NAME`,
  `REPEATED_TEXT`, `LARGE_ENUM`, `LONG_DESCRIPTION`, `LARGE_SCHEMA`, `DEEP_SCHEMA`.
- Reports: text, JSON, Markdown (also the GitHub job summary), self-contained HTML, SARIF 2.1.0. Price per 1,000
  requests uncached, with a warm cache and with the cache rewritten.
- CI: `snapshot`, `check` (total, descriptions and input schemas each against `--max-increase`, `--noise`,
  `--budget`, `--update`), `diff`; `--fail-on`; a composite GitHub Action.
- `lookup`: HISTOR's record of a package or URL and the token cost of its recent changes.
