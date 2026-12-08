"""Additional exact variant lookups and own FFO storefront inspection."""
from match_catalogs import *
from html import unescape
from html.parser import HTMLParser
class Meta(HTMLParser):
 def __init__(self,s):
  super().__init__();self.meta=[];self.feed(s)
 def handle_starttag(self,tag,attrs):
  if tag=='meta':self.meta.append(dict(attrs))
def rapala():
 domain='https://www.rapala.com';rp=urllib.robotparser.RobotFileParser();rp.parse(request(domain+'/robots.txt',200000).decode('utf8','replace').splitlines())
 paths={'DT':'dt-dives-to-series','FMAG':'floating-magnum','SSW':'saltwater-skitter-walk','SKV':'skitter-v'}
 result={}
 for e in entries:
  if not e['name'].startswith('Rapala'):continue
  part=e['sku'];path=next((v for k,v in paths.items() if part.startswith(k)),None)
  if not path:continue
  u=domain+'/us_en/'+path+'?childSku=us-'+urllib.parse.quote(part)
  if not rp.can_fetch(UA,u):continue
  time.sleep(max(2,rp.crawl_delay(UA) or rp.crawl_delay('*') or 2))
  try:
   s=request(u,7_000_000).decode('utf8','replace');m=Meta(s).meta
   values=[x.get('content') for x in m if x.get('itemprop')=='sku']
   images=[x.get('content') for x in m if x.get('property')=='og:image']
   print('RAPALA',part,values[:5],images[:1],flush=True)
   if 'us-'+part not in values or not images or not images[0].startswith('https://'):continue
   # Require a selected SKU-specific main image rather than parent product image.
   selected=[x.get('content') for x in m if x.get('itemprop')=='image']
   if not selected: print('NO_SELECTED_IMAGE',part,flush=True);continue
   image=selected[0]
   if not image or not image.startswith('https://'):continue
   req=urllib.request.Request(image,headers={'User-Agent':UA,'Range':'bytes=0-1023'})
   with urllib.request.urlopen(req,timeout=10) as im:
    if not im.headers.get_content_type().startswith('image/') or not im.read(128):continue
   result[e['name']]={'url':image,'source':u,'match':'manufacturer selected SKU','catalogTitle':e['name']}
  except Exception as ex:print('RAPALA_ERROR',part,type(ex).__name__,str(ex)[:150],flush=True)
 for n,im in result.items():print('PHOTO_RESULT '+json.dumps([n,im],ensure_ascii=False),flush=True)
def own_probe():
 u='https://www.flfishingoutfitters.com/ohero-trident-j-circle-wide-gap-hook.html'
 for url in [u+'?format=json',u]:
  try:
   time.sleep(2);s=request(url,4_000_000).decode('utf8','replace')
   print('FFO_PROBE',url,len(s),s[:400],flush=True)
   if s.lstrip().startswith('{'):
    j=json.loads(s);print('JSON_KEYS',list(j),flush=True)
    p=j.get('product',{});print('PRODUCT_KEYS',list(p) if isinstance(p,dict) else type(p),flush=True)
    if isinstance(p,dict):print('VARIANT_SAMPLE',json.dumps(p.get('variants',{}))[:3500],flush=True)
   else:
    i=s.find('let variants = (typeof data.product.variants');print('FFO_JS',s[max(0,i-1300):i+350],flush=True)
    print('FFO_ENDPOINTS',[x[:200] for x in re.findall(r'.{0,70}(?:format=json|format=|\.json|quickview|quick_view).{0,120}',s,re.I)][:12],flush=True)
  except Exception as ex:print('FFO_ERROR',str(ex)[:250],flush=True)
if __name__=='__main__':
 with cf.ThreadPoolExecutor(max_workers=3) as ex:
  fs=[ex.submit(rapala),ex.submit(own_probe),ex.submit(main)]
  for f in fs:f.result()
