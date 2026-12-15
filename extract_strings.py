import re
import sys

dex_path = sys.argv[1]
out_path = sys.argv[2]

with open(dex_path, 'rb') as f:
    d = f.read()

strings = set()
for m in re.finditer(rb'[ -~]{5,}', d):
    s = m.group().decode('latin1')
    if s not in strings:
        strings.add(s)

with open(out_path, 'w', encoding='utf-8', errors='replace') as f:
    f.write('\n'.join(sorted(strings)))

print(f"extracted {len(strings)} strings")
