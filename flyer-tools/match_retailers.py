"""One-time bounded manufacturer catalog scan. Strict variant identification; no credentials."""
import concurrent.futures as cf, hashlib, json, pathlib, re, time, urllib.request, urllib.parse, urllib.robotparser
ROOT=pathlib.Path(__file__).resolve().parent
data=json.loads((ROOT/'variant-identifiers.json').read_text())
entries=data['entries']
assert hashlib.sha256('\n'.join(e['name'] for e in entries).encode()).hexdigest()==data['nameHash'], 'Names do not align with source CSV'
sources=[
 ('https://b2b.leefisherintl.com', ('Ohero','Joy Fish','Bait Buster','Jack Cast','Lee Fisher')),
 ('https://www.leefisherfishing.com', ('Ohero','Joy Fish','Bait Buster','Jack Cast','Lee Fisher')),
 ('https://castnetshop.com',('Bait Buster','Jack Cast','Joy Fish')),
 ('https://thespeckledtroutoutfitters.com/collections/fly-reels',('Lamson','Nautilus','Tibor')),
 ('https://www.flyfishfood.com/collections/fly-reels',('Lamson','Nautilus','Tibor')),
 ('https://saltflypro.com/collections/fly-lines',('Cortland','Rio')),
 ('https://www.jbtackle.com',('Boone','Penn','Daiwa','Shimano')),
 ('https://fishermenssource.com/collections/gamakatsu',('Gamakatsu',)),
 ('https://chaosfishing.com/collections/danco',('Danco',)),
 ('https://onestopmarine.net',('Penn',)),
 ('https://fishandtackle.com/collections/daiwa',('Daiwa',)),
 ('https://www.bluewateroutriggers.com/collections/penn',('Penn',)),
 ('https://www.hammondsfishing.com/collections/shimano',('Shimano',)),
 ('https://www.tackledepot.ca/collections/daiwa',('Daiwa',)),
 ('https://reeldealbaitandtackle.com/collections/daiwa',('Daiwa',)),
 ('https://www.tridentflyfishing.com/collections/fly-lines',('Cortland','Rio')),
 ('https://www.tridentflyfishing.com/collections/fly-rods',('Scott','Temple Fork')),
 ('https://gamakatsu.de',('Gamakatsu',)),
 ('https://justforfishing.com/collections/ohero',('Ohero','Joy Fish','Lee Fisher')),
 ('https://www.jandh.com/collections/penn',('Penn',)),
]
existing=json.loads((ROOT.parent/'customer-flyer/images.js').read_text().split('window.FFO_IMAGES = ')[1].split(';\n')[0])
entries=[e for e in entries if e['name'] not in existing]

UA='FFO-Catalog-Matcher/1.0'
def request(url,limit=12_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'application/json, text/plain, */*'}),timeout=12) as r:
        return r.read(limit)
def barcode(x):
    s=str(x or '').strip()
    return s.lstrip('0') if re.fullmatch(r'\d{8,14}',s) else ''
def sku(x):return str(x or '').strip().casefold()
def match_variant(e,v):
    a,b=barcode(e['upc']),barcode(v.get('barcode'))
    if a and b:return a==b
    return bool(sku(e['sku']) and sku(e['sku'])==sku(v.get('sku')))
def find_image(p,v):
    imgs=p.get('images') or [];vid=v.get('id')
    exact=[im for im in imgs if im.get('id')==v.get('image_id') and v.get('image_id') or vid in (im.get('variant_ids') or [])]
    if not exact and v.get('sku'):
        part=re.escape(str(v['sku']).casefold())
        exact=[im for im in imgs if re.search(r'(?<![a-z0-9])'+part+r'(?![a-z0-9])',urllib.parse.unquote(urllib.parse.urlsplit(im.get('src') or '').path).casefold())]
    if not exact and len(p.get('variants') or [])==1:exact=imgs[:1]
    if not exact:return None
    im=exact[0];url=im.get('src') or ''
    if url.startswith('//'):url='https:'+url
    if not url.startswith('https://'):return None
    if (im.get('width') or 1000)<200 or (im.get('height') or 1000)<200:return None
    return url
def scan(source):
    catalog,prefixes=source; site=urllib.parse.urlsplit(catalog).scheme+'://'+urllib.parse.urlsplit(catalog).netloc; targets=[e for e in entries if e['name'].casefold().startswith(tuple(x.casefold() for x in prefixes)) and (e['upc'] or e['sku'])]
    found={};candidates={};pages=0;status='ok'
    try:
        rp=urllib.robotparser.RobotFileParser();rp.set_url(site+'/robots.txt')
        rp.parse(request(site+'/robots.txt',200000).decode('utf-8','replace').splitlines())
        delay=max(1,rp.crawl_delay(UA) or rp.crawl_delay('*') or 1)
        for page in range(1,9):
            url=catalog+'/products.json?limit=250&page='+str(page)
            if not rp.can_fetch(UA,url):status='catalog disallowed by robots';break
            time.sleep(delay)
            products=json.loads(request(url)).get('products',[]);pages+=1
            if not products:break
            for p in products:
                for v in p.get('variants') or []:
                    for e in targets:
                        if match_variant(e,v):
                            image=find_image(p,v)
                            if image:
                                candidates.setdefault(e['name'],[]).append({'url':image,'source':site+'/products/'+p['handle']+'?variant='+str(v['id']),'match':'barcode' if barcode(e['upc']) and barcode(e['upc'])==barcode(v.get('barcode')) else 'manufacturer SKU','catalogTitle':p.get('title',''),'variantTitle':v.get('title','')})
            if len(products)<250:break
    except Exception as e:status=type(e).__name__+': '+str(e)[:150]
    for name,vals in candidates.items():
        if len({x['url'] for x in vals})==1:found[name]=vals[0]
    return catalog, len(targets), pages, status, found
def main():
    results={}
    with cf.ThreadPoolExecutor(max_workers=5) as pool:
        for site,target,pages,status,found in pool.map(scan,sources):
            print('CATALOG',site,target,pages,status,len(found),flush=True)
            for name,im in found.items():results.setdefault(name,im)
    # Check that the linked photo responds as an image; don't download large files.
    def verify(item):
        name,im=item
        try:
            req=urllib.request.Request(im['url'],headers={'User-Agent':UA,'Range':'bytes=0-1023'})
            with urllib.request.urlopen(req,timeout=10) as r:
                if r.headers.get_content_type().startswith('image/') and r.read(128):return name,im
        except Exception:pass
        return name,None
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        verified={n:im for n,im in pool.map(verify,results.items()) if im}
    print('MATCHED',len(verified),flush=True)
    for name,im in verified.items():print('PHOTO_RESULT '+json.dumps([name,im],ensure_ascii=False),flush=True)
    (ROOT/'catalog-results.json').write_text(json.dumps(verified,indent=2,ensure_ascii=False))
if __name__=='__main__':main()
