"""Offline / installable-shell smoke test against a production build.
All Google Sheets responses are intercepted test data; this proves nothing about
real Google reads, native "Add to Home Screen" on iOS Safari / Android Chrome,
or the iOS safe area (those need a device).

Build and serve a production bundle with dummy configuration first, e.g.
  VITE_GOOGLE_SHEETS_API_KEY=test VITE_GOOGLE_SHEETS_CATALOG_ID=catalog npm run build
  npm run preview -- --port 4188 --host 127.0.0.1
then: python3 scripts/offline_browser_smoke.py --url http://127.0.0.1:4188
(add --base /trip-mate/ when the build used VITE_BASE_PATH=/trip-mate/).
"""
import argparse
import json
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:4188')
parser.add_argument('--base', default='/')
parser.add_argument('--chrome', help='Optional path to a Chrome/Chromium executable')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
book = json.loads((root / 'frontend/src/data/demo.json').read_text())
state = {'mode': 'ok'}  # ok | denied

def sheets(route):
    cors = {'access-control-allow-origin': '*'}
    if state['mode'] == 'denied':
        route.fulfill(status=403, headers=cors, json={'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'The caller does not have permission'}})
        return
    ranges = parse_qs(urlparse(route.request.url).query).get('ranges', [])
    route.fulfill(headers=cors, json={'valueRanges': [{'values': book[r.split('!')[0].strip("'")]} for r in ranges]})

with sync_playwright() as p:
    options = {'headless': True}
    if args.chrome:
        options['executable_path'] = args.chrome
    browser = p.chromium.launch(**options)
    try:
        context = browser.new_context(viewport={'width': 390, 'height': 800}, service_workers='allow')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        context.route('https://sheets.googleapis.com/**', sheets)
        trip = args.url.rstrip('/') + args.base + 'trip/T001/'

        # Cold start: online visit installs the shell and stores the public snapshot.
        page.goto(trip + 'overview')
        expect(page.get_by_role('heading', name='旅程總覽')).to_be_visible()
        page.evaluate('navigator.serviceWorker.ready')
        manifest_href = page.locator('link[rel=manifest]').get_attribute('href')
        manifest = json.loads(__import__('urllib.parse').parse.unquote(manifest_href.split(',', 1)[1]))
        assert manifest['start_url'].endswith(args.base + 'trip/T001/overview') and '?' not in manifest['start_url']
        assert manifest['scope'].endswith(args.base)
        nav = page.get_by_role('navigation', name='旅程功能')
        for label in ['行程', '公積金', '支出', '進度', '總覽']:
            nav.get_by_role('link', name=label, exact=True).click()
        page.reload()  # the worker now controls the page
        page.evaluate('navigator.serviceWorker.ready')
        raw = page.evaluate('JSON.stringify(Object.entries(localStorage))')
        for secret in ['公積金', '團員', 'demo_sheet', '開團待辦']:
            assert secret not in raw, secret

        # Offline deep links: read trip works, other tabs say they need the network.
        context.set_offline(True)
        context.unroute('https://sheets.googleapis.com/**')
        page.goto(trip + 'itinerary')
        expect(page.get_by_text('離線中')).to_be_visible()
        expect(page.get_by_text('無法確認這趟旅程是否已停止公開')).to_be_visible()
        expect(page.get_by_role('heading', name='旅遊行程')).to_be_visible()
        page.get_by_role('navigation', name='旅程功能').get_by_role('link', name='支出', exact=True).click()
        expect(page.get_by_text('此功能需要連網')).to_be_visible()
        page.goto(args.url.rstrip('/') + args.base + 'trip/T999/overview')
        expect(page.get_by_text('請先連網')).to_be_visible()

        # Reconnect refreshes; a revoked trip is cleared and never shown from cache.
        context.set_offline(False)
        state['mode'] = 'denied'
        context.route('https://sheets.googleapis.com/**', sheets)
        page.goto(trip + 'overview')
        expect(page.get_by_text('離線中')).to_have_count(0)
        assert 'trip-mate:offline:v1:T001' not in page.evaluate('JSON.stringify(Object.keys(localStorage))')
        context.set_offline(True)
        page.goto(trip + 'overview')
        expect(page.get_by_text('請先連網')).to_be_visible()
        assert not errors, errors
        print('offline smoke passed (mock Sheets data; no device verification)')
    finally:
        browser.close()
