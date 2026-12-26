"""Exercise the production client with synthetic OAuth and ledger responses. No external requests."""
import json,shutil,subprocess,os,tempfile,mimetypes
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright,expect

app='https://book.example/'
worker='https://api.example'
source=json.loads(subprocess.check_output(['node_modules/.bin/tsx','-e',"import {initial} from './src/ledger';console.log(JSON.stringify(initial()))"]))
seen=[]
def router(route):
 r=route.request
 if r.url.startswith(app):
  file=Path(path)/(urlsplit(r.url).path.lstrip('/') or 'index.html')
  route.fulfill(path=file,content_type=mimetypes.guess_type(str(file))[0] or 'text/plain')
 elif r.url.startswith(worker+'/'):
  headers={'Access-Control-Allow-Origin':app[:-1],'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'}
  def reply(obj):route.fulfill(json=obj,headers=headers)
  if r.method=='OPTIONS':reply({})
  elif r.url.endswith('/config'):reply({'client':'example','nonce':'challenge'})
  elif r.url.endswith('/login'):
   assert r.post_data_json=={'token':'example.token','nonce':'challenge'}
   reply({'actor':'w','token':'in-memory-test','uid':'opaque-test-user'})
  else:
   assert r.headers['authorization']=='Bearer in-memory-test'
   cmd=r.post_data_json
   if cmd:
    seen.append(cmd)
    source['ops'].append({'id':cmd['id']})
   reply({'db':source})
 elif r.url.startswith('https://accounts.google.com/o/oauth2/v2/auth?'):
  qs=parse_qs(urlsplit(r.url).query)
  assert qs['redirect_uri']==[app]
  route.fulfill(status=302,headers={'Location':app+'#state='+qs['state'][0]+'&id_token=example.token'})
 else:route.abort()
with tempfile.TemporaryDirectory() as path,sync_playwright() as pw:
 subprocess.run(['node_modules/.bin/vite','build','--outDir',path],env={**os.environ,'VITE_APP_URL':app,'VITE_WORKER_URL':worker},check=True,stdout=subprocess.DEVNULL)
 b=pw.chromium.launch(executable_path=shutil.which('chromium'))
 ctx=b.new_context(service_workers='block',viewport={'width':390,'height':844})
 ctx.route('**/*',router)
 page=ctx.new_page()
 page.set_default_timeout(6000)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(app)
 def click(t):page.get_by_text(t,exact=True).first.click()
 def enter(p):page.get_by_placeholder('端末用パスフレーズ').fill(p)
 secret='temporary-demo-only'
 click('Google でログイン')
 enter(secret)
 page.get_by_placeholder('もう一度入力').fill(secret)
 click('家計簿を開く')
 expect(page.locator('nav')).to_be_visible()
 ctx.set_offline(True)
 expect(page.locator('header')).to_have_text('オフライン入力')
 click('支出を追加')
 page.locator('.pad').get_by_text('7',exact=True).click()
 page.locator('.tiles button').first.click()
 click('メモを追加')
 page.get_by_label('メモ',exact=True).fill('private-note-example')
 click('保存する')
 expect(page.locator('.pending')).to_contain_text('未送信 1件')
 snapshot=json.dumps(ctx.storage_state(indexed_db=True),ensure_ascii=False)
 for phrase in [secret,'in-memory-test','private-note-example','食費']:
  assert phrase not in snapshot
 assert not seen
 print('OK encrypted queue, no cleartext memo, credential or category in storage')
 # The separate PWA suite covers shell caching. Reload with only the simulated shell.
 page.reload()
 enter('incorrect-passphrase')
 click('オフライン入力を開く')
 expect(page.locator('aside')).to_contain_text('確認してください')
 enter(secret)
 click('オフライン入力を開く')
 expect(page.locator('.pending')).to_contain_text('未送信 1件')
 ctx.set_offline(False)
 page.locator('.pending').click()
 click('再ログイン・同期')
 enter(secret)
 click('家計簿を開く')
 expect(page.locator('header')).to_contain_text('同期済み')
 assert len(seen)==1 and seen[0]['draft']['payer']=='w' and seen[0]['draft']['memo']=='private-note-example'
 assert not errors,errors
 print('OK reload, wrong passphrase rejected, re-auth and exactly one submission')
 b.close()
