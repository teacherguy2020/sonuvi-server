"""Sonuvi HyperPixel client: HTTPS, conditional polling, and RGB565 framebuffer."""
import fcntl
import http.client
import json
import mmap
import os
from pathlib import Path
import ssl
import struct
import sys
import time
from urllib.parse import urlsplit
import zlib

SIZE = 720 * 720 * 2
FORMAT = (720,720,720,720,0,0,16,0,11,5,0,5,6,0,0,5,0)
ROUTE = '/v1/displays/hyperpixel/frame'

def decode(body):
    stream = zlib.decompressobj(31)
    pixels = stream.decompress(body, SIZE + 1)
    if len(pixels) != SIZE or not stream.eof or stream.unused_data:
        raise ValueError('Invalid RGB565 frame')
    return pixels

def fetch(addr, token, ctx, etag):
    headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.sonuvi.rgb565',
               'Accept-Encoding': 'gzip'}
    if etag:
        headers['If-None-Match'] = etag
    with_connection = http.client.HTTPSConnection(addr.hostname, addr.port, context=ctx, timeout=6)
    try:
        with_connection.request('GET', ROUTE, headers=headers)
        with with_connection.getresponse() as resp:
            if resp.status == 304 and etag:
                return None, etag
            if (resp.status != 200 or resp.getheader('Content-Encoding') != 'gzip'
                    or resp.getheader('Content-Type') != 'application/vnd.sonuvi.rgb565'):
                raise ValueError(f'Unexpected frame response: HTTP {resp.status}')
            tag = resp.getheader('ETag')
            if not tag or len(tag) > 100:
                raise ValueError('Missing or invalid frame version')
            return decode(resp.read(SIZE + 4096)), tag
    finally:
        with_connection.close()

def run(config):
    addr = urlsplit(config['url'])
    if (addr.scheme != 'https' or not addr.hostname or addr.path != ROUTE
            or addr.username or addr.password or addr.query or addr.fragment):
        raise ValueError('Expected exact HTTPS frame URL')
    token = config['token']
    if len(token) != 64 or any(c not in '0123456789abcdef' for c in token):
        raise ValueError('Invalid display credential')
    ctx = ssl.create_default_context(cafile=config['ca'])
    with open('/dev/fb0', 'r+b', buffering=0) as fb:
        var = bytearray(160)
        fcntl.ioctl(fb, 0x4600, var)
        if struct.unpack_from('=17I', var) != FORMAT:
            raise RuntimeError('Framebuffer is not native 720x720 RGB565')
        if Path('/sys/class/graphics/fb0/stride').read_text().strip() != '1440':
            raise RuntimeError('Unexpected framebuffer stride')
        with mmap.mmap(fb.fileno(), SIZE) as screen:
            black = bytes(SIZE)
            screen[:] = black
            etag, failures, last_ok = None, 0, time.monotonic()
            while True:
                try:
                    pixels, etag = fetch(addr, token, ctx, etag)
                    if pixels is not None:
                        screen[:] = pixels
                    if failures:
                        print('Frame connection recovered', flush=True)
                    failures, last_ok = 0, time.monotonic()
                    time.sleep(3)
                except (OSError, http.client.HTTPException, ValueError, zlib.error) as exc:
                    failures += 1
                    if failures == 1:
                        print(f'Frame unavailable ({type(exc).__name__}); retrying', flush=True)
                    if etag and time.monotonic() - last_ok >= 45:
                        screen[:] = black
                        etag = None
                    time.sleep(min(30, 2 ** min(failures, 5)))

if __name__ == '__main__':
    run(json.loads(Path(sys.argv[1]).read_text()))
