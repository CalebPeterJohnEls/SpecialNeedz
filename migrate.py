import argparse, pathlib, json, base64, mimetypes, urllib.request, urllib.error, urllib.parse, getpass, time
URL='https://cjdcrjqyhrggjtprvurz.supabase.co'; KEY='sb_publishable_RfTzQ21nadsiBMzIqXfDHw_XDW4gdG4'
p=argparse.ArgumentParser();p.add_argument('folder');p.add_argument('--dry-run',action='store_true');args=p.parse_args();root=pathlib.Path(args.folder).resolve();s=(root/'original_index.html').read_text(encoding='utf-8'); rows,_=json.JSONDecoder().raw_decode(s.split('window.MEMORIES=',1)[1]); token=None
def request(path,method='GET',body=None,mime='application/json',extra=None):
    headers={'apikey':KEY,'Content-Type':mime,**(extra or {})}
    if token: headers['Authorization']='Bearer '+token
    if isinstance(body,(dict,list)): body=json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(URL+path,data=body,headers=headers,method=method),timeout=180) as r:
            raw=r.read(); return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e: raise RuntimeError(f'{e.code}: {e.read().decode(errors="replace")}') from None
def read(src):
    if src.startswith('data:'):
        head,content=src.split(',',1);return base64.b64decode(content),head[5:].split(';')[0]
    path=(root/src).resolve();path.relative_to(root);return path.read_bytes(),mimetypes.guess_type(path)[0] or 'application/octet-stream'
def upload(src,path):
    b,m=read(src)
    if len(b)>52428800: raise ValueError('File exceeds 50 MiB storage limit')
    if not args.dry_run:
        try: request('/storage/v1/object/scrapbook/'+urllib.parse.quote(path,safe='/'),'POST',b,m,{'x-upsert':'false'})
        except RuntimeError as e:
            if 'Duplicate' not in str(e) and 'already exists' not in str(e): raise
    return path
if not args.dry_run:
    auth=request('/auth/v1/token?grant_type=password','POST',{'email':input('Admin email: '),'password':getpass.getpass('Admin password: ')})
    token=auth['access_token'];uid=auth['user']['id']; profile=request('/rest/v1/profiles?select=approved,admin&id=eq.'+uid)
    if not profile or not profile[0]['approved'] or not profile[0]['admin']: raise SystemExit('Approved admin required')
    existing={x['id'] for x in request('/rest/v1/memories?select=id')}
else: uid='dry-run';existing=set()
failed=[]
for i,m in enumerate(rows,1):
    try:
        if m['id'] in existing: print(i,'Already imported');continue
        path=upload(m['src'],uid+'/import/'+m['id']+('.mp4' if m['type']=='video' else '.jpg'))
        poster=None
        if m['type']=='video' and m.get('thumb'):
            try: poster=upload(m['thumb'],uid+'/import/'+m['id']+'-poster.jpg')
            except Exception as e: print('Poster warning:',e)
        row={k:m[k] for k in ('id','year','type','title')};row.update(path=path,poster=poster,caption=m.get('caption',''),duration=m.get('duration'))
        if not args.dry_run: request('/rest/v1/memories','POST',row,extra={'Prefer':'return=minimal'})
        print(f'{i}/{len(rows)} OK {m["title"]}')
    except Exception as e: failed.append((m['id'],str(e)));print('FAILED',i,e)
try: upload('banner-group.jpg',uid+'/banner-group.jpg')
except Exception as e: failed.append(('banner',str(e)))
pathlib.Path('migration-failures.json').write_text(json.dumps(failed,indent=2));print('Finished. Failures:',len(failed))

