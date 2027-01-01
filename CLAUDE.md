@AGENTS.md

# Claude Code notes

**Only the human runs Git commands.** Claude Code and Codex may suggest commands in chat.
Never execute them, even for read-only checks or in Auto Mode. This includes indirect Git
calls through scripts, IDE actions, tools and delegated work. Follow the human-only Git
control section in AGENTS.md before running any development or verification command.

Claude Code is the primary implementation agent for Milestone 1. Codex reviews.

- Before starting a phase, propose a file plan and wait for approval. Stop at each phase gate
  (1A → 1B → 1C → 1D) and wait for the human to approve before continuing.
- The human is using this project to learn Claude Code, Codex and Git: briefly explain significant
  technical decisions while implementing them.
- When editing simulation hot paths, run `npm run bench` before and after and report the delta.
- End each phase with: summary, files changed, test/lint/build results, open issues,
  a suggested commit message and a concise Codex review handoff prompt.
