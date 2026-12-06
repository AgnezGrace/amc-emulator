"""Validate this package's conservative Agent Skills subset."""
import json
import re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def validate(root=ROOT):
    errors = []
    try: reg = json.loads((root/'registry.json').read_text(encoding='utf-8'))
    except (OSError, ValueError) as e: return [str(e)]
    names = set()
    for s in reg['skills']:
        n = s['name']; expected = 'skills/' + n + '/SKILL.md'
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', n) or len(n)>64: errors.append('Invalid name: '+n)
        if n in names: errors.append('Duplicate: '+n)
        names.add(n)
        if s['path'] != expected: errors.append('Path mismatch: '+n); continue
        p = root / expected
        if not p.is_file() or root.resolve() not in p.resolve().parents: errors.append('Missing/unsafe path: '+expected); continue
        lines = p.read_text(encoding='utf-8').splitlines()
        if len(lines)<6 or lines[0]!='---' or lines[1]!='name: '+n or lines[3]!='---': errors.append('Invalid frontmatter: '+n); continue
        try: desc = json.loads(lines[2].removeprefix('description: ') if hasattr(str,'removeprefix') else lines[2][13:])
        except ValueError: errors.append('Invalid description: '+n); continue
        if not desc or len(desc)>1024 or desc!=s['description']: errors.append('Description mismatch: '+n)
        if len(lines)>500: errors.append('Too long: '+n)
        if not s['keywords'] or not all(isinstance(k,str) and k.strip() for k in s['keywords']): errors.append('Invalid keywords: '+n)
    actual = {p.parent.name for p in (root/'skills').glob('*/SKILL.md')}
    if names != actual: errors.append('Registry and skill folders differ')
    if not set(reg['mandatory']).issubset(names): errors.append('Missing mandatory skills')
    for name in ['AGENTS.md','README.md','references/architecture.md','adapters/manual-bootstrap.txt','adapters/native-skills.md']:
        if not (root/name).is_file(): errors.append('Missing '+name)
    return errors
if __name__=='__main__':
    errors=validate()
    if errors:
        print('\n'.join(errors)); raise SystemExit(1)
    print('PASS: package structure, skill metadata, registry and bootstrap')
