# AMC agent bootstrap
For any AMC task, locate the `amc-agent-skills` pack in the current workspace (or its installed skill directories). This file is an opt-in instruction, not a native installation guarantee.
1. Load `skills/amc-context/SKILL.md` first. Read the registry (`registry.json`) and select only relevant domain skills. Use `python3 scripts/router.py "<task>"` from the pack if shell is available, otherwise select by descriptions. Router is advisory; use task semantics and add missing skills.
2. Read full selected SKILL.md files, then current repository files relevant to the task. `references/architecture.md` is a dated snapshot. Current source and authorized task scope take precedence over stale details.
3. Apply the smallest change consistent with actual host/cartridge boundaries. For changes to code, use `amc-verification`; for any save changes use `amc-memory`. Follow applicable user/repo instructions and security policies.
4. Report selected skills, source revision if known, actual tests, and any unresolved issues. Do not claim native skill loading or execute scripts unless the host supports and authorizes them.
