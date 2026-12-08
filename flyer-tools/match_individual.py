import json,re,time,urllib.parse,urllib.request,urllib.robotparser,concurrent.futures as cf
from html.parser import HTMLParser
from match_catalogs import entries,match_variant,find_image,UA
from pathlib import Path
# Individual search result pages. Modes: exact product page, variant SKU, or explicitly matched product family.
targets=[
("Abu Garcia Veritas Toro", "https://www.locally.com/product/967515/abu-garcia-veritas-toro-casting-rod-h-86-extra-heavy-50-100lb-model-vtpcmu86-8","exact",""),
("Boone Insulated Cooler", "https://www.captharry.com/products/boone-x-large-insulated-monster-fish-bag","exact",""),
("Boone Just Rigs", "https://www.captharry.com/products/boone-just-rigs-bag-large","exact",""),
("Bubba Blade Carbide", "https://www.bubba.com/tools-gift-guide/replacement-carbide-cutters/1179967.html","exact","1179967"),
("Calcutta BS1ATORT", "https://fishermenssource.com/products/calcutta-backspray-polarized-sunglasses","variant",""),
("Daiwa Darkwater Saltwater Conventional","https://www.meltontackle.com/daiwa-darkwater-southeast-offshore-rod-drkw70b-sf-7-0.html","exact",""),
("Daiwa Darkwater Saltwater Conventional","https://bigdogtackle.com/products/daiwa-darkwater-conventional-rod","variant",""),
("Joy Fish Large Collapsible","https://www.leefishersports.com/products/joy-fish-large-telescoping-folding-landing-net-32x36","exact",""),
("Lee Fisher Sports Sea Slayer Hyper Tough Monofilament 20","https://www.leefishersports.com/products/copy-of-sea-slayer-hyper-tough-mono-premium-monofilament-fishing-line-3000-yards-package","variant","20 lb"),
("Lee Fisher Sports Sea Slayer Hyper Tough Monofilament 25","https://www.leefishersports.com/products/copy-of-sea-slayer-hyper-tough-mono-premium-monofilament-fishing-line-3000-yards-package","variant","25 lb"),
("Nomad Design Panderra","https://www.nomadtackle.com/products/panderra-multicolour-x8-braid-2000yds","variant","100lb"),
("Ohero Capt. Mel Signature","https://www.ohero.com/products/capt-mel-signature-rods-by-ohero","family",""),
("Penn Fierce III 4000","https://fishermenssource.com/products/penn-fierce-iii-spinning-fishing-reel-combo","variant",""),
("PowerPro Super Slick V2 50","https://www.meltontackle.com/powerpro-super-slick-8-v2-3000-yd-spool-50-lb-moss-green.html","exact",""),
("Rapala Skitter V 13 Ghost Clear","https://discounttackle.com/products/rapala-skitter-v-5-1-4-inch-topwater-walker","variant","Ghost Clear"),
("Rio Bonefish","https://wilkinsonflyfishing.com/products/rio-tropical-series-bonefish-fly-line","variant","WF9F"),
("Shimano Expride B","https://fishshop.shimano.com/products/expride-casting-b","variant",""),
("Shimano Expride B","https://www.sportsmans.com/fishing-gear-supplies/casting-rods/shimano-expride-b-casting-rod/p/1741185","exact",""),
("SpiderWire DURA Braid","https://www.spiderwire.com/products/durabraid-bulk-spool","variant",""),
("SpiderWire DURA Braid","https://bigdogtackle.com/products/spiderwire-dura-braid-3000yd-braid-line-spools","variant",""),
("Temple Fork Outfitters Mangrove","https://www.sportsmans.com/fishing-gear-supplies/fly-rods/temple-fork-outfitter-mangrove-coast-fly-fishing-rod/p/1733086","exact",""),
("Temple Fork Outfitters Mangrove","https://whitewateroutfitters.com/products/tfo-mangrove-coast-fly-rods","variant",""),
("Temple Fork outfitters 7 wt","https://riverbum.com/tfo-lk-legacy/","family",""),
("Tsunami Carbon Shield II","https://fishermenssource.com/products/tsunami-carbon-shield-ii-spinning-rods","family",""),
("Z-Man HerculeZ Sexy Mullet","https://www.sportsmans.com/fishing-gear-supplies/lures-bait/soft-baits/z-man-herculez-rigged-soft-swimbait/p/1719831","exact",""),
("Z-Man HerculeZ Sexy Mullet","https://discounttackle.com/products/z-man-herculez-top-hook-soft-swimbait","variant",""),
]
current=json.loads((Path(__file__).parent.parent/'customer-flyer/images.js').read_text().split('window.FFO_IMAGES = ')[1].split(';\n')[0])
class Meta(HTMLParser):
 def __init__(self):super().__init__();self.images=[]
 def handle_starttag(self,tag,attrs):
  d=dict(attrs)
  if tag=='meta' and d.get('property') in ['og:image','og:image:secure_url'] and d.get('content'):self.images.append(d['content'])
  if tag=='meta' and d.get('name')=='twitter:image' and d.get('content'):self.images.append(d['content'])
def req(u,limit=6000000):
 with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':UA,'Accept':'*/*'}),timeout=9) as r:return r.read(limit)
def check(u):
 try:
  with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0','Range':'bytes=0-1023'}),timeout=8) as r:
   return r.headers.get_content_type().startswith('image/') and bool(r.read(128))
 except Exception:return False
def run(t):
 prefix,url,mode,qual=t
 wanted=[e for e in entries if e['name'].startswith(prefix) and e['name'] not in current]
 if not wanted:return
 try:
  base=urllib.parse.urlsplit(url);host=base.scheme+'://'+base.netloc
  rp=urllib.robotparser.RobotFileParser();rp.parse(req(host+'/robots.txt',200000).decode('utf8','replace').splitlines())
  if not rp.can_fetch(UA,url):return
  result={}
  if '/products/' in url:
   js=url.split('?')[0]+'.json'
   try:
    time.sleep(max(1,rp.crawl_delay(UA) or rp.crawl_delay('*') or 1))
    if rp.can_fetch(UA,js):
     p=json.loads(req(js)).get('product',{})
     for e in wanted:
      for v in p.get('variants',[]):
       title=str(v.get('title','')).lower()
       if match_variant(e,v) or (qual and mode=='variant' and qual.replace(' ','').lower() in title.replace(' ','')):
        im=find_image(p,v)
        if im:result[e['name']]=im
     if mode=='exact' and len(wanted)==1 and not result and len(p.get('variants',[]))==1:
      im=find_image(p,p['variants'][0])
      if im:result[wanted[0]['name']]=im
   except Exception:pass
  if mode in ('exact','family') and len(result)<len(wanted):
   time.sleep(max(1,rp.crawl_delay(UA) or rp.crawl_delay('*') or 1))
   m=Meta();m.feed(req(url).decode('utf8','replace'))
   for im in m.images:
    if not im.startswith('https://'):im=urllib.parse.urljoin(url,im)
    if qual and qual not in im:continue
    if im.startswith('https://'):
     for e in wanted:result.setdefault(e['name'],im)
     break
  for name,im in result.items():
   if check(im):print('PHOTO_RESULT '+json.dumps([name,{'url':im,'source':url,'match':'individual product page '+mode}],ensure_ascii=False),flush=True)
  print('PAGE',prefix,mode,len(result),flush=True)
 except Exception as e:print('PAGE_ERROR',prefix,str(e)[:110],flush=True)
with cf.ThreadPoolExecutor(max_workers=6) as pool:list(pool.map(run,targets))
# Check existing mappings, including manually sourced images.
with cf.ThreadPoolExecutor(max_workers=10) as pool:
 for name,valid in zip(current,pool.map(check,[v['url'] for v in current.values()])):
  if not valid:print('UNREACHABLE '+json.dumps(name),flush=True)
