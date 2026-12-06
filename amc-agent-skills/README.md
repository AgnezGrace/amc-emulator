# AMC Agent Skills
Portable, English-language skills for Adaptive Modular Console. Version 1.0.0. Source audit: see `references/architecture.md`.

## Quick start
Extract `amc-agent-skills/` into the AMC repository root, or place it in an agent-readable workspace. This pack is not game runtime code. It does not add dependencies to AMC, modify source, or install anything globally.

For a universal manual load (including AI Studio Build), open `adapters/manual-bootstrap.txt` and send its contents to the agent. The agent reads `AGENTS.md`, the registry, relevant skills and live source. The Python router is optional; no shell needed to read Markdown. Repeat bootstrap in fresh conversations when needed. A file alone does not force an agent to follow it.

For hosts supporting Agent Skills, see `adapters/native-skills.md`. Keep the `SKILL.md` names and frontmatter intact. Use only supported installation/discovery mechanisms. The pack uses standard name/description frontmatter; no vendor-specific features are required. Native skills remain useful on their own; the architecture reference and registry live at pack level and are optional in native-only installation.

## Local utilities (Python 3.8+, standard library only)
From the pack folder:
```
python3 scripts/router.py "Fix Serpent Grid wildlife collision"
python3 scripts/router.py "Fix save import" --format json
python3 scripts/router.py "Improve feline locomotion" --load
python3 scripts/validate.py
python3 -m unittest discover -s tests -v
```
Router selects mandatory context plus keyword matches; it does not call an AI, install anything, execute skills, or interpret arbitrary scripts. Review candidates semantically and read the appropriate files. `--load` prints selected instructions; default prints compact selection only. Unknown tasks fall back to context. Validator checks this pack's schema/structure, not all vendor runtimes. Tests validate router and pack, not AMC gameplay.

## Contents
- `AGENTS.md`: portable bootstrap.
- `registry.json`: lightweight skill metadata.
- `skills/`: twelve domain skills using SKILL.md format.
- `references/architecture.md`: pinned source map and verified contracts.
- `adapters/`: manual and native loading guides.
- `scripts/`, `tests/`: optional local selection, validation and self-tests.

No native install has been tested in Codex, Claude, Antigravity or Google AI Studio Build. Use manual reading when discovery is unsupported. No changes were pushed to GitHub.
