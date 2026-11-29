"""Offline / installable-shell smoke test against a production build served with
GitHub Pages 404 behaviour. NOT executed in the authoring environment (no
Playwright there); record the result of a real run before relying on it.

All Google Sheets responses are intercepted test data. This proves nothing about
real Google reads, native "Add to Home Screen" on iOS Safari / Android Chrome,
or the iOS safe area (those need a device).

  VITE_GOOGLE_SHEETS_API_KEY=test VITE_GOOGLE_SHEETS_CATALOG_ID=catalog npm run build
  python3 scripts/offline_browser_smoke.py                       # base "/"
  VITE_BASE_PATH=/trip-mate/ ... build, then:
  python3 scripts/offline_browser_smoke.py --base /trip-mate/    # sub-path
"""
import argparse
import copy
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--base', default='/')
parser.add_argument('--dist', default='frontend/dist')
parser.add_argument('--chrome', help='Optional path to a Chrome/Chromium executable')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
dist = (root / args.dist).resolve()
base = args.base

class Pages(BaseHTTPRequestHandler):
    """Static files under the base; anything else is a real HTTP 404 with 404.html."""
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
        if target is not None and target.name == 'sw.js':
            self.send_header('cache-control', 'no-cache')
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Pages)
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'

demo = json.loads((root / 'frontend/src/data/demo.json').read_text())
# Two trips with different data: T001 -> sheet "sheet_a", T002 -> sheet "sheet_b".
catalog = copy.deepcopy(demo['旅程清單'])
second = list(catalog[1])
second[0], second[1], second[5] = 'T002', '京都二日｜第二趟', 'sheet_b'
catalog.append(second)
books = {'sheet_a': demo, 'sheet_b': copy.deepcopy(demo)}
books['sheet_b']['旅程設定'][1][1] = 'T002'
for row in books['sheet_b']['每日行程'][1:]:
    row[4] = '第二趟專屬行程'
books['sheet_a']['旅程設定'][1][1] = 'T001'
state = {'catalog_listed': ['T001', 'T002'], 'trip_status': {'sheet_a': 200, 'sheet_b': 200}}
CORS = {'access-control-allow-origin': '*'}

def sheets(route):
    url = urlparse(route.request.url)
    sheet_id = url.path.split('/spreadsheets/')[1].split('/')[0]
    ranges = parse_qs(url.query).get('ranges', [])
    if sheet_id == 'catalog':
        rows = [catalog[0]] + [r for r in catalog[1:] if r[0] in state['catalog_listed']]
        route.fulfill(headers=CORS, json={'valueRanges': [{'values': rows} for _ in ranges]})
        return
    status = state['trip_status'].get(sheet_id, 200)
    if status == 403:
        route.fulfill(status=403, headers=CORS, json={'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'The caller does not have permission'}})
    elif status == 404:
        route.fulfill(status=404, headers=CORS, json={'error': {'code': 404, 'status': 'NOT_FOUND', 'message': 'Requested entity was not found.'}})
    else:
        book = books[sheet_id]
        route.fulfill(headers=CORS, json={'valueRanges': [{'values': book[r.split('!')[0].strip("'")]} for r in ranges]})

def snapshot_keys(page):
    return page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('trip-mate:offline:'))")

def trip(tripid, tab):
    return f'{origin}{base}trip/{tripid}/{tab}'

with sync_playwright() as p:
    options = {'headless': True}
    if args.chrome:
        options['executable_path'] = args.chrome
    browser = p.chromium.launch(**options)
    try:
        context = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow')
        context.route('https://sheets.googleapis.com/**', sheets)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))

        # Cold start through the Pages 404 recovery, straight into a sub page.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_role('heading', name='旅遊行程')).to_be_visible()
        assert '__trip_route' not in page.url
        page.evaluate('navigator.serviceWorker.ready')
        page.reload()
        manifest_href = page.locator('link[rel=manifest]').get_attribute('href')
        manifest = json.loads(unquote(manifest_href.split(',', 1)[1]))
        assert manifest['start_url'] == trip('T001', 'overview') and manifest['scope'] == f'{origin}{base}'
        nav = page.get_by_role('navigation', name='旅程功能')
        for label in ['公積金', '支出', '進度', '總覽', '行程']:
            nav.get_by_role('link', name=label, exact=True).click()
        # Visit the second trip too, so isolation can be checked.
        page.goto(trip('T002', 'itinerary'))
        expect(page.get_by_text('第二趟專屬行程').first).to_be_visible()
        assert len(snapshot_keys(page)) == 2
        raw = page.evaluate('JSON.stringify(Object.entries(localStorage))')
        for secret in ['sheet_a', 'sheet_b', '"catalog"', '公積金交易', '團員']:
            assert secret not in raw, secret

        # Same open page loses the connection: it switches to the read-only snapshot.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_role('heading', name='旅遊行程')).to_be_visible()
        context.set_offline(True)
        expect(page.get_by_text('離線中')).to_be_visible()
        expect(page.get_by_text('第二趟專屬行程')).to_have_count(0)  # no mixing of trips
        page.get_by_role('navigation', name='旅程功能').get_by_role('link', name='支出', exact=True).click()
        expect(page.get_by_text('此功能需要連網')).to_be_visible()
        page.goto(trip('T999', 'overview'))
        expect(page.get_by_text('請先連網')).to_be_visible()

        # Reconnect on the same page: catalog is verified, the trip re-read, snapshot refreshed.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_text('離線中')).to_be_visible()
        context.set_offline(False)
        expect(page.get_by_text('離線中')).to_have_count(0)
        expect(page.get_by_role('heading', name='旅遊行程')).to_be_visible()

        # Catalog still lists T001, but its sheet now answers NOT_FOUND / PERMISSION_DENIED.
        for status in (404, 403):
            state['trip_status']['sheet_a'] = status
            page.goto(trip('T001', 'overview'))
            expect(page.get_by_text('離線中')).to_have_count(0)
            assert not any(k.endswith(':T001') for k in snapshot_keys(page)), status
            context.set_offline(True)
            page.goto(trip('T001', 'overview'))
            expect(page.get_by_text('請先連網')).to_be_visible()
            context.set_offline(False)
            state['trip_status']['sheet_a'] = 200
            page.goto(trip('T001', 'overview'))
            expect(page.get_by_role('heading', name='旅程總覽')).to_be_visible()

        # Removed from the catalog: connecting clears it and never falls back.
        state['catalog_listed'] = ['T001']
        page.goto(trip('T001', 'overview'))
        expect(page.get_by_role('heading', name='旅程總覽')).to_be_visible()
        assert not any(k.endswith(':T002') for k in snapshot_keys(page))
        assert not errors, errors
        print(f'offline smoke passed for base {base} (mock Sheets data; no device verification)')
    finally:
        browser.close()
        server.shutdown()
