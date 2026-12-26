from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import shutil,zipfile,io
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=shutil.which('chromium'))
 ctx=browser.new_context(service_workers='block')
 page=ctx.new_page()
 page.on('pageerror',lambda e:print('Error',e))
 page.set_default_timeout(4000)
 page.route('https://guide.example/',lambda r:r.fulfill(path='generated/setup.html',content_type='text/html'))
 page.goto('https://guide.example/')
 assert 'function doPost' in page.locator('#gas').input_value()
 page.locator('#app').fill('https://book.example/')
 page.locator('#workerUrl').fill('https://api.example')
 with page.expect_download() as d:
  page.locator('#download').click()
 z=zipfile.ZipFile(io.BytesIO(d.value.path().read_bytes()))
 print(z.namelist())
 assert 'sw.js' in z.namelist() and 'index.html' in z.namelist()
 assert not z.testzip()
 def respond(r):
  f=r.request.url.removeprefix('https://book.example/') or 'index.html'
  r.fulfill(body=z.read(f),content_type='application/javascript' if f.endswith('.js') else 'text/css' if f.endswith('.css') else 'text/html' if f.endswith('.html') else 'image/svg+xml')
 page.route('https://book.example/**',respond)
 page.goto('https://book.example/')
 expect(page.get_by_text('Google でログイン')).to_be_visible()
 print('OK generated ZIP opens to login with no ledger')
 browser.close()
