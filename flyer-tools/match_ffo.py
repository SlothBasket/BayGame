"""Match remaining flyer items to our own public FFO product records."""
from match_catalogs import *
from difflib import SequenceMatcher
from html import unescape
DOMAIN='https://www.flfishingoutfitters.com'
public_images=json.loads((ROOT.parent/'customer-flyer/images.js').read_text().split('window.FFO_IMAGES = ')[1].split(';\n')[0])
pending=[e for e in entries if e['name'] not in public_images and (e['upc'] or e['sku'])]
def words(s):
 s=urllib.parse.unquote(s).lower().replace('™','').replace('®','').replace('é','e')
 return re.findall(r'[a-z0-9]+',s)
def score(e,url):
 slug=urllib.parse.urlsplit(url).path.rsplit('/',1)[-1].removesuffix('.html')
 a=words(e['name']);b=words(slug)
 if not a or not b:return 0
 # Require the brand or another distinctive first word. Some product URLs omit brand.
 brand=a[0] if a[0]!='new' else a[2] if len(a)>2 else ''
 overlap=set(a)&set(b)
 if brand not in b and not (len(overlap)>=3 and len(b)>=3):return 0
 # Reward model words rather than color/size suffixes; shorter exact family URLs rank highly.
 return .52*(len(overlap)/len(set(b)))+.27*(len(overlap)/len(set(a)))+.21*SequenceMatcher(None,' '.join(a[:min(len(a),len(b)+2)]),' '.join(b)).ratio()
def fetch_product(u):
 u=u.split('?')[0]+'?format=json'
 j=json.loads(request(u,6_000_000));p=j.get('product',{})
 return p
def get_variant(p,e):
 variants=p.get('variants') or {}
 if isinstance(variants,dict):vs=list(variants.values())
 elif isinstance(variants,list):vs=variants
 else:vs=[]
 if not vs:vs=[p]
 matched=[v for v in vs if match_variant(e,{'barcode':v.get('ean'),'sku':v.get('sku')})]
 if len(matched)==1:return matched[0]
 return None
def extract_image(p,v,raw_url):
 # The product JSON explicitly assigns an image ID to each variant. Find that same
 # ID in product images, or in the product HTML open-graph/gallery URLs.
 iid=str(v.get('image') or '')
 if not iid or iid=='0':return None
 images=p.get('images') or {}
 def walk(x):
  if isinstance(x,dict):
   for k,val in x.items():
    if str(k)==iid:
     for z in walk(val):yield z
    elif isinstance(val,(dict,list)):
     yield from walk(val)
    elif isinstance(val,str) and ('/'+iid+'/' in val or '/'+iid+'.' in val):yield val
  elif isinstance(x,list):
   for z in x:yield from walk(z)
  elif isinstance(x,str) and ('/'+iid+'/' in x or '/'+iid+'.' in x):yield x
 cand=[unescape(x) for x in walk(images) if x.startswith('https://') and 'cdn.shoplightspeed.com/' in x]
 # Some Lightspeed images are integer IDs without URLs. The official CDN path
 # comes from the shop's own gallery and known file ID; use actual observed path.
 if not cand:
  return None
 return cand[0]
def verify(name,im):
 try:
  with urllib.request.urlopen(urllib.request.Request(im['url'],headers={'User-Agent':UA,'Range':'bytes=0-1023'}),timeout=10) as r:
   if r.headers.get_content_type().startswith('image/') and r.read(128):return True
 except Exception:pass
 return False
def main():
 rp=urllib.robotparser.RobotFileParser();rp.parse(request(DOMAIN+'/robots.txt',200000).decode('utf8','replace').splitlines());delay=max(2,rp.crawl_delay(UA) or rp.crawl_delay('*') or 2)
 sitemap=request(DOMAIN+'/sitemap.xml',3_000_000).decode('utf8','replace')
 urls=[unescape(x) for x in re.findall(r'<loc>(.*?)</loc>',sitemap) if x.endswith('.html') and urllib.parse.urlsplit(x).netloc=='www.flfishingoutfitters.com']
 print('SITEMAP_PRODUCTS',len(urls),'PENDING',len(pending),flush=True)
 # Pick only the strongest candidate page per description, then group to one request per page.
 candidates={}
 for e in pending:
  scored=sorted(((score(e,u),u) for u in urls),reverse=True)
  if scored and scored[0][0]>.44:
   candidates.setdefault(scored[0][1],[]).append(e)
 print('CANDIDATE_PAGES',len(candidates),flush=True)
 found={};seen=set();last=0
 for i,(url,es) in enumerate(sorted(candidates.items(),key=lambda kv:-len(kv[1])),1):
  if not rp.can_fetch(UA,url+'?format=json'):continue
  time.sleep(max(0,delay-(time.monotonic()-last)));last=time.monotonic()
  try:
   p=fetch_product(url)
   if i<=3:print('FFO_IMAGE_SCHEMA',p.get('title'),json.dumps(p.get('images'))[:2500],flush=True)
   # Match every remaining identifier against this record, not just the fuzzy candidate name.
   for e in pending:
    if e['name'] in found:continue
    v=get_variant(p,e)
    if not v:continue
    im=extract_image(p,v,url)
    if not im:
     # Keep evidence from the actual product page if image IDs are stored as numbers only.
     iid=str(v.get('image') or '')
     if iid and iid!='0':
      time.sleep(max(0,delay-(time.monotonic()-last)));last=time.monotonic()
      h=request(url,4_000_000).decode('utf8','replace')
      m=re.findall(r'https://cdn\.shoplightspeed\.com/shops/633555/files/'+re.escape(iid)+r'/[^"\'\s<>,]+',h)
      if m:im=unescape(m[0])
    if im:
     rec={'url':im,'source':url+'?id='+str(v.get('id') or ''),'match':'FFO variant SKU/UPC','catalogTitle':p.get('title',''),'variantTitle':v.get('title','')}
     found[e['name']]=rec
   print('FFO_PAGE',i,len(candidates),p.get('title'),'matched total',len(found),flush=True)
  except Exception as ex:print('FFO_ERR',url,type(ex).__name__,str(ex)[:120],flush=True)
 # only emit validated photo URLs, not product data or stock.
 with cf.ThreadPoolExecutor(max_workers=4) as pool:
  checks=list(pool.map(lambda item:(item,verify(*item)),found.items()))
 for (n,im),ok in checks:
  if ok:print('PHOTO_RESULT '+json.dumps([n,im],ensure_ascii=False),flush=True)
 print('FFO_MATCHED',sum(ok for _,ok in checks),flush=True)
if __name__=='__main__':main()
