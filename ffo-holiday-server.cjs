const http = require('node:http');
const crypto = require('node:crypto');
const password = process.env.DASHBOARD_PASSWORD;
const chunks = Object.keys(process.env).filter(k => /^DASHBOARD_HTML_\d{2}$/.test(k)).sort();
const page = chunks.map(k => process.env[k]).join('');
if (!password || !page.startsWith('<!doctype html>') || !page.endsWith('</html>')) throw new Error('Dashboard configuration incomplete');
const key = crypto.randomBytes(32);
const digest = s => crypto.createHash('sha256').update(s).digest();
const sign = s => crypto.createHmac('sha256', key).update(s).digest('hex');
const equal = (a,b) => crypto.timingSafeEqual(digest(a),digest(b));
const valid = req => {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)ffo_session=([0-9a-f]+\.\d+\.[0-9a-f]+)/);
  if (!m) return false;
  const [id, expires, sig] = m[1].split('.');
  return Number(expires)>Date.now() && equal(sig,sign(id+'.'+expires));
};

const fs = require('node:fs');
function applyRespoolPricing(page){
 if(!process.env.RESPOOL_PRICING_V2)return page;
 const groups=JSON.parse(process.env.RESPOOL_PRICING_V2);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Cannot find inventory rows');
 const rows=JSON.parse(match[1]);const by=new Map(rows.map(r=>[r.id,r]));let patched=0,added=0;
 for(const [store,entries] of Object.entries(groups)){
  for(const [rank,ret,offer,reason,name,qty,total,sold,received] of entries){
   const id=store+'-'+rank;let row=by.get(id);
   if(!row){if(!name)throw Error('Missing existing respool row '+id);row={id,store,day:2,cat:'Respooling · by the yard',rank,name,qty,total,cost:total/qty,sold,received,unit:'yd',status:'Review'};rows.push(row);by.set(id,row);added++;}
   else if(row.unit!=='yd')throw Error('Respool row collision '+id);
   row.ret=ret;row.offer=offer;row.reference=ret?'Lightspeed regular price':'Retail needed';row.status=offer?'Review':'Hold';
   row.note=offer?'Lightspeed regular price matched by description; cost from store dusty inventory. Per yard; margin excludes labor, backing and waste.':!ret?'HOLD: No exact price match in $/yd export (often labeled $/Yard). Do not advertise.':reason==='Stock discrepancy'?'HOLD: Item listing quantity is nonpositive; reconcile physical stock before pricing.':'HOLD: At least 30% discount would leave less than 25% merchandise margin.';
   patched++;
  }
 }
 if(patched!==69||rows.length!==229)throw Error('Unexpected respool inventory counts '+patched+'/'+rows.length);
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(rows)+';\nconst dates=')
 .replace('Actual regular rates are missing, so savings populate only after entering them.','Regular prices are matched to the Lightspeed export. Unmatched, conflicting stock or low-margin entries are on hold; no proposed sale rate is shown. Saved manual edits take precedence.')
 .replace("r.reference==='Edited reference'?'Edited':'Prior ref.'","r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':'Prior ref.'");
}
function simplifyLineOffers(page) {
 if(!process.env.RESPOOL_SHORTLIST)return page;
 const chosen=JSON.parse(process.env.RESPOOL_SHORTLIST);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]);
 const keys=new Set(Object.entries(chosen).flatMap(([store,ranks])=>ranks.map(rank=>store+'-'+rank)));
 const selected=rows.filter(r=>keys.has(r.id));
 if(selected.length!==keys.size||selected.some(r=>r.unit!=='yd'||!(r.ret>0)||!(r.offer>0)||!(r.cost>0)||!(r.qty>0)||!Number.isFinite(r.sold)||!Number.isFinite(r.received)||1-r.offer/r.ret<.3-1e-9||1-r.cost/r.offer<.25-1e-9))throw Error('Shortlist validation failed');
 const kept=rows.filter(r=>r.unit==='yd'?keys.has(r.id):r.cat!=='Packaged line & leaders');
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(kept)+';\nconst dates=')
 .replace(/<div style="padding:8px 18px;font-size:13px"><strong>Respooling offers:<\/strong>.*?<\/div>/s,'<div style="padding:8px 18px;font-size:13px"><strong>Respooling offers:</strong> Five selected, fully priced variants per store for Dec 15–16. Other line and leaders remain in the regular category sale. Rates are per yard; margins exclude labor, backing and waste. Prior saved edits remain in effect.</div>')
 .replace('No bulk/per-yard line is included.','Only the selected, fully priced respooling variants are shown; other line and leaders remain in the category sale.')
 .replace('Selected per-yard respooling inventory is included for all three stores. No full-size bulk spools are offered; packaged line and leaders remain. Regular per-yard prices must be confirmed.','Only five selected respooling variants per store are shown; packaged line and other line remain in the category sale.');
}
function addFourthStore(page){
 if(!process.env.ADDITIONAL_STORE_ROWS)return page;
 const additions=JSON.parse(process.env.ADDITIONAL_STORE_ROWS);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]), ids=new Set(rows.map(r=>r.id));
 if(additions.some(r=>r.store!=='Tarpon'||ids.has(r.id)||!(r.ret>0&&r.offer>0&&r.qty>=3)))throw Error('Additional inventory validation failed');
 const next=rows.concat(additions);
 if(new Set(next.map(r=>r.id)).size!==next.length)throw Error('Duplicate inventory IDs');
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(next)+';\nconst dates=')
 .replace("['All stores','Tampa','St. Pete','Lakeland']","['All stores','Tampa','St. Pete','Lakeland','Tarpon']")
 .replace('Tampa / St. Pete / Lakeland','Tampa / St. Pete / Lakeland / Tarpon')
 .replace('December 2 Tampa, St. Pete and Lakeland dusty exports','December 2 Tampa, St. Pete and Lakeland dusty exports plus Tarpon uploaded December 3')
 .replace('for all three stores','for all four stores');
}
function addTarponSecondPass(page){
 if(!process.env.TARPON_SECOND_PASS)return page;
 const additions=JSON.parse(process.env.TARPON_SECOND_PASS);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]),ids=new Set(rows.map(r=>r.id));
 for(const r of additions){
  if(r.store!=='Tarpon'||ids.has(r.id)||!(r.ret>0&&r.offer>r.cost&&r.offer<r.ret*.8&&r.qty>=1)||r.qty<3&&r.cat!=='Fly fishing')throw Error('Second pass inventory validation failed');
  ids.add(r.id);rows.push(r);
 }
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(rows)+';\nconst dates=');
}
function expandExistingStores(page){
 if(!process.env.EXPANDED_STORE_ROWS)return page;
 const additions=JSON.parse(process.env.EXPANDED_STORE_ROWS);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]),ids=new Set(rows.map(r=>r.id));
 for(const r of additions){
  if(!['Tampa','St. Pete','Lakeland'].includes(r.store)||ids.has(r.id)||!['Fly fishing','Rods','Lures'].includes(r.cat)||!(r.ret>0&&r.offer>r.cost&&r.offer<r.ret*.8&&r.qty>=1)||r.qty<3&&r.cat!=='Fly fishing')throw Error('Expanded inventory validation failed');
  ids.add(r.id);rows.push(r);
 }
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(rows)+';\nconst dates=');
}
function addManagerAlternatives(page){
 if(!process.env.MANAGER_ALTERNATIVES)return page;
 const additions=JSON.parse(process.env.MANAGER_ALTERNATIVES);
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]),ids=new Set(rows.map(r=>r.id));
 for(const r of additions){
  if(!['Tampa','St. Pete','Lakeland','Tarpon'].includes(r.store)||r.unit==='yd'||r.cat==='Packaged line & leaders'||!(r.offer>r.cost&&r.qty>=1)||r.ret!=null&&r.offer>=r.ret*.8)throw Error('Manager option validation failed');
  if(ids.has(r.id))continue;
  ids.add(r.id);rows.push(r);
 }
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(rows)+';\nconst dates=')
 .replace('<option value="3">3+ in stock</option>','<option value="3">3+ in stock</option><option value="1">1+ in stock (limited options)</option>')
 .replace('<option value="price">Missing price</option>','<option value="price">Missing price</option><option value="alternatives">Additional manager options</option>')
 .replace("review==='price'?!(r.ret>0&&r.offer>0):r.status===review","review==='alternatives'?r.alternative===true:review==='price'?!(r.ret>0&&r.offer>0):r.status===review")
 .replace('<h2 id="title">Candidate inventory</h2>','<h2 id="title">Candidate inventory</h2><p style="font-size:12px">Choose which offers to approve; these are alternatives, not a commitment to run every deal. Filter decisions by Additional manager options to see the latest choices.</p>');
}
function reconcileCatalogPrices(page){
 if(!process.env.LIGHTSPEED_CATALOG_PRICES)return page;
 const groups=JSON.parse(process.env.LIGHTSPEED_CATALOG_PRICES);
 const prices=new Map(Object.entries(groups).flatMap(([store,a])=>a.map(([rank,price])=>[store+'-'+rank,price])));
 const match=page.match(/const original=(\[.*?\]);\nconst dates=/s);
 if(!match)throw Error('Inventory data not found');
 const rows=JSON.parse(match[1]);
 for(const r of rows){
  const v=prices.get(r.id);
  const conflict=['St. Pete-171','St. Pete-272'].includes(r.id);
  r.lightspeedRet=Number.isFinite(v)&&v>0?v:null;
  r.ret=r.lightspeedRet;
  r.reference=r.ret!=null?'Lightspeed regular price':'Retail needed';
  r.catalogNote=r.ret!=null?'Matched to Lightspeed catalog, Dec 3, 2026.':conflict?'Lightspeed has two records at $119.99 and $129.99; verify the exact SKU.':prices.has(r.id)?'Lightspeed lists $0.00; confirm usable regular price.':'No verified catalog price match.';
 }
 return page.replace(/const original=(\[.*?\]);\nconst dates=/s,()=> 'const original='+JSON.stringify(rows)+';\nconst dates=')
 .replace("r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':'Prior ref.'","r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':'Prior ref.'")
 .replace("${r.note?`<div class=\"sub\">${esc(r.note)}</div>`:''}","")

 .replace("r.reference==='Edited reference'?'Edited':'Prior ref.'","r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':'Prior ref.'")
 .replace("</span></td><td><input class=\"priceinput offer\"","</span>${r.lightspeedRet!=null?`<div class=\"sub\">Catalog: ${dollars(r.lightspeedRet)}${r.unit==='yd'?'/yd':''}${r.ret!==r.lightspeedRet?' · differs from saved value':''}</div>`:''}</td><td><input class=\"priceinput offer\"")
 .replace('<option value="alternatives">Additional manager options</option>','<option value="alternatives">Additional manager options</option><option value="needs_discount">Does not beat 20% / missing price</option><option value="catalog_difference">Saved price differs from Lightspeed</option>')
 .replace("review==='alternatives'?r.alternative===true:review==='price'?","review==='catalog_difference'?r.lightspeedRet!=null&&r.ret!==r.lightspeedRet:review==='needs_discount'?(!(r.ret>0&&r.offer>0)||r.offer>=r.ret*.8-1e-9):review==='alternatives'?r.alternative===true:review==='price'?")
 .replace('<div class="scrollhint">','<div style="padding:8px 18px;font-size:13px"><strong>Lightspeed catalog reconciliation:</strong> Dec 3 export replaces inferred regular prices. Saved manual retail/offer/decision edits remain authoritative. Compare catalog price separately; check deals that do not beat 20% before advertising. Price match is not confirmation of MAP or physical stock.</div><div class="scrollhint">');
}
const sourcePage=reconcileCatalogPrices(addManagerAlternatives(expandExistingStores(addTarponSecondPass(addFourthStore(simplifyLineOffers(applyRespoolPricing(page)))))));
const candidates=JSON.parse(sourcePage.match(/const original=(\[.*?\]);\nconst dates=/s)[1]);
const ids=new Set(candidates.map(r=>r.id));
const sharedClient="\nconst syncLabel=document.getElementById('syncstatus');\nlet syncMode='checking', revisions={}, pending=0, fetching=false, lastMessage='', localSnapshot=data.map(r=>({...r}));\nconst originalById=new Map(original.map(r=>[r.id,r]));\nconst keyFor=(id,f)=>id+'|'+f;\nconst editable=['ret','offer','status'];\nconst localChanged=localSnapshot.some(r=>editable.some(f=>r[f]!==originalById.get(r.id)[f]));\nfunction banner(msg){syncLabel.textContent=msg;}\nfunction applyState(rows){const next=original.map(r=>({...r}));const by=new Map(next.map(r=>[r.id,r]));const rev={};for(const x of rows){const r=by.get(x.id);if(!r||!editable.includes(x.field))continue;r[x.field]=x.value;rev[keyFor(x.id,x.field)]=x.rev;if(x.field==='ret')setRetailReference(r);}const changed=JSON.stringify(rev)!==JSON.stringify(revisions);data=next;revisions=rev;return changed;}\nfunction setRetailReference(r){const b=originalById.get(r.id);r.reference=r.ret===b.ret?b.reference:r.ret?'Edited reference':'Retail needed';}\nfunction editing(){return document.activeElement?.matches('#body [data-field]');}\nfunction setEnabled(){document.querySelectorAll('#body [data-field],#body [data-reset-field]').forEach(e=>{e.disabled=syncMode==='checking'||syncMode==='unavailable'||(e.hasAttribute('data-reset-field')&&pending>0);});}\nfunction drawResetButtons(tr,r){\n if(!tr||!r)return;\n for(const f of ['ret','offer']){\n  const el=tr.querySelector('input[data-field=\"'+f+'\"]');if(!el)continue;\n  let btn=el.parentElement.querySelector('button[data-reset-field=\"'+f+'\"]');\n  const baseline=originalById.get(r.id)[f];\n  if(r[f]===baseline){if(btn)btn.remove();continue;}\n  if(!btn){btn=document.createElement('button');btn.type='button';btn.className='price-reset';btn.dataset.resetField=f;btn.textContent='↺';el.insertAdjacentElement('afterend',btn);}\n  btn.title='Restore original '+(f==='ret'?'regular':'sale')+' price: '+(baseline==null?'blank':dollars(baseline));btn.setAttribute('aria-label',btn.title);\n  btn.disabled=pending>0||!['shared','local'].includes(syncMode);\n }\n}\nconst oldRender=render;render=function(){oldRender();document.querySelectorAll('#body tr[data-id]').forEach(tr=>drawResetButtons(tr,data.find(r=>r.id===tr.dataset.id)));setEnabled();};\nfunction exportLocal(){const rows=localSnapshot.map(r=>[r.store,r.rank,r.name,r.ret,r.offer,r.status]);const csv=[['Store','Dusty rank','Product','Retail','Offer','Decision'],...rows].map(row=>row.map(v=>'\"'+String(v??'').replace(/\"/g,'\"\"')+'\"').join(',')).join('\\r\\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='FFO_Local_Draft.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}\ndocument.getElementById('localdraft').onclick=exportLocal;\nasync function refreshShared(initial=false){\n if(fetching||pending||(!initial&&(editing()||document.hidden)))return;\n fetching=true;\n try{\n  const res=await fetch('/api/edits',{cache:'no-store'});\n  if(res.status===401){syncMode='unavailable';banner('Session expired — reload and sign in again.');setEnabled();return;}\n  if(res.status===503){const j=await res.json();if(j.code==='unconfigured'&&syncMode!=='shared'){syncMode='local';banner('Local only — edits stay in this browser. Shared database not connected.');setEnabled();return;}syncMode='unavailable';banner('Shared saving unavailable — editing paused. Reconnecting…');setEnabled();return;}\n  if(!res.ok)throw Error('Request failed');\n  const j=await res.json();\n  if(pending||editing())return;\n  const was=syncMode;syncMode='shared';const changed=applyState(j.rows);\n  if(initial||was!=='shared'||changed)render();\n  document.getElementById('localdraft').hidden=!localChanged;\n  if(!lastMessage)banner('Shared edits active · Changes sync automatically · Export a backup before Jan 2.');\n }catch(e){if(syncMode!=='local'){syncMode='unavailable';banner('Cannot reach shared storage — editing paused. Reconnecting…');setEnabled();}}\n finally{fetching=false;}\n}\nfunction updatePreview(tr,r){if(!tr)return;let [s,m,p]=calcCell(r);tr.querySelector('.savecell').innerHTML=s;tr.querySelector('.margincell').innerHTML=m;tr.querySelector('.profitcell').innerHTML=p;const flag=tr.querySelector('.flag');if(flag){flag.title=r.reference;flag.textContent=r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':r.reference==='Retail needed'?'Price needed':r.reference==='Provisional reference'?'Provisional':'Prior ref.';}drawResetButtons(tr,r);summary(get());}\nfunction readValue(el){if(el.dataset.field==='status')return el.value;return el.value!==''&&Number.isFinite(Number(el.value))&&Number(el.value)>0?Math.round(Number(el.value)*100)/100:null;}\n$('body').addEventListener('focusin',e=>{if(!e.target.dataset.field)return;const id=e.target.closest('tr').dataset.id,f=e.target.dataset.field,r=data.find(r=>r.id===id);e.target.dataset.expected=String(revisions[keyFor(id,f)]||0);e.target.dataset.before=JSON.stringify(r[f]);});\n$('body').addEventListener('input',e=>{const f=e.target.dataset.field;if(!f||f==='status'||syncMode==='checking'||syncMode==='unavailable')return;const tr=e.target.closest('tr'),r=data.find(r=>r.id===tr.dataset.id);r[f]=readValue(e.target);if(f==='ret')setRetailReference(r);updatePreview(tr,r);});\nasync function persistField({r,f,v,before,expected,el,tr}){\n const id=r.id;\n if(syncMode==='local'){r[f]=v;if(f==='ret')setRetailReference(r);save();render();return;}\n if(syncMode!=='shared'){r[f]=before;if(f==='ret')setRetailReference(r);render();return;}\n if(v===before)return;\n r[f]=v;if(f==='ret')setRetailReference(r);pending++;if(el)el.disabled=true;drawResetButtons(tr,r);banner('Saving change…');\n try{\n  const res=await fetch('/api/edits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,field:f,value:v,expected})});\n  if(res.status===409){const j=await res.json();r[f]=j.current?j.current.value:originalById.get(id)[f];revisions[keyFor(id,f)]=j.current?.rev||0;lastMessage='Conflict: another user changed this field first. Their saved value is shown; re-enter your change if needed.';banner(lastMessage);}\n  else if(res.ok){const j=await res.json();r[f]=j.value;revisions[keyFor(id,f)]=j.rev;lastMessage='';banner('Saved to shared dashboard · '+new Date().toLocaleTimeString());}\n  else throw Error('Save failed');\n }catch(err){r[f]=before;lastMessage='Change not saved — previous value restored. Check connection and try again.';banner(lastMessage);}\n finally{if(f==='ret')setRetailReference(r);pending--;if(el)el.disabled=false;render();}\n}\n$('body').addEventListener('change',async e=>{\n const el=e.target,f=el.dataset.field;if(!editable.includes(f))return;\n const tr=el.closest('tr'),r=data.find(r=>r.id===tr.dataset.id),id=r.id,v=readValue(el);\n const before=el.dataset.before!==undefined?JSON.parse(el.dataset.before):r[f];\n const expected=Number(el.dataset.expected||revisions[keyFor(id,f)]||0);\n await persistField({r,f,v,before,expected,el,tr});\n});\n$('body').addEventListener('click',async e=>{\n const btn=e.target.closest('button[data-reset-field]');if(!btn||pending||!['shared','local'].includes(syncMode))return;\n const tr=btn.closest('tr'),r=data.find(r=>r.id===tr.dataset.id),f=btn.dataset.resetField;\n if(!r||!['ret','offer'].includes(f))return;\n const before=r[f],v=originalById.get(r.id)[f],expected=revisions[keyFor(r.id,f)]||0;\n if(v===before)return;\n await persistField({r,f,v,before,expected,el:btn,tr});\n});\n['category','stock','age','review'].forEach(k=>$(k).addEventListener('change',render));$('search').addEventListener('input',render);\nsetInterval(()=>refreshShared(),7000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshShared()});setTimeout(()=>refreshShared(true),0);\n";
function cleanProductCells(html){
 const pattern=/<td class="product"><strong>\$\{esc\(r\.name\)\}<\/strong>[\s\S]*?<\/td>/g;
 const clean="<td class=\"product\"><strong>${esc(r.name)}</strong><div class=\"sub\">${esc(r.store)} · ${esc(r.cat)}</div></td>";
 const matches=html.match(pattern)||[];
 if(matches.length!==1)throw Error('Unexpected product cell template count: '+matches.length);
 return html.replace(pattern,()=>clean);
}
function addReviewControls(html){
 return html
 .replace("['Review','Approve','Hold','Exclude']","['Review','Approve','Hold','Exclude','Not in inventory','MAP Restricted']")
 .replace('<option value="Exclude">Excluded</option>','<option value="Exclude">Excluded</option><option value="Not in inventory">Not in inventory</option><option value="MAP Restricted">MAP Restricted</option>')
 .replace("r.offer>0&&r.status!=='Exclude'","r.offer>0&&!['Exclude','Not in inventory','MAP Restricted'].includes(r.status)")
 .replace('</style>','.price-reset{display:inline-flex;align-items:center;justify-content:center;width:24px;height:27px;margin-left:4px;vertical-align:middle;border:1px solid #a8c4c6;border-radius:5px;background:#f1f7f7;color:#087d86;font-size:17px;line-height:1;padding:0}.price-reset:hover{background:#dbeeed}.price-reset:disabled{opacity:.45;cursor:not-allowed}.status{width:145px}</style>');
}
const renderedPage=addReviewControls(cleanProductCells(sourcePage))
 .replace("['ret','Retail ref.']","['ret','Regular price']")
 .replace("['save','Customer saves']","['save','Savings / 20% comparison']")
 .replace("${pct(s)}</span>",()=>"${pct(s)}</span>${r.ret>0&&r.offer>0?`<div class=\"sub\">20% sale: ${dollars(r.ret*.8)}${r.unit==='yd'?'/yd':''}</div><div class=\"sub\">${r.offer<r.ret*.8?'Extra saving: '+dollars(r.ret*.8-r.offer):'Does not beat 20% sale'}${r.unit==='yd'&&r.offer<r.ret*.8?'/yd':''}</div>`:r.unit==='yd'&&r.offer>0?`<div class=\"sub\">Regular price needed</div><div class=\"sub\">30% savings target: ${dollars(Math.ceil(r.offer/.7*100-1e-9)/100)}/yd</div>`:''}")
 .replace("placeholder=\"—\" aria-label=\"Retail price","placeholder=\"Enter regular\" aria-label=\"Retail price")
 .replace('<button class="action" id="reset">Reset prices</button>','')
 .replace('<div class="scrollhint">','<div style="padding:0 18px 12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span id="syncstatus" role="status" style="font-weight:650;color:#0b737b">Checking shared storage…</span><button class="action" id="localdraft" hidden>Export previous local draft</button></div><div class="scrollhint">')
 .replace('Local edits are saved in this browser when supported; export CSV to preserve or share changes.','When shared storage is connected, individual price and decision changes are saved to the database. If local-only mode is shown, changes stay in this browser. Export CSV for backups. The free database expires January 2, 2027.')
 .replace(/\$\('body'\)\.addEventListener\('input',[\s\S]*?(?=\$\('export'\)\.onclick=)/,()=>sharedClient);
if(renderedPage.includes('id="reset"')||renderedPage.includes("Restore all original proposed")||!renderedPage.includes('id="syncstatus"')) throw new Error('Dashboard patch failed');
let pool, setup;
async function database(){
 if(!process.env.DATABASE_URL)return null;
 if(!pool){const {Pool}=require('./.ffo-deps/node_modules/pg');pool=new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000});}
 if(!setup){setup=pool.query('CREATE TABLE IF NOT EXISTS holiday_edits (id text NOT NULL, field text NOT NULL, value jsonb, rev integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (id,field))').catch(e=>{setup=null;throw e;});}
 await setup;return pool;
}
function json(res,status,data){res.setHeader('Content-Type','application/json; charset=utf-8');res.statusCode=status;res.end(JSON.stringify(data));}
async function edits(req,res){
 if(!valid(req))return json(res,401,{error:'Sign in again'});
 try{
 const db=await database();if(!db)return json(res,503,{code:'unconfigured'});
 if(req.method==='GET'){const q=await db.query('SELECT id,field,value,rev FROM holiday_edits ORDER BY id,field');return json(res,200,{rows:q.rows});}
 if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
 if(!String(req.headers['content-type']||'').startsWith('application/json'))return json(res,415,{error:'JSON required'});
 let body='';for await(const b of req){body+=b;if(body.length>4096)return json(res,413,{error:'Too large'});}
 let input;try{input=JSON.parse(body)}catch{return json(res,400,{error:'Invalid JSON'});}
 const {id,field,value,expected}=input||{};
 if(!ids.has(id)||!['ret','offer','status'].includes(field)||!Number.isInteger(expected)||expected<0|| (field==='status'?!['Review','Approve','Hold','Exclude','Not in inventory','MAP Restricted'].includes(value):!(value===null||(typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=100000))))return json(res,400,{error:'Invalid field or value'});
 const args=[id,field,JSON.stringify(value),expected];
 const result=expected===0?await db.query('INSERT INTO holiday_edits(id,field,value,rev) VALUES($1,$2,$3::jsonb,1) ON CONFLICT DO NOTHING RETURNING id,field,value,rev',args.slice(0,3)):await db.query('UPDATE holiday_edits SET value=$3::jsonb,rev=rev+1,updated_at=now() WHERE id=$1 AND field=$2 AND rev=$4 RETURNING id,field,value,rev',args);
 if(result.rowCount)return json(res,200,result.rows[0]);
 const current=await db.query('SELECT id,field,value,rev FROM holiday_edits WHERE id=$1 AND field=$2',[id,field]);
 return json(res,409,{current:current.rows[0]||null});
 }catch(e){console.error('Shared storage error:',e.code||e.name);return json(res,503,{code:'unavailable'});}
}

let failures = [];
let attempts = new Map();
function login(message='') { return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>FFO | Internal sale planner</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef3f5;color:#172b36;font:16px system-ui;padding:20px}main{background:white;padding:32px;max-width:420px;width:100%;border:1px solid #d5e0e5;border-radius:14px}h1{font-size:25px;margin:10px 0}small{color:#087d86;font-weight:700;letter-spacing:1px}p{color:#536671}input,button{width:100%;padding:13px;font:inherit;border-radius:7px;margin-top:8px}input{border:1px solid #aabcc4}button{border:0;background:#087d86;color:white;font-weight:700;cursor:pointer}.error{color:#a22}</style></head><body><main><small>FLORIDA FISHING OUTFITTERS</small><h1>Pre-holiday sale planner</h1><p>Internal access only. Enter the shared password.</p><form method="post" action="/login"><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Open dashboard</button></form><p class="error">'+message+'</p></main></body></html>'; }
http.createServer((req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  const path = new URL(req.url,'http://localhost').pathname;
  if(path==='/healthz'){res.end('ok');return;}
  if(path==='/robots.txt'){res.setHeader('Content-Type','text/plain');res.end('User-agent: *\nDisallow: /');return;}
  if(req.method==='POST' && path==='/login'){
    const now=Date.now(), cutoff=now-600000;
    failures=failures.filter(t=>t>cutoff);
    for(const [k,v] of attempts) if(v.last<cutoff) attempts.delete(k);
    const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',').pop().trim();
    const record=attempts.get(ip)||{n:0,last:now};
    if(failures.length>=25||record.n>=5){res.statusCode=429;res.end(login('Too many attempts. Try again in 10 minutes.'));return;}
    let body='';
    req.on('data',b=>{body+=b; if(body.length>4096) req.destroy();});
    req.on('end',()=>{
      const pw=new URLSearchParams(body).get('password')||'';
      if(!equal(pw,password)){
        failures.push(Date.now());attempts.set(ip,{n:record.n+1,last:Date.now()});
        res.statusCode=401;res.end(login('Incorrect password.'));return;
      }
      attempts.delete(ip);
      const token=crypto.randomBytes(24).toString('hex')+'.'+(Date.now()+43200000);
      res.setHeader('Set-Cookie','ffo_session='+token+'.'+sign(token)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200');
      res.writeHead(303,{Location:'/'});res.end();
    });return;
  }
  if(path==='/api/edits'){void edits(req,res);return;}
  if(req.method==='GET' && path==='/'){
    res.end(valid(req)?renderedPage:login());return;
  }
  res.statusCode=404;res.end('Not found');
}).listen(process.env.PORT||10000,'0.0.0.0');