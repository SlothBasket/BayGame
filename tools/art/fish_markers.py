"""Small shared top-down vector markers; +X is the head, common nose/tail extent."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]/'godot/assets/fish'
ROOT.mkdir(parents=True,exist_ok=True)
PROFILES=[
 ('redfish',25,'#b88b58','#514c34','spot'),
 ('trout',20,'#c7cfaf','#4b6250','spots'),
 ('snook',21,'#d0d3ab','#54664b','line'),
 ('sheepshead',35,'#dadbd0','#636968','bars'),
 ('tarpon',22,'#e0e9df','#627d79','scales'),
 ('jack',30,'#d4d2a1','#4e6960','jack'),
 ('flounder',42,'#9b8c63','#5b563b','flat'),
 ('snapper',26,'#c6a490','#6a6952','snapper'),
 ('fry',12,'#d9e8db','#71978a','fry'),
 ('sardine',19,'#e2e9e3','#577f85','silver'),
 ('mojarra',31,'#d1d7c7','#737c68','mojarra'),
 ('pinfish',32,'#d9d1a1','#6d8062','pin'),
 ('shrimp',16,'#c8b69a','#8c7a65','shrimp'),
 ('crab',36,'#a9b3a1','#627b76','crab'),
 ('small_mullet',21,'#c2cbc2','#596d66','mullet'),
 ('large_mullet',21,'#c2cbc2','#596d66','mullet'),
 ('bull_shark',30,'#9ca9a6','#586865','shark'),
 ('blacktip_shark',24,'#b0bbb8','#536f6f','blacktip'),
 ('bonnethead',24,'#adb5a0','#5f7469','bonnet'),
 ('dolphin',28,'#bac4c5','#637983','dolphin'),
]
def generate(name,w,light,dark,pattern):
 parts=['<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">',f'<defs><linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{light}"/><stop offset=".48" stop-color="{dark}"/><stop offset="1" stop-color="{light}"/></linearGradient></defs>']
 def path(d,fill,stroke='#263c38',sw=1.5): parts.append(f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"/>')
 def circle(x,y,r,fill): parts.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>')
 def line(d,color,width=2): path(d,'none',color,width)
 if pattern=='crab':
  for side in [-1,1]:
   for x in [93,115,139,161]: line(f'M {x} {64+side*19} L {x-15} {64+side*43} L {x-34} {64+side*51}',dark,5)
   path(f'M 165 {64+side*17} L 204 {64+side*39} L 245 {64+side*26} L 221 {64+side*15} L 231 {64+side*29} L 202 {64+side*27} Z',light)
  path('M 54 64 Q 72 29 140 29 Q 199 35 204 64 Q 190 96 131 99 Q 69 96 54 64','url(#body)')
  circle(197,48,4,'#172b2b');circle(197,80,4,'#172b2b')
 elif pattern=='shrimp':
  path('M 7 44 L 47 56 Q 115 28 196 47 L 228 64 L 194 80 Q 99 90 45 70 L 7 87 L 24 65 Z','url(#body)')
  for x in [59,78,98,120,145]:
   line(f'M {x} 45 Q {x+12} 62 {x} 81',dark,2)
   line(f'M {x+22} 71 L {x+2} 96 L {x-17} 98',light,2)
  line('M 207 59 Q 244 24 254 36 M 208 69 Q 248 106 254 86',light,2)
  circle(211,55,3,'#20302d');circle(211,73,3,'#20302d')
 else:
  # Different tail and pectoral silhouettes are recognizable before markings resolve.
  fork=23 if pattern in ['jack','scales','silver','shark','blacktip'] else 14
  if pattern in ['flat','snapper','bonnet']: fork=5
  tail_width=w*(.45 if pattern=='flat' else .95)
  path(f'M 64 58 L 7 {64-tail_width} Q {7+fork} 64 7 {64+tail_width} L 64 70 Z',light)
  fin=54 if pattern in ['shark','blacktip','bonnet','dolphin'] else min(54,w+15)
  path(f'M 165 {64-w*.6} L 117 {64-fin} L 137 {64-w*.4} M 165 {64+w*.6} L 117 {64+fin} L 137 {64+w*.4}',dark)
  if pattern in ['shark','blacktip']: path('M 100 58 L 63 18 L 80 63 L 64 107 L 103 72',dark)
  if pattern=='bonnet':
   body=f'M 49 61 Q 95 {64-w} 192 48 L 218 34 Q 245 32 249 48 L 236 64 L 249 80 Q 245 96 218 94 L 192 80 Q 95 {64+w} 49 67 Z'
  elif pattern=='dolphin':
   body=f'M 49 61 Q 82 {64-w-8} 181 40 Q 218 42 224 56 L 249 59 L 249 69 L 224 72 Q 218 86 181 88 Q 82 {64+w+8} 49 67 Z'
  else: body=f'M 49 61 C 86 {64-w*.3} 92 {64-w} 158 {64-w} Q 215 {64-w} 249 64 Q 215 {64+w} 158 {64+w} C 92 {64+w} 86 {64+w*.3} 49 67 Z'
  path(body,'url(#body)')
  # A slim dorsal ridge and gill covers give depth without an expensive renderer.
  line(f'M 85 64 Q 130 60 183 64',light,2)
  line(f'M 207 {64-w*.64} Q 189 64 207 {64+w*.64}',dark,2)
  if pattern in ['bars','pin']:
   for x in [92,117,142,167,189]:
    h=w*(.55 if x<110 else .9);line(f'M {x} {64-h} L {x+5} {64+h}', '#343d3a' if pattern=='bars' else '#8a8d68',8 if pattern=='bars' else 3)
  if pattern in ['line','mullet','snapper','silver']:
   line('M 61 64 Q 132 61 226 64','#293e39' if pattern=='line' else light,4 if pattern=='line' else 2)
   if pattern=='mullet':
    for y in [55,73]: line(f'M 100 {y} L 190 {y}',light,1)
  if pattern in ['spots','flat']:
   for x,y in [(85,61),(110,54),(126,72),(148,49),(166,73),(181,52),(143,62),(197,67)]:
    circle(x,y,3 if pattern=='spots' else 5,dark)
    if pattern=='flat': circle(x-1,y-1,2,light)
  if pattern=='spot': circle(65,64,5,'#172c29')
  if pattern in ['pin','jack']: circle(185,64-w*.6,5,'#273f39')
  if pattern=='scales':
   for x in [96,118,140,162,184]: line(f'M {x} 53 Q {x+8} 64 {x} 75',light,1.5)
  if pattern=='blacktip': path('M 117 10 L 128 24 L 138 36 Z','#243e3c')
  circle(225,64-w*.32,3.5,'#ebdfb1');circle(226,64-w*.32,2,'#152723')
  if pattern=='flat': circle(220,64-w*.04,3,'#172b24')
  else: circle(225,64+w*.32,3.5,'#ebdfb1');circle(226,64+w*.32,2,'#152723')
 parts.append('</svg>')
 (ROOT/(name+'.svg')).write_text('\n'.join(parts),encoding='utf-8')
for profile in PROFILES: generate(*profile)
