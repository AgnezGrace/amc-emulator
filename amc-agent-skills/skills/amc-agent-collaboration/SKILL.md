---
name: amc-agent-collaboration
description: "Coordinate multi-agent AMC work with targeted patches, branch safety, handoffs and neutral architecture standards."
---


# Multi-agent collaboration
Standardize interfaces and quality, not the intelligence or coding style. AMC has multi-agent contributions; do not infer authorship from code style. Work on the current branch only if intended, inspect status/diff, avoid reverting other work. Never fabricate commit attribution or impersonate another model/person.

- Identify task owner, touched paths, stable interfaces and dependencies. Prefer cartridge-local changes; coordinate shared core/host/schema changes before overlapping edits. Use separate branches/PRs when authorized and available. Do not merge/push/deploy on your own initiative.
- Keep a small plan and stop criteria. Load only relevant skills; avoid repeated full repo scans and unbounded self-repair. Use targeted patches rather than wholesale rewrites. Preserve legitimate diverse implementations where tests and contracts pass.
- If parallel agents modify the same file, review semantic conflicts and save compatibility; do not resolve by blindly taking ours/theirs. Record assumptions, source commit and exact verification status.
- Provide handoff with branch/commit (if known), changed files, rationale, interfaces affected, commands/results, known failures, pending decisions and next safe action. Human approval is needed for destructive changes, release, new external service or breaking migration.
