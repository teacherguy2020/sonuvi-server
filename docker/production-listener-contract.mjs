import process from 'node:process';

const fail = message => { process.stderr.write(`production listener contract refused: ${message}\n`); process.exit(64); };
const value = name => String(process.env[name] ?? '').trim();
const required = (name, expected) => { if (value(name) !== expected) fail(`${name} must be ${expected}`); };
const absentOrZero = name => { if (value(name) && value(name) !== '0') fail(`${name} would enable an additional listener`); };

const role = process.argv[2];
if (!['api', 'web'].includes(role)) fail('role must be api or web');
if (value('SONUVI_EXECUTION_MODE') !== 'production') fail('execution mode must be production');
if (value('SONUVI_REHEARSAL_STATE_ROOT')) fail('rehearsal state must not be mounted');
if (role === 'api') {
  required('PORT', '3101');
  required('SONUVI_API_LISTEN_HOST', '127.0.0.1');
  required('SONUVI_LOCAL_HTTPS_ENABLED', '1');
  // API creates only 3101/127.0.0.1, 8445/127.0.0.1 and 8443/0.0.0.0.
  // Refuse optional API listeners rather than silently changing host exposure.
  absentOrZero('SONUVI_HARDWARE_ENABLED');
  absentOrZero('ENABLE_DLNA_MEDIA_SERVER');
  if (value('SONUVI_WEB_PORT') || value('SONUVI_WEB_HOST') || value('SONUVI_FRESH_BROWSER_HTTPS')) fail('API must not inherit web listener settings');
} else {
  required('SONUVI_WEB_PORT', '8101');
  required('SONUVI_WEB_HOST', '0.0.0.0');
  required('SONUVI_LOCAL_HTTPS_ENABLED', '1');
  required('SONUVI_FRESH_BROWSER_HTTPS', '0');
  if (value('PORT') || value('SONUVI_API_LISTEN_HOST')) fail('web must not inherit API listener settings');
  if (value('SONUVI_WEB_TLS_CERT') || value('SONUVI_WEB_TLS_KEY') || value('SONUVI_WEB_TLS_PORT')) fail('custom web TLS would add a listener');
}
