#!/usr/bin/env python3
"""Prepare an isolated real-PHP browser fixture; no production mail hooks."""
from pathlib import Path
import shutil
import sys

source=Path(sys.argv[1]).resolve()
root=Path('/tmp/vision-lab-browser')
if root.exists(): shutil.rmtree(root)
root.mkdir(mode=0o700)
shutil.copytree(source,root/'public'/'pinch')
(root/'mail').mkdir(mode=0o700)
transport=root/'capture-mail.py'
transport.write_text("#!/usr/bin/env python3\nfrom pathlib import Path\nimport sys,uuid\nPath('/tmp/vision-lab-browser/mail',str(uuid.uuid4())+'.txt').write_bytes(sys.stdin.buffer.read())\n",encoding='utf-8')
transport.chmod(0o700)
print('Prepared isolated PHP installer and local mail transport.')
