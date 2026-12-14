from pathlib import Path
import ast
p = Path('scanner/history.py')
if not p.is_file():
    print('History module not found; skipped.')
else:
    s = p.read_text()
    old = '        dict(row),\n        retention_days=30,\n        interval_seconds=60'
    new = '        **dict(row),\n        retention_days=30,\n        interval_seconds=60'
    if old in s:
        updated = s.replace(old, new, 1)
        ast.parse(updated)
        p.write_text(updated)
        print('Market History status error repaired.')
    elif new in s:
        print('Market History status already repaired.')
    else:
        print('History layout differs; left unchanged.')
