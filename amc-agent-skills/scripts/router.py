"""Advisory offline skill selection; never executes skill instructions."""
import argparse
import json
import re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def registry():
    return json.loads((ROOT / 'registry.json').read_text(encoding='utf-8'))

def select(task, include=()):
    data = registry()
    task = task.casefold()
    selected = []
    names = set(data['mandatory']) | set(include)
    available = {s['name'] for s in data['skills']}
    if names - available:
        raise ValueError('Unknown skills: ' + ', '.join(sorted(names - available)))
    for s in data['skills']:
        hits = [k for k in s['keywords'] if re.search(r'(?<!\w)' + re.escape(k.casefold()) + r'(?!\w)', task)]
        if s['name'] in names or hits:
            selected.append(dict(name=s['name'], path=s['path'], description=s['description'], matches=hits))
    return selected

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('task')
    p.add_argument('--include', action='append', default=[])
    p.add_argument('--format', choices=['text', 'json'], default='text')
    p.add_argument('--load', action='store_true', help='Print selected SKILL.md contents as text')
    a = p.parse_args()
    try: items = select(a.task, a.include)
    except ValueError as e: p.error(str(e))
    if a.load:
        for i in items:
            file = (ROOT / i['path']).resolve()
            if ROOT not in file.parents: p.error('Unsafe path')
            print('\n--- ' + i['path'] + ' ---\n' + file.read_text(encoding='utf-8'))
    elif a.format == 'json': print(json.dumps(items, indent=2, ensure_ascii=False))
    else:
        for i in items: print(i['name'] + ': ' + i['path'] + (' [' + ', '.join(i['matches']) + ']' if i['matches'] else ' [explicit/mandatory]'))
        print('Advisory only. Review relevance; include amc-verification for code changes and amc-memory for save changes.')
if __name__ == '__main__': main()
