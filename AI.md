# AI-assisted development workflow

**Only the human runs Git commands.** Codex and Claude Code may suggest commands, explain
them and review output supplied by the human. They never run Git directly or indirectly,
including read-only checks, IDE actions and scripts that invoke Git. Auto Mode and plan
approval do not change this rule. See [the shared rules](AGENTS.md#human-only-git-control).

```text
         YOU + CHATGPT
        Design and discuss
                ↓
        CLAUDE PLAN MODE
        Develop a plan
                ↓
          CODEX REVIEW
        Challenge the plan
                ↓
        CLAUDE AUTO MODE
        Implement changes
                ↓
          CODEX REVIEW
        Verify the results
                ↓
              YOU
    Review and run Git commands
```
