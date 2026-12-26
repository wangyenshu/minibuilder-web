#!/usr/bin/env python3
"""Increases the size of the mask shapes in the AsWing library from 1x1 to 100x100 pixels.

Usage: fix-aswing.py SWC...

AsWing clips each component with a 1x1 pixel rectangle that is scaled to the size of the component. For hit tests,
Ruffle 0.8.0 converts the pointer position to the coordinates of the unscaled shape and rounds it to twips
(1/20 pixel). For a 1x1 shape, this makes a strip along the left and top edges of each component insensitive to the
mouse. The size is a constant in the bytecode, drawRect(0, 0, 1, 1), and does not affect rendering.
"""
import re, shutil, sys, zipfile, zlib

# pushbyte 0, pushbyte 0, pushbyte 1, pushbyte 1, followed by callproperty or callpropvoid with 4 arguments
CALL = re.compile(rb'\x24\x00\x24\x00\x24\x01\x24\x01(?=[\x46\x4f](?:[\x80-\xff]{0,2}[\x00-\x7f])\x04)', re.S)

for path in sys.argv[1:]:
    with zipfile.ZipFile(path) as swc:
        files = [(info, swc.read(info)) for info in swc.infolist()]
    with zipfile.ZipFile(path + '.new', 'w', zipfile.ZIP_DEFLATED) as swc:
        for info, data in files:
            if info.filename == 'library.swf':
                assert data[:3] == b'CWS', 'not a zlib-compressed SWF'
                code, count = CALL.subn(b'\x24\x00\x24\x00\x24\x64\x24\x64', zlib.decompress(data[8:]))
                assert count == 2, f'expected AWSprite and AssetPane, found {count} places'
                data = data[:8] + zlib.compress(code, 9)
            swc.writestr(info.filename, data)
    shutil.move(path + '.new', path)
    print('fix-aswing:', path.split('/')[-1])
