#!/usr/bin/env python3
"""Copies the files of the Apache Flex SDK that are required by the compile service.

Usage: make-sdk.py FLEX_SDK TARGET
"""
import json, pathlib, re, shutil, sys, zipfile

sdk, target = map(pathlib.Path, sys.argv[1:])


def copy(source, to=None):
    path = target / (to or source)
    path.parent.mkdir(parents=True, exist_ok=True)
    if (sdk / source).is_dir():
        shutil.copytree(sdk / source, path, dirs_exist_ok=True)
    else:
        shutil.copyfile(sdk / source, path)


# The compiler and the libraries listed in its manifest, without the translations (mxmlc_XX.jar)
todo, jars = ['lib/flex-compiler-oem.jar', 'lib/mxmlc.jar'], set()
while todo:
    jar = todo.pop()
    if jar in jars or not (sdk / jar).is_file() or re.search(r'mxmlc_\w+\.jar', jar):
        continue
    jars.add(jar)
    copy(jar)
    with zipfile.ZipFile(sdk / jar) as archive:
        manifest = archive.read('META-INF/MANIFEST.MF').decode().replace('\r\n', '\n').replace('\n ', '') if 'META-INF/MANIFEST.MF' in archive.namelist() else ''
    for line in re.findall(r'(?m)^Class-Path: (.*)$', manifest):
        todo += [str((sdk / jar).parent.joinpath(name).resolve().relative_to(sdk.resolve())) for name in line.split() if name.endswith('.jar') and '..' not in name]

# MiniBuilder expects the library names of Flex 3 and 4.0. core.swc was named flex.swc, and mx.swc was part of
# framework.swc. utilities.swc no longer exists, but code completion requests it and does not start without it.
copy('frameworks/libs/core.swc', 'frameworks/libs/flex.swc')
copy('frameworks/libs/core.swc', 'frameworks/libs/utilities.swc')
copy('frameworks/libs/mx/mx.swc', 'frameworks/libs/mx.swc')
libraries = ['framework', 'spark', 'sparkskins', 'rpc', 'textLayout', 'charts', 'advancedgrids']
for name in libraries:
    copy(f'frameworks/libs/{name}.swc')
for name in libraries + ['mx', 'playerglobal']:
    if (sdk / f'frameworks/locale/en_US/{name}_rb.swc').exists():
        copy(f'frameworks/locale/en_US/{name}_rb.swc')
copy('frameworks/themes/Spark/spark.css')
for file in (sdk / 'frameworks').glob('*'):
    if file.suffix in ('.ser', '.xml') and not re.match(r'air|flex-config-template|build|downloads', file.name):
        copy(f'frameworks/{file.name}')
for name in ('LICENSE', 'NOTICE'):
    copy(name)

# Minimal default configuration. MiniBuilder passes the library paths and the target player for each project.
config = (sdk / 'frameworks/flex-config.xml').read_text(encoding='utf-8')
config = re.sub(r'<!--.*?-->', '', config, flags=re.S)
for tag in ('external-library-path', 'library-path', 'runtime-shared-library-path'):
    config = re.sub(rf'<{tag}\b.*?</{tag}>', '', config, flags=re.S)
config = re.sub(r'<target-player>.*?</target-player>', '<target-player>10.0.0</target-player>', config)
config = config.replace('{locale}', 'en_US')
config = '\n'.join(line for line in config.splitlines() if line.strip())
(target / 'frameworks/flex-config.xml').write_text(config, encoding='utf-8')
