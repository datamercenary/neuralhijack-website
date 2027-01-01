@AGENTS.md

## Claude Code notes

- `AGENTS.md` is the single source of truth for every agent. Put shared rules there, not here.
- Project skills live in `.claude/skills/`:
  - `new-app`: add a learning tool, game or testbed page that uses the prompt.
  - `preview`: serve the site locally and check it on desktop and on a phone.
- Before finishing a change, run the "Done checklist" in `AGENTS.md`. The first item (prompt output
  stays inside `#shell`) is the one that has gone wrong most often.
