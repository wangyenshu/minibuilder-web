#!/usr/bin/env python3
"""Extracts individual members of a remote ZIP archive with HTTP range requests.

Usage: fetch-from-zip.py URL MEMBER=FILE...
"""
import io, pathlib, re, subprocess, sys, zipfile


def curl(*args):
    return subprocess.run(['curl', '-fsSL', '--retry', '5', '--retry-all-errors', *args], check=True, stdout=subprocess.PIPE).stdout


class Remote(io.RawIOBase):
    def __init__(self, url):
        self.url, self.at = url, 0
        self.size = int(re.findall(r'(?im)^content-length:\s*(\d+)', curl('-I', url).decode())[-1])

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.at

    def seek(self, offset, whence=0):
        self.at = offset + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buffer):
        end = min(self.at + len(buffer), self.size)
        if self.at >= end: return 0
        data = curl('-r', f'{self.at}-{end - 1}', self.url)
        if len(data) != end - self.at: raise OSError('the server does not support range requests')
        buffer[:len(data)] = data
        self.at = end
        return len(data)


archive = zipfile.ZipFile(io.BufferedReader(Remote(sys.argv[1]), 1 << 20))
for pair in sys.argv[2:]:
    member, target = pair.split('=', 1)
    path = pathlib.Path(target)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(archive.read(member))
    print(f'  {member} ({path.stat().st_size} bytes)')
