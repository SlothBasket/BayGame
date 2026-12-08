import urllib.request,re,time,json,html
from urllib.parse import urlsplit
urls=[
'https://www.flfishingoutfitters.com/sitemap.xml',
'https://www.flfishingoutfitters.com/search/?q=780980778471',
'https://www.flfishingoutfitters.com/ohero-trident-j-circle-wide-gap-hook.html',
'https://www.flfishingoutfitters.com/scott-fly-rods-wave.html',
'https://www.rapala.com/us_en/dt-dives-to-series?childSku=us-DT10HM',
]
for url in urls:
 try:
  req=urllib.request.Request(url,headers={'User-Agent':'FFO-Catalog-Matcher/1.0'})
  with urllib.request.urlopen(req,timeout=12) as r:s=r.read(4_000_000).decode('utf8','replace'); print('URL',url,r.status,r.url,len(s),flush=True)
  if 'sitemap' in url:
   print('SITEMAP',re.findall(r'<loc>(.*?)</loc>',s)[:20],flush=True)
  else:
   for pattern in [r'<meta[^>]*(?:og:image|og:title)[^>]*>',r'<script[^>]*type="application/ld\+json"[^>]*>[\s\S]*?</script>',r'.{0,120}(?:780980778471|HK-JK3273-1024BP|DT10HM|W 908/4|816428018264).{0,120}',r'.{0,80}(?:data-variant|variant[s]?\s*[:=]|product_variants|variantId).{0,180}',r'<form[^>]*action="[^"]*search[^"]*"[^>]*>']:
    matches=re.findall(pattern,s,re.I);print('PATTERN',pattern,'COUNT',len(matches),'EXAMPLE',str(matches[:4])[:3500],flush=True)
   print('LINKS',[x for x in re.findall(r'href="([^"]+\.html(?:\?[^"]*)?)"',s) if 'trident' in x.lower() or 'wave' in x.lower()][:15],flush=True)
 except Exception as e:print('ERROR',url,type(e).__name__,str(e),flush=True)
 time.sleep(2)
