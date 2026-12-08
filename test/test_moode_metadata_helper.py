import importlib.util
import io
import pathlib
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location('helper', pathlib.Path(__file__).parents[1] / 'ops/moode-metadata/moode-metadata-helper.py')
helper = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(helper)

class MetadataHelperProtocolTests(unittest.TestCase):
    def request(self, value):
        with mock.patch.object(helper.os, 'read', return_value=(value + '\n').encode()):
            return helper.read_request()

    def test_rejects_path_escape_command_injection_and_control_values(self):
        bad = [
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"../a.flac","tag":"GENRE","value":"x"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"a.flac","tag":"GENRE;id","value":"x"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"a.flac","tag":"GENRE","value":"x\\nwhoami"}',
            '{"contract":"sonuvi.moode-metadata.v1","operation":"read-all","file":"a.flac","tag":"GENRE"}',
        ]
        for raw in bad:
            with self.assertRaises(helper.ProtocolError): self.request(raw)

    def test_quote_is_data_not_an_argument_and_rollback_replaces_only_named_tag(self):
        request = self.request('{"contract":"sonuvi.moode-metadata.v1","operation":"write","file":"Album/a.flac","tag":"GENRE","value":"Christmas \\\"Jazz\\\""}')
        self.assertEqual(request['value'], 'Christmas "Jazz"')
        calls = []
        with mock.patch.object(helper, 'run', side_effect=lambda args: calls.append(args) or ''):
            helper.replace_values('/proc/self/fd/7', 'GENRE', ['Vocal Jazz', 'Christmas "Jazz"'])
        self.assertEqual(calls[0], ['--remove-tag=GENRE', '/proc/self/fd/7'])
        self.assertEqual(calls[1], ['--set-tag=GENRE=Vocal Jazz', '/proc/self/fd/7'])
        self.assertEqual(calls[2], ['--set-tag=GENRE=Christmas "Jazz"', '/proc/self/fd/7'])

    def test_failed_write_reports_ack_error_after_rollback_verification(self):
        request = {'contract': helper.CONTRACT, 'operation': 'write', 'file': 'Album/a.flac', 'tag': 'GENRE', 'value': 'Christmas'}
        output = io.StringIO()
        with mock.patch.object(helper, 'read_request', return_value=request), \
             mock.patch.object(helper, 'open_library_file', return_value=7), \
             mock.patch.object(helper.os, 'close'), \
             mock.patch.object(helper.fcntl, 'flock'), \
             mock.patch.object(helper, 'values_for', side_effect=[['Vocal Jazz'], ['Vocal Jazz']]), \
             mock.patch.object(helper, 'replace_values', side_effect=[helper.ProtocolError('ACK failed'), None]), \
             mock.patch('sys.stdout', output):
            self.assertEqual(helper.main(), 3)
        reply = __import__('json').loads(output.getvalue())
        self.assertFalse(reply['ok'])
        self.assertTrue(reply['rolledBack'])
        self.assertEqual(reply['values'], ['Vocal Jazz'])

if __name__ == '__main__': unittest.main()
