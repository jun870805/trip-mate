"""Home-screen branding smoke test against a production build served with GitHub
Pages 404 behaviour. NOT executed in the authoring environment (no Playwright
there); record the result of a real run before relying on it.

It checks what the page publishes (title, Apple title, apple-touch-icon links and
the manifest the browser resolves) for two trips with distinct real PNG covers,
a trip without a cover, a cover that fails to load, a slow cover that must not
leak into the next trip, and the return to the list. It proves NOTHING about what
iOS Safari / Android Chrome actually install: that needs a device
(Share > Add to Home Screen, then look at the proposed name and the icon).

  VITE_GOOGLE_SHEETS_API_KEY=test VITE_GOOGLE_SHEETS_CATALOG_ID=catalog npm run build
  python3 scripts/trip_branding_browser_smoke.py                      # base "/"
  VITE_BASE_PATH=/trip-mate/ ... build, then:
  python3 scripts/trip_branding_browser_smoke.py --base /trip-mate/   # sub-path
"""
import argparse
import copy
import json
import struct
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse, parse_qs
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--base', default='/')
parser.add_argument('--dist', default='frontend/dist')
parser.add_argument('--chrome')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
dist = (root / args.dist).resolve()
base = args.base


def png(rgb, w, h):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    def chunk(kind, data):
        body = kind + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')


# Distinct, non-square covers served from a second origin: red/blue with CORS,
# green without CORS (tainted canvas -> shared icon), slow yellow with CORS.
IMAGES = {'/red.png': (png((255, 0, 0), 400, 200), True, 0), '/blue.png': (png((0, 0, 255), 200, 400), True, 0),
          '/green.png': (png((0, 255, 0), 300, 300), False, 0), '/slow.png': (png((255, 255, 0), 300, 300), True, 1.5)}


class Images(BaseHTTPRequestHandler):
    def do_GET(self):
        entry = IMAGES.get(urlparse(self.path).path)
        if entry is None:
            self.send_response(404); self.end_headers(); return
        body, cors, delay = entry
        time.sleep(delay)
        self.send_response(200)
        self.send_header('content-type', 'image/png')
        self.send_header('content-length', str(len(body)))
        if cors:
            self.send_header('access-control-allow-origin', '*')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class Pages(BaseHTTPRequestHandler):
    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        target = dist / path[len(base):] if path.startswith(base) else None
        if target is not None and target.is_dir():
            target = target / 'index.html'
        if target is None or not target.is_file() or not target.resolve().is_relative_to(dist):
            body, status, kind = (dist / '404.html').read_bytes(), 404, 'text/html'
        else:
            body, status = target.read_bytes(), 200
            kind = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}.get(target.suffix, 'application/octet-stream')
        self.send_response(status)
        self.send_header('content-type', kind + '; charset=utf-8' if kind.startswith('text') else kind)
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), Pages)
images = ThreadingHTTPServer(('127.0.0.1', 0), Images)
threading.Thread(target=server.serve_forever, daemon=True).start()
threading.Thread(target=images.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
img = f'http://127.0.0.1:{images.server_port}'

demo = json.loads((root / 'frontend/src/data/demo.json').read_text())
head = demo['旅程清單'][0]
col = head.index
covers = {'T001': '/red.png', 'T002': '/blue.png', 'T003': '', 'T004': '/green.png', 'T005': '/slow.png'}
names = {'T001': '甲趟', 'T002': '乙趟', 'T003': '無封面', 'T004': '圖片失敗', 'T005': '慢速封面'}
catalog = [head]
books = {}
for i, tid in enumerate(covers):
    row = list(demo['旅程清單'][1])
    row[col('旅程ID')], row[col('旅程名稱')], row[col('試算表ID')] = tid, names[tid], f'sheet_{tid}'
    row[col('封面圖片網址')] = img + covers[tid] if covers[tid] else ''
    catalog.append(row)
    book = copy.deepcopy(demo)
    book['旅程設定'][1][demo['旅程設定'][0].index('旅程ID')] = tid
    books[f'sheet_{tid}'] = book
CORS = {'access-control-allow-origin': '*'}


def sheets(route):
    url = urlparse(route.request.url)
    sheet_id = url.path.split('/spreadsheets/')[1].split('/')[0]
    ranges = parse_qs(url.query).get('ranges', [])
    if sheet_id == 'catalog':
        route.fulfill(headers=CORS, json={'valueRanges': [{'values': catalog} for _ in ranges]})
    else:
        book = books[sheet_id]
        route.fulfill(headers=CORS, json={'valueRanges': [{'values': book[r.split('!')[0].strip("'")]} for r in ranges]})


def trip(tid, tab='overview'):
    return f'{origin}{base}trip/{tid}/{tab}'


def published(page):
    """Everything the page currently offers to a native add-to-home-screen flow."""
    data = page.evaluate("""() => ({
        title: document.title,
        apple: document.querySelector('meta[name=apple-mobile-web-app-title]').content,
        touch: [...document.querySelectorAll('link[rel=apple-touch-icon]')].map(l => l.getAttribute('href')),
        manifest: document.querySelector('link[rel=manifest]').href,
    })""")
    data['manifest'] = json.loads(unquote(data['manifest'].split(',', 1)[1])) if data['manifest'].startswith('data:') else None
    return data


def pixel(data_url):
    return __import__('base64').b64decode(data_url.split(',', 1)[1])[:8]


def wait_cover(page, name, has_cover=True):
    page.wait_for_function('(n) => document.title === n', arg=name)
    if has_cover:
        page.wait_for_function("() => document.querySelectorAll('link[rel=apple-touch-icon]').length === 2")


def check_branded(page, tid, expect_cover):
    state = published(page)
    assert state['title'] == state['apple'] == names[tid], state
    manifest = state['manifest']
    assert manifest['name'] == names[tid] and manifest['start_url'] == trip(tid) and manifest['scope'] == f'{origin}{base}', manifest
    shared = f'{origin}{base}icon.png'
    assert state['touch'][0] == f'{base}icon.png' or state['touch'][0].endswith('icon.png'), state['touch']
    if expect_cover:
        assert len(state['touch']) == 2 and state['touch'][1].startswith('data:image/png'), state['touch']
        assert [i['src'] for i in manifest['icons']] == [state['touch'][1], shared], manifest['icons']
    else:
        assert len(state['touch']) == 1 and [i['src'] for i in manifest['icons']] == [shared], state
    return state


def check_shared(page):
    state = published(page)
    assert state['title'] == state['apple'] == '蕃薯旅遊團' and len(state['touch']) == 1, state
    assert state['manifest'] is None or state['manifest']['start_url'].endswith(base), state


with sync_playwright() as p:
    opts = {'headless': True}
    if args.chrome:
        opts['executable_path'] = args.chrome
    browser = p.chromium.launch(**opts)
    try:
        # Two ways in: cold start through the Pages 404 hop (fresh context) and
        # list navigation (same page). Both must end with the same branding.
        for entry in ('deep', 'list'):
            context = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='block')
            context.route('https://sheets.googleapis.com/**', sheets)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            if entry == 'deep':
                page.goto(trip('T001', 'tasks'))
                assert '__trip_route' not in page.url
            else:
                page.goto(f'{origin}{base}')
                page.get_by_text(names['T001']).first.click()
            wait_cover(page, names['T001'])
            red = check_branded(page, 'T001', True)['touch'][1]

            # Switch to a second trip with a different cover: nothing from T001 may remain.
            page.goto(trip('T002'))
            wait_cover(page, names['T002'])
            blue = check_branded(page, 'T002', True)['touch'][1]
            assert red != blue

            # No cover, and a cover that cannot be read: name only, shared icon.
            page.goto(trip('T003'))
            page.wait_for_function('(n) => document.title === n', arg=names['T003'])
            check_branded(page, 'T003', False)
            page.goto(trip('T004'))
            page.wait_for_function('(n) => document.title === n', arg=names['T004'])
            page.wait_for_timeout(1000)
            check_branded(page, 'T004', False)

            # Slow cover then leave quickly: the late image must not decorate T002.
            page.goto(trip('T005'))
            page.wait_for_function('(n) => document.title === n', arg=names['T005'])
            page.get_by_role('link', name='蕃薯旅遊團').first.click()
            page.wait_for_timeout(2500)
            check_shared(page)
            page.goto(trip('T002'))
            wait_cover(page, names['T002'])
            assert check_branded(page, 'T002', True)['touch'][1] == blue

            # Back to the list restores the shared settings.
            page.get_by_role('link', name='蕃薯旅遊團').first.click()
            page.wait_for_function("() => document.title === '蕃薯旅遊團'")
            check_shared(page)
            assert not errors, errors
            context.close()
        print('trip branding smoke OK')
    finally:
        browser.close()
