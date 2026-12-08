#!/usr/bin/env python3
"""Root-only fixed protocol handler for the Sonuvi FLAC metadata SSH identity."""
import fcntl
import json
import os
import re
import stat
import subprocess
import sys

CONTRACT = 'sonuvi.moode-metadata.v1'
ROOT = '/var/lib/mpd/music'
METAFLAC = '/usr/bin/metaflac'
MAX_INPUT = 12 * 1024
MAX_VALUE = 4096
MAX_OUTPUT = 96 * 1024
FILE_RE = re.compile(r'^(?!/)(?!.*(?:^|/)\.\.?/)[^\x00\r\n]{1,1024}\.flac$', re.I)
TAG_RE = re.compile(r'^[A-Z0-9_:-]{1,64}$')

class ProtocolError(Exception): pass

def fail(message, code=2):
    print(json.dumps({'contract': CONTRACT, 'ok': False, 'verified': False, 'error': message}, separators=(',', ':')))
    raise SystemExit(code)

def read_request():
    data = os.read(0, MAX_INPUT + 1)
    if len(data) > MAX_INPUT: raise ProtocolError('request too large')
    if not data.endswith(b'\n') or b'\n' in data[:-1]: raise ProtocolError('request must be one JSON line')
    try: request = json.loads(data)
    except Exception as error: raise ProtocolError('invalid JSON') from error
    if not isinstance(request, dict) or set(request) - {'contract','operation','file','tag','value'}: raise ProtocolError('invalid request shape')
    if request.get('contract') != CONTRACT or request.get('operation') not in ('read','read-all','write'): raise ProtocolError('unsupported operation')
    if not isinstance(request.get('file'), str) or not FILE_RE.fullmatch(request['file']) or '\\' in request['file'] or any(not piece or piece in ('.','..') for piece in request['file'].split('/')): raise ProtocolError('invalid library path')
    if request['operation'] != 'read-all' and (not isinstance(request.get('tag'), str) or not TAG_RE.fullmatch(request['tag'])): raise ProtocolError('invalid tag')
    if request['operation'] == 'read-all' and ('tag' in request or 'value' in request): raise ProtocolError('invalid read request shape')
    if request['operation'] == 'write':
        value = request.get('value')
        if not isinstance(value, str) or len(value.encode('utf-8')) > MAX_VALUE or any(ord(ch) < 32 or ord(ch) == 127 for ch in value): raise ProtocolError('invalid tag value')
    elif 'value' in request: raise ProtocolError('read request cannot contain value')
    return request

def open_library_file(relative):
    root = os.path.realpath(ROOT)
    if root != ROOT or not os.path.isdir(root): raise ProtocolError('music root unavailable')
    current = os.open(ROOT, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for component in relative.split('/')[:-1]:
            next_fd = os.open(component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
            os.close(current); current = next_fd
        fd = os.open(relative.split('/')[-1], os.O_RDWR | os.O_NOFOLLOW, dir_fd=current)
    finally:
        os.close(current)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode): os.close(fd); raise ProtocolError('not a regular FLAC file')
    return fd

def run(args):
    completed = subprocess.run([METAFLAC, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, check=False)
    if len(completed.stdout) > MAX_OUTPUT: raise ProtocolError('metaflac output too large')
    if completed.returncode != 0: raise ProtocolError('metaflac failed')
    return completed.stdout.decode('utf-8', 'strict')

def all_tags(fd_path):
    tags = run(['--no-utf8-convert', '--export-tags-to=-', fd_path]).splitlines()
    if any(any(ord(ch) < 32 or ord(ch) == 127 for ch in line) for line in tags): raise ProtocolError('invalid tag output')
    return tags

def values_for(fd_path, tag):
    output = '\n'.join(all_tags(fd_path))
    prefix = tag + '='
    return [line[len(prefix):] for line in output.splitlines() if line.upper().startswith(prefix)]

def replace_values(fd_path, tag, values):
    run(['--remove-tag=' + tag, fd_path])
    for value in values: run(['--set-tag=' + tag + '=' + value, fd_path])

def main():
    try: request = read_request()
    except ProtocolError as error: fail(str(error))
    try: fd = open_library_file(request['file'])
    except ProtocolError as error: fail(str(error))
    fd_path = '/proc/self/fd/%d' % fd
    try:
        fcntl.flock(fd, fcntl.LOCK_EX if request['operation'] == 'write' else fcntl.LOCK_SH)
        if request['operation'] == 'read-all':
            reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'read-all', 'file': request['file'], 'tags': all_tags(fd_path)}
        else:
            before = values_for(fd_path, request['tag'])
            if request['operation'] == 'read':
                reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'read', 'file': request['file'], 'tag': request['tag'], 'values': before}
            else:
                expected = [request['value']] if request['value'] else []
                try:
                    replace_values(fd_path, request['tag'], expected)
                    after = values_for(fd_path, request['tag'])
                    if after != expected: raise ProtocolError('readback mismatch')
                    reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'write', 'file': request['file'], 'tag': request['tag'], 'values': after, 'previous': before}
                except Exception:
                    try:
                        replace_values(fd_path, request['tag'], before)
                        restored = values_for(fd_path, request['tag']) == before
                    except Exception: restored = False
                    reply = {'contract': CONTRACT, 'ok': False, 'verified': False, 'operation': 'write', 'file': request['file'], 'tag': request['tag'], 'values': before if restored else [], 'rolledBack': restored, 'error': 'write verification failed'}
                    print(json.dumps(reply, separators=(',', ':'))); return 3
        print(json.dumps(reply, separators=(',', ':')))
    except (ProtocolError, subprocess.TimeoutExpired, UnicodeError):
        fail('metadata operation failed')
    finally:
        os.close(fd)
    return 0
if __name__ == '__main__': raise SystemExit(main())
