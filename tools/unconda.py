#!/usr/bin/env python3
"""Extracts the files below one or more path prefixes from a conda package (.tar.bz2).

Usage: unconda.py PACKAGE PREFIX=TARGET_DIR...
"""
import pathlib, sys, tarfile

package, *pairs = sys.argv[1:]
targets = [pair.split('=', 1) for pair in pairs]
with tarfile.open(package) as archive:
    for member in archive:
        for prefix, target in targets:
            if member.isfile() and member.name.startswith(prefix):
                path = pathlib.Path(target, member.name[len(prefix):])
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(archive.extractfile(member).read())
