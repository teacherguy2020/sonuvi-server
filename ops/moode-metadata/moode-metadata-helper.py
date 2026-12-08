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
USB_MOUNT = 'USB'
USB_MEDIA_ROOT = '/media'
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
    # A pipe/SSH channel is a byte stream: one read is not one request.  Keep
    # reading through EOF so a fragmented line is accepted but a second line
    # or trailing bytes are never silently ignored.
    data = bytearray()
    while True:
        chunk = os.read(0, min(4096, MAX_INPUT + 1 - len(data)))
        if not chunk:
            break
        data.extend(chunk)
        if len(data) > MAX_INPUT:
            raise ProtocolError('request too large')
    data = bytes(data)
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

def open_library_file(relative, writable=False):
    # moOde's standard topology has a root-owned /var/lib/mpd/music/USB
    # symlink to /media.  Accept only that exact, fixed mapping; every other
    # component is opened with O_NOFOLLOW.
    try:
        root_info = os.lstat(ROOT)
        if stat.S_ISLNK(root_info.st_mode) or not stat.S_ISDIR(root_info.st_mode) or os.path.realpath(ROOT) != ROOT:
            raise ProtocolError('music root unavailable')
        pieces = relative.split('/')
        root_fd = None
        if pieces[0] == USB_MOUNT:
            usb = os.path.join(ROOT, USB_MOUNT)
            usb_info = os.lstat(usb)
            if not stat.S_ISLNK(usb_info.st_mode) or usb_info.st_uid != 0 or os.readlink(usb) != USB_MEDIA_ROOT or os.path.realpath(usb) != USB_MEDIA_ROOT:
                raise ProtocolError('USB library mapping unavailable')
            media_info = os.stat(USB_MEDIA_ROOT)
            if not stat.S_ISDIR(media_info.st_mode) or media_info.st_uid != 0:
                raise ProtocolError('USB library mapping unavailable')
            root_fd = os.open(USB_MEDIA_ROOT, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            pieces = pieces[1:]
        else:
            root_fd = os.open(ROOT, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        if not pieces:
            raise ProtocolError('invalid library path')
        current = root_fd
        root_fd = None
        try:
            for component in pieces[:-1]:
                next_fd = os.open(component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=current)
                os.close(current)
                current = next_fd
            entry = os.stat(pieces[-1], dir_fd=current, follow_symlinks=False)
            if not stat.S_ISREG(entry.st_mode) or entry.st_nlink != 1:
                raise ProtocolError('unsafe FLAC file')
            flags = (os.O_RDWR if writable else os.O_RDONLY) | os.O_NOFOLLOW
            fd = os.open(pieces[-1], flags, dir_fd=current)
        finally:
            os.close(current)
    except OSError as error:
        raise ProtocolError('library file unavailable') from error
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        os.close(fd)
        raise ProtocolError('unsafe FLAC file')
    return fd

def inherited_fds(args):
    descriptors = []
    for value in args:
        match = re.fullmatch(r'/proc/self/fd/(\d+)', str(value))
        if match:
            descriptors.append(int(match.group(1)))
    if not descriptors:
        raise ProtocolError('invalid metadata file descriptor')
    return tuple(sorted(set(descriptors)))

def run(args):
    completed = subprocess.run([METAFLAC, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, check=False, pass_fds=inherited_fds(args))
    if len(completed.stdout) > MAX_OUTPUT: raise ProtocolError('metaflac output too large')
    if completed.returncode != 0: raise ProtocolError('metaflac failed')
    return completed.stdout.decode('utf-8', 'strict')

class LibraryFile:
    # Re-open and revalidate after every metaflac invocation.  metaflac may
    # atomically replace a file; retaining only the original descriptor would
    # otherwise read an unlinked old inode after a successful update.
    def __init__(self, relative, writable):
        self.relative = relative
        self.writable = writable
        self.fd = None
        self.refresh()

    @property
    def path(self):
        return '/proc/self/fd/%d' % self.fd

    def refresh(self):
        next_fd = open_library_file(self.relative, writable=self.writable)
        # flock is associated with an open file description.  Release the old
        # descriptor before locking a just-reopened same inode, otherwise a
        # non-replacing metaflac call can deadlock on our own lock.
        previous = self.fd
        if previous is not None:
            os.close(previous)
        self.fd = next_fd
        fcntl.flock(next_fd, fcntl.LOCK_EX if self.writable else fcntl.LOCK_SH)

    def run(self, arguments):
        result = run([*arguments, self.path])
        self.refresh()
        return result

    def close(self):
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None

def all_tags(library_file):
    tags = library_file.run(['--no-utf8-convert', '--export-tags-to=-']).splitlines()
    if any(any(ord(ch) < 32 or ord(ch) == 127 for ch in line) for line in tags): raise ProtocolError('invalid tag output')
    return tags

def values_for(library_file, tag):
    output = '\n'.join(all_tags(library_file))
    prefix = tag + '='
    return [line[len(prefix):] for line in output.splitlines() if line.upper().startswith(prefix)]

def replace_values(library_file, tag, values):
    library_file.run(['--remove-tag=' + tag])
    for value in values: library_file.run(['--set-tag=' + tag + '=' + value])

def main():
    try: request = read_request()
    except ProtocolError as error: fail(str(error))
    library_file = None
    try:
        library_file = LibraryFile(request['file'], writable=request['operation'] == 'write')
        if request['operation'] == 'read-all':
            reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'read-all', 'file': request['file'], 'tags': all_tags(library_file)}
        else:
            before = values_for(library_file, request['tag'])
            if request['operation'] == 'read':
                reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'read', 'file': request['file'], 'tag': request['tag'], 'values': before}
            else:
                expected = [request['value']] if request['value'] else []
                try:
                    replace_values(library_file, request['tag'], expected)
                    after = values_for(library_file, request['tag'])
                    if after != expected: raise ProtocolError('readback mismatch')
                    reply = {'contract': CONTRACT, 'ok': True, 'verified': True, 'operation': 'write', 'file': request['file'], 'tag': request['tag'], 'values': after, 'previous': before}
                except Exception:
                    try:
                        replace_values(library_file, request['tag'], before)
                        restored = values_for(library_file, request['tag']) == before
                    except Exception: restored = False
                    reply = {'contract': CONTRACT, 'ok': False, 'verified': False, 'operation': 'write', 'file': request['file'], 'tag': request['tag'], 'values': before if restored else [], 'previous': before, 'rolledBack': restored, 'error': 'write verification failed'}
                    print(json.dumps(reply, separators=(',', ':'))); return 3
        print(json.dumps(reply, separators=(',', ':')))
    except (ProtocolError, subprocess.TimeoutExpired, UnicodeError):
        fail('metadata operation failed')
    finally:
        if library_file is not None: library_file.close()
    return 0

if __name__ == '__main__': raise SystemExit(main())
