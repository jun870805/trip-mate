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

def column(rows, name):
    return rows[0].index(name)

# Two trips with different data, built by column name: T001 -> "sheet_a", T002 -> "sheet_b".
catalog = copy.deepcopy(demo['旅程清單'])
head = catalog[0]
catalog[1][column(catalog, '試算表ID')] = 'sheet_a'
second = list(catalog[1])
second[column(catalog, '旅程ID')] = 'T002'
second[column(catalog, '旅程名稱')] = '京都二日｜第二趟'
second[column(catalog, '試算表ID')] = 'sheet_b'
catalog.append(second)
books = {'sheet_a': copy.deepcopy(demo), 'sheet_b': copy.deepcopy(demo)}
books['sheet_a']['旅程設定'][1][column(demo['旅程設定'], '旅程ID')] = 'T001'
books['sheet_b']['旅程設定'][1][column(demo['旅程設定'], '旅程ID')] = 'T002'

def set_titles(sheet_id, text):
    rows = books[sheet_id]['每日行程']
    for row in rows[1:]:
        row[column(rows, '標題')] = text

set_titles('sheet_a', '甲趟標題-初版')
set_titles('sheet_b', '乙趟專屬行程')
state = {'catalog_listed': ['T001', 'T002'], 'trip_status': {'sheet_a': 200, 'sheet_b': 200}, 'reads': {'sheet_a': 0}}
CORS = {'access-control-allow-origin': '*'}

def sheets(route):
    url = urlparse(route.request.url)
    sheet_id = url.path.split('/spreadsheets/')[1].split('/')[0]
    ranges = parse_qs(url.query).get('ranges', [])
    if sheet_id == 'catalog':
        rows = [head] + [r for r in catalog[1:] if r[0] in state['catalog_listed']]
        route.fulfill(headers=CORS, json={'valueRanges': [{'values': rows} for _ in ranges]})
        return
    state['reads'][sheet_id] = state['reads'].get(sheet_id, 0) + 1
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

        def wait_snapshot(trip_id, present=True):
            page.wait_for_function(
                "([id, present]) => Object.keys(localStorage).some(k => k.endsWith(':' + id)) === present",
                arg=[trip_id, present],
            )

        def saved_at(trip_id):
            return page.evaluate("(id) => { const k = Object.keys(localStorage).find(k => k.endsWith(':' + id)); return k ? JSON.parse(localStorage[k]).savedAt : null }", trip_id)

        # Cold start through the Pages 404 recovery, straight into a sub page.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_text('甲趟標題-初版').first).to_be_visible()
        assert '__trip_route' not in page.url
        page.evaluate('navigator.serviceWorker.ready')
        page.reload()
        manifest_href = page.locator('link[rel=manifest]').get_attribute('href')
        manifest = json.loads(unquote(manifest_href.split(',', 1)[1]))
        assert manifest['start_url'] == trip('T001', 'overview') and manifest['scope'] == f'{origin}{base}'
        nav = page.get_by_role('navigation', name='旅程功能')
        for label in ['公積金', '支出', '進度', '總覽', '行程']:
            nav.get_by_role('link', name=label, exact=True).click()
        # A first visit that arrives via ?__trip_route= must already pick the trip manifest:
        # a fresh context has no service worker, so the request really hits the 404 page.
        fresh = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='block')
        fresh.route('https://sheets.googleapis.com/**', sheets)
        first = fresh.new_page()
        first.add_init_script("window.__first = []; new MutationObserver(() => { const l = document.querySelector('link[rel=manifest]'); if (l && !window.__first.length) window.__first.push(l.href) }).observe(document, {childList: true, subtree: true})")
        first.goto(trip('T002', 'tasks'))
        first_href = first.evaluate('window.__first[0]')
        assert unquote(first_href.split(',', 1)[1]).count(trip('T002', 'overview')) >= 1, first_href
        fresh.close()

        page.goto(trip('T002', 'itinerary'))
        expect(page.get_by_text('乙趟專屬行程').first).to_be_visible()
        wait_snapshot('T001')
        wait_snapshot('T002')
        raw = page.evaluate('JSON.stringify(Object.entries(localStorage))')
        for secret in ['sheet_a', 'sheet_b', '"catalog"', '公積金交易', '團員']:
            assert secret not in raw, secret

        # Same open page loses the connection: it switches to the read-only snapshot.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_text('甲趟標題-初版').first).to_be_visible()
        context.set_offline(True)
        expect(page.get_by_text('離線中')).to_be_visible()
        expect(page.get_by_text('甲趟標題-初版').first).to_be_visible()
        expect(page.get_by_text('乙趟專屬行程')).to_have_count(0)  # no mixing of trips
        page.get_by_role('navigation', name='旅程功能').get_by_role('link', name='支出', exact=True).click()
        expect(page.get_by_text('此功能需要連網')).to_be_visible()
        page.goto(trip('T999', 'overview'))
        expect(page.get_by_text('請先連網')).to_be_visible()

        # Reconnect on the same page after the server data changed: new content + newer time.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_text('離線中')).to_be_visible()
        before = saved_at('T001')
        set_titles('sheet_a', '甲趟標題-更新版')
        context.set_offline(False)
        expect(page.get_by_text('甲趟標題-更新版').first).to_be_visible()
        expect(page.get_by_text('離線中')).to_have_count(0)
        page.wait_for_function("(b) => { const k = Object.keys(localStorage).find(k => k.endsWith(':T001')); return JSON.parse(localStorage[k]).savedAt !== b }", arg=before)

        # Catalog still lists T001 but its sheet answers NOT_FOUND / PERMISSION_DENIED.
        for status in (404, 403):
            state['trip_status']['sheet_a'] = status
            with page.expect_response(lambda r: '/spreadsheets/sheet_a/' in r.url and r.status == status):
                page.goto(trip('T001', 'overview'))
            wait_snapshot('T001', present=False)
            context.set_offline(True)
            page.goto(trip('T001', 'overview'))
            expect(page.get_by_text('請先連網')).to_be_visible()
            context.set_offline(False)
            state['trip_status']['sheet_a'] = 200
            page.goto(trip('T001', 'overview'))
            expect(page.get_by_role('heading', name='旅程總覽')).to_be_visible()
            wait_snapshot('T001')

        # Network failure with navigator.onLine still true, no "online" event: retry must
        # re-verify the catalog, so a trip removed there never returns even if its file is public.
        page.goto(trip('T001', 'itinerary'))
        expect(page.get_by_text('甲趟標題-更新版').first).to_be_visible()
        page.route('https://sheets.googleapis.com/**', lambda r: r.abort('failed'))
        page.reload()
        expect(page.get_by_text('離線中')).to_be_visible()
        page.unroute('https://sheets.googleapis.com/**')
        state['catalog_listed'] = ['T002']  # T001's file itself stays publicly readable
        page.get_by_role('button', name='重新連線').click()
        expect(page.get_by_text('找不到這趟旅程')).to_be_visible()
        wait_snapshot('T001', present=False)
        context.set_offline(True)
        page.goto(trip('T001', 'overview'))
        expect(page.get_by_text('請先連網')).to_be_visible()
        assert not errors, errors
        print(f'offline smoke passed for base {base} (mock Sheets data; no device verification)')
    finally:
        browser.close()
        server.shutdown()
