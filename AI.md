# AI-assisted development workflow

**Only the human runs Git commands.** Codex and Claude Code may suggest commands, explain
them and review output supplied by the human. They never run Git directly or indirectly,
including read-only checks, IDE actions and scripts that invoke Git. Auto Mode and plan
approval do not change this rule. See [the shared rules](AGENTS.md#human-only-git-control).

## Major feature workflow

| Stage | Owner | Outcome |
| --- | --- | --- |
| Design | Human and Codex | Describe the player experience and the smallest useful prototype. |
| Plan | Claude Code, then Codex | Propose the plan and independently review it. |
| Branch | Human | Approve the plan and confirm the active feature branch before implementation. |
| Prototype | Claude Code | Implement the approved mechanic and suggest a save point. |
| Play | Human | Try the controls and judge fun, clarity, strategy and fairness. |
| Refine | Claude Code and Codex | Address feedback, verify correctness and list deferred work. |
| Release | Human | Approve gameplay, review Codex findings, open the pull request and merge after checks pass. |

Keep `main` stable. For the Destroyer, use `feature/destroyer`. Only the human runs Git
commands, opens pull requests or merges. Prefer Squash and merge. Leave the existing
automatic Pages deployment on `main` intact.

## When to stop

Separate critical correctness blockers from usability concerns, balance observations and
future enhancements. Let the human try the prototype before fine-tuning it. After two
unsuccessful corrective iterations on the same problem, pause that work. Record the
evidence in TASKS.md, request independent Codex review and wait for the human to choose
the next direction. See [the stopping rule](AGENTS.md#playability-first-and-scope-control).
