# SLATE

**One repo. Clear direction.**

SLATE — **Stephen Lopez Agentic Technical Environment** — is a personal developer workspace for keeping a repository, its goal, its agents, and its progress in one clear place.

SLATE is based on the open-source [T3 Code](https://github.com/pingdotgg/t3code) project. It keeps upstream compatibility where practical while building a more autonomous, repo-focused daily workflow.

## What SLATE is becoming

- A clear project goal, current milestone, and recommended next task
- Autonomous agent execution with milestone check-ins and hard safety gates
- Full visibility into changed code, decisions, tests, logs, and risks
- End-of-day progress, time, and token usage by provider
- A clean workspace centered on one repository

See [BRAND.md](./BRAND.md) for the identity and product principles.

## Supported coding agents

Install and authenticate at least one provider before use:

- Codex: install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`
- Claude: install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`
- Cursor: install [Cursor CLI](https://cursor.com/cli) and run `cursor-agent login`
- OpenCode: install [OpenCode](https://opencode.ai) and run `opencode auth login`

## Run the source build

SLATE currently targets Node `24.13.1` or newer and uses [Vite+](https://viteplus.dev/guide/).

```bash
curl -fsSL https://vite.plus | bash
vp i
vp run dev:desktop
```

The source build stores its state under `~/.slate`, separately from official T3 Code installations.

## Documentation

- [Getting started](./docs/getting-started/quick-start.md)
- [Architecture overview](./docs/architecture/overview.md)
- [Provider guides](./docs/providers/codex.md)
- [Operations](./docs/operations/ci.md)
- [Reference](./docs/reference/encyclopedia.md)

The original MIT license and T3 Tools attribution are preserved in [LICENSE](./LICENSE).
