#!/usr/bin/env python3
"""Replaces the imports of Adobe AIR classes with the classes in as3/webair.

Usage: webify.py SOURCE_DIR

Modifies the .as files in place. The replacement is limited to import statements, Event.CLOSING and
stage.nativeWindow. Changes to the program logic are in patches/minibuilder.patch.
"""
import pathlib, re, sys

AIR = (r'flash\.filesystem\.(\w+)'
       r'|flash\.desktop\.(\*|\w+)'
       r'|flash\.display\.(Native\w+)'
       r'|flash\.events\.(InvokeEvent|NativeDragEvent)'
       r'|flash\.net\.(navigateToURL)')

changed = 0
for path in sorted(pathlib.Path(sys.argv[1]).rglob('*.as')):
    old = path.read_bytes().decode('utf-8', 'surrogateescape')
    new = re.sub(r'(?m)^(\s*import\s+)(?:' + AIR + r')(\s*;)',
                 lambda m: m[1] + 'webair.' + next(g for g in m.groups()[1:-1] if g) + m.groups()[-1], old)
    new = re.sub(r'\bEvent\.CLOSING\b', 'NativeWindow.CLOSING', new)
    new = re.sub(r'\b((?:\w+\.)*stage)\.nativeWindow\b', r'NativeWindow.of(\1)', new)
    if 'NativeWindow.' in new and 'import webair.NativeWindow;' not in new:
        new = re.sub(r'(?m)^(package[^{]*\{)', r'\1 import webair.NativeWindow;', new, count=1)
    if new != old:
        path.write_bytes(new.encode('utf-8', 'surrogateescape'))
        changed += 1
print(f'webify: {changed} files now use webair')
