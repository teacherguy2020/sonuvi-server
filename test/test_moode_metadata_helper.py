import contextlib
import importlib.util
import io
import json
import os
import pathlib
import stat
import sys
import tempfile
import textwrap
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location('helper', pathlib.Path(__file__).parents[1] / 'ops/moode-metadata/moode-metadata-helper.py')
helper = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(helper)

class MetadataHelperProtocolTests(unittest.TestCase):
    def request(self, value, chunks=None):
        chunks = chunks or [(value + '\n').encode(), b'']
        with mock.patch.object(helper.os, 'read', side_effect=chunks):
            return helper.read_request()

    def test_fragmented_stdin_is_joined_and_extra_input_is_rejected(self):
        raw = '{"contract":"sonuvi.moode-metadata.v1","operation":"read","file":"a.flac","tag":"GENRE"}'
        self.assertEqual(self.request(raw, [raw[:19].encode(), (raw[19:] + '\n').encode(), b''])['tag'], 'GENRE')
        with self.assertRaises(helper.ProtocolError): self.request(raw, [(raw + '\n{}').encode(), b''])
        with self.assertRaises(helper.ProtocolError): self.request(raw, [(raw + '\n').encode(), b'extra', b''])

    def test_rejects_path_escape_command_injection_and_control_values(self):
        bad = [
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"../a.flac","tag":"GENRE","value":"x"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"a.flac","tag":"GENRE;id","value":"x"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"a.flac","tag":"GENRE","value":"x\\nwhoami"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"read-all","file":"a.flac","tag":"GENRE"}',
        ]
        for raw in bad:
            with self.assertRaises(helper.ProtocolError): self.request(raw)

    def test_quote_is_data_not_an_argument(self):
        request = self.request('{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"Album/a.flac","tag":"GENRE","value":"Christmas \\"Jazz\\""}')
        self.assertEqual(request['value'], 'Christmas "Jazz"')
        calls = []
        library = mock.Mock()
        library.run.side_effect = lambda args: calls.append(args) or ''
        helper.replace_values(library, 'GENRE', ['Vocal Jazz', 'Christmas "Jazz"'])
        self.assertEqual(calls, [['--remove-tag=GENRE'], ['--set-tag=GENRE=Vocal Jazz'], ['--set-tag=GENRE=Christmas "Jazz"']])

    def test_usb_mapping_is_fixed_and_other_links_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp, 'music'); media = pathlib.Path(temp, 'media')
            root.mkdir(); media.mkdir(); (media / 'SamsungMoode').mkdir()
            target = media / 'SamsungMoode' / 'a.flac'; target.write_text('GENRE=Jazz\n')
            os.symlink(str(media), root / 'USB')
            original_lstat = helper.os.lstat
            def trusted_usb_lstat(path):
                info = original_lstat(path)
                if os.fspath(path) == os.fspath(root / 'USB'):
                    return mock.Mock(st_mode=info.st_mode, st_uid=0)
                return info
            original_stat = helper.os.stat
            def trusted_media_stat(path, *args, **kwargs):
                info = original_stat(path, *args, **kwargs)
                if os.fspath(path) == os.fspath(media):
                    return mock.Mock(st_mode=info.st_mode, st_uid=0)
                return info
            with mock.patch.object(helper, 'ROOT', str(root)), mock.patch.object(helper, 'USB_MEDIA_ROOT', str(media)), mock.patch.object(helper.os, 'lstat', side_effect=trusted_usb_lstat), mock.patch.object(helper.os, 'stat', side_effect=trusted_media_stat):
                fd = helper.open_library_file('USB/SamsungMoode/a.flac')
                os.close(fd)
                os.symlink('/etc', media / 'escape')
                with self.assertRaises(helper.ProtocolError): helper.open_library_file('USB/escape/passwd.flac')
                os.unlink(root / 'USB'); os.symlink('/tmp', root / 'USB')
                with self.assertRaises(helper.ProtocolError): helper.open_library_file('USB/SamsungMoode/a.flac')

    def test_special_and_hardlinked_files_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp, 'music'); root.mkdir(); source = root / 'a.flac'; source.write_text('x')
            with mock.patch.object(helper, 'ROOT', str(root)):
                os.link(source, root / 'b.flac')
                with self.assertRaises(helper.ProtocolError): helper.open_library_file('a.flac')
                os.unlink(root / 'b.flac')
                os.mkfifo(root / 'pipe.flac')
                with self.assertRaises(helper.ProtocolError): helper.open_library_file('pipe.flac')

    def test_read_uses_read_only_open_and_write_uses_read_write_open(self):
        opened = []
        real_open = helper.os.open
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp, 'music'); root.mkdir(); (root / 'a.flac').write_text('x')
            def recording_open(*args, **kwargs):
                opened.append(args[1]); return real_open(*args, **kwargs)
            with mock.patch.object(helper, 'ROOT', str(root)), mock.patch.object(helper.os, 'open', side_effect=recording_open):
                fd = helper.open_library_file('a.flac', writable=False); os.close(fd)
                fd = helper.open_library_file('a.flac', writable=True); os.close(fd)
        self.assertTrue(opened[-2] & os.O_RDONLY == os.O_RDONLY)
        self.assertTrue(opened[-1] & os.O_RDWR == os.O_RDWR)

    def test_read_permits_read_only_file_while_write_reports_access_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp, 'music'); root.mkdir(); track = root / 'a.flac'; track.write_text('x')
            real_open = helper.os.open
            def deny_write(name, flags, *args, **kwargs):
                if name == 'a.flac' and flags & os.O_RDWR:
                    raise PermissionError('read-only file')
                return real_open(name, flags, *args, **kwargs)
            with mock.patch.object(helper, 'ROOT', str(root)), mock.patch.object(helper.os, 'open', side_effect=deny_write):
                fd = helper.open_library_file('a.flac', writable=False); os.close(fd)
                with self.assertRaises(helper.ProtocolError): helper.open_library_file('a.flac', writable=True)

    def test_executable_child_inherits_descriptor_and_temp_rename_is_revalidated(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp, 'music'); root.mkdir(); track = root / 'a.flac'; track.write_text('GENRE=Jazz\n')
            fixture = pathlib.Path(temp, 'metaflac-fixture.py')
            fixture.write_text(textwrap.dedent('''\
                #!%s
                import os, sys, tempfile
                args = sys.argv[1:]; target = next(x for x in args if x.startswith('/proc/self/fd/'))
                real = os.readlink(target)
                if '--export-tags-to=-' in args:
                    sys.stdout.write(open(target).read()); raise SystemExit(0)
                text = open(target).read().splitlines()
                remove = next((x.split('=', 1)[1] for x in args if x.startswith('--remove-tag=')), None)
                settag = next((x.split('=', 1)[1] for x in args if x.startswith('--set-tag=')), None)
                if remove: text = [x for x in text if not x.upper().startswith(remove.upper() + '=')]
                if settag: text.append(settag)
                fd, staged = tempfile.mkstemp(dir=os.path.dirname(real)); os.write(fd, ('\\n'.join(text) + ('\\n' if text else '')).encode()); os.close(fd)
                os.replace(staged, real)
            ''' % sys.executable))
            fixture.chmod(0o755)
            request = {'contract': helper.CONTRACT, 'operation': 'write', 'file': 'a.flac', 'tag': 'GENRE', 'value': 'Christmas'}
            output = io.StringIO()
            with mock.patch.object(helper, 'ROOT', str(root)), mock.patch.object(helper, 'METAFLAC', str(fixture)), mock.patch.object(helper, 'read_request', return_value=request), mock.patch('sys.stdout', output):
                self.assertEqual(helper.main(), 0)
            reply = json.loads(output.getvalue())
            self.assertTrue(reply['ok']); self.assertEqual(reply['values'], ['Christmas'])
            self.assertEqual(track.read_text(), 'GENRE=Christmas\n')

    def test_failed_write_preserves_previous_evidence_without_claiming_unknown_rollback(self):
        request = {'contract': helper.CONTRACT, 'operation': 'write', 'file': 'Album/a.flac', 'tag': 'GENRE', 'value': 'Christmas'}
        output = io.StringIO(); library = mock.Mock()
        with mock.patch.object(helper, 'read_request', return_value=request), mock.patch.object(helper, 'LibraryFile', return_value=library), mock.patch.object(helper, 'values_for', side_effect=[['Vocal Jazz'], RuntimeError('unreadable')]), mock.patch.object(helper, 'replace_values', side_effect=helper.ProtocolError('ACK failed')), mock.patch('sys.stdout', output):
            self.assertEqual(helper.main(), 3)
        reply = json.loads(output.getvalue())
        self.assertFalse(reply['ok']); self.assertFalse(reply['rolledBack']); self.assertEqual(reply['previous'], ['Vocal Jazz'])

if __name__ == '__main__': unittest.main()
