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
 app_url = 'https://myaisr.github.io/futari-kakeibo/'
 expect(page.locator('section').first).to_contain_text(app_url)
 page.locator('#workerUrl').fill('https://api.example')
 with page.expect_download() as d:
  page.locator('#download').click()
 z=zipfile.ZipFile(io.BytesIO(d.value.path().read_bytes()))
 print(z.namelist())
 assert 'sw.js' in z.namelist() and 'index.html' in z.namelist()
 assert all(not name.endswith(('.gs', '.mjs')) for name in z.namelist())
 assert not z.testzip()
 def respond(r):
  f=r.request.url.removeprefix(app_url) or 'index.html'
  r.fulfill(body=z.read(f),content_type='application/javascript' if f.endswith('.js') else 'text/css' if f.endswith('.css') else 'text/html' if f.endswith('.html') else 'image/svg+xml')
 page.route(app_url+'**',respond)
 page.goto(app_url)
 expect(page.get_by_text('Google でログイン')).to_be_visible()
 def configure(route):
  assert route.request.headers['origin'] == 'https://myaisr.github.io'
  route.fulfill(json={'client':'test-client','nonce':'test-nonce'},headers={'Access-Control-Allow-Origin':'https://myaisr.github.io','Access-Control-Allow-Headers':'content-type'})
 from urllib.parse import parse_qs, urlsplit
 page.route('https://api.example/config',configure)
 with page.expect_request(lambda r:r.url.startswith('https://accounts.google.com/o/oauth2/v2/auth?')) as google:
  page.route('https://accounts.google.com/**', lambda r:r.fulfill(body='Simulated Google OAuth'))
  page.get_by_text('Google でログイン').click()
 assert parse_qs(urlsplit(google.value.url).query)['redirect_uri']==[app_url]
 print('OK production ZIP opens at the existing Pages URL and sends the expected OAuth redirect')
 browser.close()
