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
const sharedClient="\nconst syncLabel=document.getElementById('syncstatus');\nlet syncMode='checking', revisions={}, pending=0, fetching=false, lastMessage='', localSnapshot=data.map(r=>({...r}));\nconst originalById=new Map(original.map(r=>[r.id,r]));\nconst keyFor=(id,f)=>id+'|'+f;\nconst editable=['ret','offer','status'];\nconst localChanged=localSnapshot.some(r=>editable.some(f=>r[f]!==originalById.get(r.id)[f]));\nfunction banner(msg){syncLabel.textContent=msg;}\nfunction applyManualRecord(x){\n if(x?.field==='manual'&&x.value?.deleted){data=data.filter(r=>r.id!==x.id);originalById.delete(x.id);revisions[keyFor(x.id,'manual')]=x.rev;return;}\n if(!x?.value?.row||x.field!=='manual')return;\n const r={...x.value.row},b=x.value.baseline;\n originalById.set(r.id,{...r,ret:b.ret,offer:b.offer,reference:b.ret==null?'Retail needed':'Manual entry'});\n setRetailReference(r);\n const i=data.findIndex(z=>z.id===r.id);if(i<0)data.push(r);else data[i]=r;\n revisions[keyFor(r.id,'manual')]=x.rev;\n}\nfunction applyState(rows){\n const next=original.map(r=>({...r}));const by=new Map(next.map(r=>[r.id,r]));const rev={};\n for(const k of [...originalById.keys()])if(k.startsWith('manual-'))originalById.delete(k);\n for(const x of rows){if(x.field==='manual')continue;const r=by.get(x.id);if(!r||!editable.includes(x.field))continue;r[x.field]=x.value;rev[keyFor(x.id,x.field)]=x.rev;if(x.field==='ret')setRetailReference(r);}\n const old=JSON.stringify(revisions);data=next;revisions=rev;for(const x of rows)if(x.field==='manual')applyManualRecord(x);\n return old!==JSON.stringify(revisions);\n}\nfunction setRetailReference(r){const b=originalById.get(r.id);r.reference=r.ret===b.ret?b.reference:r.ret?'Edited reference':'Retail needed';}\nfunction editing(){return document.activeElement?.matches('#body [data-field]')||$('manualDialog').open;}\nfunction setEnabled(){document.querySelectorAll('#body [data-field],#body [data-reset-field]').forEach(e=>{e.disabled=syncMode==='checking'||syncMode==='unavailable'||(e.hasAttribute('data-reset-field')&&pending>0)||(e.closest('tr')?.dataset.id.startsWith('manual-')&&syncMode!=='shared');});$('addManual').disabled=syncMode!=='shared'||pending>0;document.querySelectorAll('[data-edit-manual]').forEach(b=>b.disabled=syncMode!=='shared'||pending>0);}\nfunction drawResetButtons(tr,r){\n if(!tr||!r)return;\n for(const f of ['ret','offer']){\n  const el=tr.querySelector('input[data-field=\"'+f+'\"]');if(!el)continue;\n  let btn=el.parentElement.querySelector('button[data-reset-field=\"'+f+'\"]');\n  const baseline=originalById.get(r.id)[f];\n  if(r[f]===baseline){if(btn)btn.remove();continue;}\n  if(!btn){btn=document.createElement('button');btn.type='button';btn.className='price-reset';btn.dataset.resetField=f;btn.textContent='\u21ba';el.insertAdjacentElement('afterend',btn);}\n  btn.title='Restore original '+(f==='ret'?'regular':'sale')+' price: '+(baseline==null?'blank':dollars(baseline));btn.setAttribute('aria-label',btn.title);\n  btn.disabled=pending>0||!['shared','local'].includes(syncMode);\n }\n}\nconst oldRender=render;render=function(){oldRender();document.querySelectorAll('#body tr[data-id]').forEach(tr=>{const r=data.find(r=>r.id===tr.dataset.id);drawResetButtons(tr,r);if(r?.manual){const cell=tr.querySelector('.rank');cell.textContent='Manual';const b=document.createElement('button');b.type='button';b.className='manual-edit';b.dataset.editManual=r.id;b.textContent='Edit item';tr.querySelector('.product').appendChild(b);if(r.sku){const sku=document.createElement('span');sku.className='sub manual-sku';sku.textContent='SKU: '+r.sku;tr.querySelector('.product').appendChild(sku);}}});setEnabled();};\nfunction exportLocal(){const rows=localSnapshot.map(r=>[r.store,r.rank,r.name,r.ret,r.offer,r.status]);const csv=[['Store','Dusty rank','Product','Retail','Offer','Decision'],...rows].map(row=>row.map(v=>'\"'+String(v??'').replace(/\"/g,'\"\"')+'\"').join(',')).join('\\r\\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='FFO_Local_Draft.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}\ndocument.getElementById('localdraft').onclick=exportLocal;\nasync function refreshShared(initial=false){\n if(fetching||pending||(!initial&&(editing()||document.hidden)))return;\n fetching=true;\n try{\n  const res=await fetch('/api/edits',{cache:'no-store'});\n  if(res.status===401){syncMode='unavailable';banner('Session expired \u2014 reload and sign in again.');setEnabled();return;}\n  if(res.status===503){const j=await res.json();if(j.code==='unconfigured'&&syncMode!=='shared'){syncMode='local';banner('Local only \u2014 edits stay in this browser. Shared database not connected.');setEnabled();return;}syncMode='unavailable';banner('Shared saving unavailable \u2014 editing paused. Reconnecting\u2026');setEnabled();return;}\n  if(!res.ok)throw Error('Request failed');\n  const j=await res.json();\n  if(pending||editing())return;\n  const was=syncMode;syncMode='shared';const changed=applyState(j.rows);\n  if(initial||was!=='shared'||changed){categories();render();}\n  document.getElementById('localdraft').hidden=!localChanged;\n  if(!lastMessage)banner('Shared edits active \u00b7 Changes sync automatically \u00b7 Export a backup before Jan 2.');\n }catch(e){if(syncMode!=='local'){syncMode='unavailable';banner('Cannot reach shared storage \u2014 editing paused. Reconnecting\u2026');setEnabled();}}\n finally{fetching=false;}\n}\nfunction updatePreview(tr,r){if(!tr)return;let [s,m,p]=calcCell(r);tr.querySelector('.savecell').innerHTML=s;tr.querySelector('.margincell').innerHTML=m;tr.querySelector('.profitcell').innerHTML=p;const flag=tr.querySelector('.flag');if(flag){flag.title=r.reference;flag.textContent=r.reference==='Edited reference'?'Edited':r.reference==='Lightspeed regular price'?'Lightspeed':r.reference==='Retail needed'?'Price needed':r.reference==='Provisional reference'?'Provisional':'Prior ref.';}drawResetButtons(tr,r);summary(get());}\nfunction readValue(el){if(el.dataset.field==='status')return el.value;return el.value!==''&&Number.isFinite(Number(el.value))&&Number(el.value)>0?Math.round(Number(el.value)*100)/100:null;}\n$('body').addEventListener('focusin',e=>{if(!e.target.dataset.field)return;const id=e.target.closest('tr').dataset.id,f=e.target.dataset.field,r=data.find(r=>r.id===id);e.target.dataset.expected=String(revisions[keyFor(id,f)]||0);e.target.dataset.before=JSON.stringify(r[f]);});\n$('body').addEventListener('input',e=>{const f=e.target.dataset.field;if(!f||f==='status'||syncMode==='checking'||syncMode==='unavailable')return;const tr=e.target.closest('tr'),r=data.find(r=>r.id===tr.dataset.id);r[f]=readValue(e.target);if(f==='ret')setRetailReference(r);updatePreview(tr,r);});\nasync function persistField({r,f,v,before,expected,el,tr}){\n const id=r.id;\n if(r.manual){if(v===before)return;const next={...r,[f]:v};r[f]=before;if(f==='ret')setRetailReference(r);await submitManual(next,revisions[keyFor(id,'manual')]||0);return;}\n if(syncMode==='local'){r[f]=v;if(f==='ret')setRetailReference(r);save();render();return;}\n if(syncMode!=='shared'){r[f]=before;if(f==='ret')setRetailReference(r);render();return;}\n if(v===before)return;\n r[f]=v;if(f==='ret')setRetailReference(r);pending++;if(el)el.disabled=true;drawResetButtons(tr,r);banner('Saving change\u2026');\n try{\n  const res=await fetch('/api/edits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,field:f,value:v,expected})});\n  if(res.status===409){const j=await res.json();r[f]=j.current?j.current.value:originalById.get(id)[f];revisions[keyFor(id,f)]=j.current?.rev||0;lastMessage='Conflict: another user changed this field first. Their saved value is shown; re-enter your change if needed.';banner(lastMessage);}\n  else if(res.ok){const j=await res.json();r[f]=j.value;revisions[keyFor(id,f)]=j.rev;lastMessage='';banner('Saved to shared dashboard \u00b7 '+new Date().toLocaleTimeString());}\n  else throw Error('Save failed');\n }catch(err){r[f]=before;lastMessage='Change not saved \u2014 previous value restored. Check connection and try again.';banner(lastMessage);}\n finally{if(f==='ret')setRetailReference(r);pending--;if(el)el.disabled=false;render();}\n}\n$('body').addEventListener('change',async e=>{\n const el=e.target,f=el.dataset.field;if(!editable.includes(f))return;\n const tr=el.closest('tr'),r=data.find(r=>r.id===tr.dataset.id),id=r.id,v=readValue(el);\n const before=el.dataset.before!==undefined?JSON.parse(el.dataset.before):r[f];\n const expected=Number(el.dataset.expected||revisions[keyFor(id,f)]||0);\n await persistField({r,f,v,before,expected,el,tr});\n});\n$('body').addEventListener('click',async e=>{\n const btn=e.target.closest('button[data-reset-field]');if(!btn||pending||!['shared','local'].includes(syncMode))return;\n const tr=btn.closest('tr'),r=data.find(r=>r.id===tr.dataset.id),f=btn.dataset.resetField;\n if(!r||!['ret','offer'].includes(f))return;\n const before=r[f],v=originalById.get(r.id)[f],expected=revisions[keyFor(r.id,f)]||0;\n if(v===before)return;\n await persistField({r,f,v,before,expected,el:btn,tr});\n});\n\nconst categoryDays={\"Lee Fisher products\":0,\"Tackle storage\":0,\"Fly fishing\":0,\"Rods\":1,\"Terminal tackle\":1,\"Lures\":1,\"Combos\":2,\"Tools & accessories\":2,\"Respooling \u00b7 by the yard\":2,\"Packaged line & leaders\":2,\"Apparel\":3,\"Footwear\":3,\"Sunglasses\":3,\"Coolers\":3,\"Drinkware\":3};\nlet manualEditing=null,manualExpected=0,manualDraftId=null;\nconst manualFields=['name','sku','store','cat','qty','cost','ret','offer','sold','received','status'];\nconst manualEl=k=>$('manual_'+k);\nfunction fillOptions(el,values){el.replaceChildren(...values.map(v=>{const o=document.createElement('option');o.value=v;o.textContent=v;return o;}));}\nfillOptions(manualEl('store'),['Tampa','St. Pete','Lakeland','Tarpon']);\nfillOptions(manualEl('cat'),Object.keys(categoryDays));\nfillOptions(manualEl('status'),['Review','Approve','Hold','Exclude','Not in inventory','MAP Restricted']);\nfunction readManual(){\n const row={id:manualEditing||manualDraftId};\n for(const k of manualFields){const el=manualEl(k);row[k]=el.type==='number'?(el.value===''?null:el.valueAsNumber):el.value.trim();}\n row.day=categoryDays[row.cat];return row;\n}\nfunction manualPreview(){\n const r=readManual(),valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;\n $('manualWindow').textContent=dates[r.day]?.name||'Select category';\n $('manualSavings').textContent=valid(r.ret)&&r.ret>0&&valid(r.offer)&&r.offer>0?pct(1-r.offer/r.ret):'\u2014';\n $('manualMargin').textContent=valid(r.cost)&&valid(r.offer)&&r.offer>0?pct(1-r.cost/r.offer):'\u2014';\n $('manualProfit').textContent=valid(r.cost)&&valid(r.offer)&&r.offer>0?dollars(r.offer-r.cost):'\u2014';\n $('manualTotal').textContent=valid(r.cost)&&valid(r.qty)?dollars(r.cost*r.qty):'\u2014';\n}\nfunction suggestedDoorbuster(ret,cost,cat){\n if(!Number.isFinite(ret)||ret<=0||!Number.isFinite(cost)||cost<=0)return {price:null,reason:'Regular price and positive cost are needed.'};\n const max=Math.floor(ret*70+1e-8),floorMargin=cat==='Respooling \u00b7 by the yard'?25:15;\n const min=Math.ceil(cost*100/(1-floorMargin/100)-1e-8),preferred=Math.ceil(cost*100/.75-1e-8);\n if(max<min||max<1)return {price:null,reason:'No price meets 30% savings and '+floorMargin+'% minimum margin.'};\n // Prefer prices just below multiples of five dollars, within the allowed range.\n let candidates=[max];\n if(ret>=5&&cat!=='Respooling \u00b7 by the yard'){\n  const preferredEnding=Math.floor((max+1)/500)*500-1;\n  if(preferredEnding>=min)candidates=[preferredEnding];\n  else {const cents99=Math.floor((max+1)/100)*100-1;if(cents99>=min)candidates=[cents99];}\n }\n const p=(candidates.find(v=>v>=preferred)||candidates[0])/100;\n return {price:p,reason:1-cost/p>=.25-1e-9?'30%+ savings; 25%+ margin.':'30%+ savings; below preferred 25% margin. Review.'};\n}\n\nlet lookupEpoch=0, selectedStock=null;\nfunction fillStoreStock(){\n const store=manualEl('store').value,qty=selectedStock?.quantities?.[store];\n manualEl('qty').value=qty==null?'':Math.max(0,qty);\n $('catalogMessage').textContent=qty==null?'No quantity available for this store. Enter stock manually.':qty<0?'Lightspeed shows negative stock ('+qty+'). Quantity set to 0; confirm physical stock.':'Lightspeed stock for '+store+': '+qty+'. Confirm physical stock before approval.';\n manualPreview();\n}\nmanualEl('store').addEventListener('change',()=>{lookupEpoch++;$('catalogResults').replaceChildren();if(selectedStock)fillStoreStock();if($('catalogQuery').value.trim().length>=2)searchCatalog();});\nmanualEl('sku').addEventListener('input',()=>{selectedStock=null;});\nfunction clearLookup(){selectedStock=null;lookupEpoch++;$('catalogQuery').value='';$('catalogResults').replaceChildren();$('catalogMessage').textContent='';$('catalogSuggestion').textContent='';}\nfunction fillCatalogMatch(x){\n manualEl('name').value=x.name;\n manualEl('sku').value=x.system_id;\n if(x.saleCategory&&Object.hasOwn(categoryDays,x.saleCategory))manualEl('cat').value=x.saleCategory;\n manualEl('ret').value=x.ret==null?'':x.ret.toFixed(2);\n manualEl('cost').value=x.cost==null?'':x.cost.toFixed(2);\n selectedStock=x;fillStoreStock();\n manualEl('sold').value='';manualEl('received').value='';\n applySuggestion();\n\n $('catalogResults').replaceChildren();manualPreview();\n}\nfunction applySuggestion(){\n const r=readManual(),x=suggestedDoorbuster(r.ret,r.cost,r.cat);\n manualEl('offer').value=x.price==null?'':x.price.toFixed(2);\n $('catalogSuggestion').textContent=x.reason+' Check MAP before approval.';manualPreview();\n}\nasync function searchCatalog(){\n const q=$('catalogQuery').value.trim(),searchStore=manualEl('store').value,epoch=++lookupEpoch;\n $('catalogResults').replaceChildren();$('catalogMessage').textContent='';\n if(q.length<2){$('catalogMessage').textContent='Enter at least two characters.';return;}\n $('catalogSearch').disabled=true;$('catalogMessage').textContent='Searching\u2026';\n try{\n  const res=await fetch('/api/catalog/search?q='+encodeURIComponent(q)+'&store='+encodeURIComponent(searchStore),{cache:'no-store'}),j=await res.json();\n  if(epoch!==lookupEpoch)return;\n  if(!res.ok)throw Error(j.error||'Lookup failed');\n  $('catalogMessage').textContent=!j.loaded?'Catalog has not been imported yet. You can still enter an item manually.':!j.matches.length?'No in-stock matches for '+searchStore+'. Try the product name or another SKU.':j.more?'Showing first 20 results; refine search.':'In-stock matches for '+searchStore+'. Select the exact product.';\n  for(const x of j.matches){const b=document.createElement('button');b.type='button';b.className='catalog-match';const name=document.createElement('strong');name.textContent=x.name;const details=document.createElement('span');details.textContent=[x.system_id,x.msku||x.sku,x.brand,x.ret==null?'Price missing':dollars(x.ret),'Stock: '+x.quantities[searchStore]].filter(Boolean).join(' \u00b7 ');b.append(name,details);b.onclick=()=>fillCatalogMatch(x);$('catalogResults').append(b);}\n }catch(e){if(epoch===lookupEpoch)$('catalogMessage').textContent=e.message;}\n finally{$('catalogSearch').disabled=false;}\n}\n$('catalogSearch').onclick=searchCatalog;\n$('catalogQuery').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchCatalog();}});\n$('suggestPrice').onclick=applySuggestion;\n\nfunction openManual(r){\n if(syncMode!=='shared'||pending)return;\n manualEditing=r?.id||null;manualExpected=r?revisions[keyFor(r.id,'manual')]||0:0;\n manualDraftId=r?.id||'manual-'+crypto.randomUUID();\n const preferred=$('category').value;const cat=Object.hasOwn(categoryDays,preferred)?preferred:Object.keys(categoryDays).find(k=>categoryDays[k]===day)||'Rods';\n const defaults={store:store==='All stores'?'Tampa':store,cat,status:'Review'};\n for(const k of manualFields)manualEl(k).value=r?.[k]??defaults[k]??'';\n $('manualDelete').hidden=!r;$('manualDelete').disabled=false;\n $('manualTitle').textContent=r?'Edit manual item':'Add item';\n $('manualError').textContent='';clearLookup();manualPreview();$('manualDialog').showModal();\n}\nasync function submitManual(row,expected,fromForm=false){\n if(syncMode!=='shared'||pending){if(fromForm)$('manualError').textContent='Shared saving is not available. Please try again.';render();return false;}\n pending++;setEnabled();$('manualSubmit').disabled=true;banner('Saving manual item\u2026');\n try{\n  const res=await fetch('/api/edits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,field:'manual',value:{row},expected})});\n  const j=await res.json();\n  if(res.status===409){if(j.current)applyManualRecord(j.current);lastMessage='Another manager updated this item. Latest saved version shown. Reopen Edit item to try again.';banner(lastMessage);if(fromForm){$('manualDialog').close();}return false;}\n  if(!res.ok)throw Error(j.error||'Unable to save item');\n  applyManualRecord(j);lastMessage='';banner('Manual item saved to shared dashboard');\n  if(fromForm){store=j.value.row.store;day=j.value.row.day;$('search').value='';$('age').value='0';$('review').value='manual';$('stock').value='3';$('manualDialog').close();categories();$('category').value=j.value.row.cat;}\n  return true;\n }catch(e){lastMessage='Manual item not saved. '+e.message;banner(lastMessage);if(fromForm)$('manualError').textContent=lastMessage;return false;}\n finally{pending--;$('manualSubmit').disabled=false;categories();render();}\n}\n$('manualDelete').onclick=async()=>{\n if(!manualEditing||pending||syncMode!=='shared')return;\n if(!confirm('Delete this manually added item from the shared dashboard?'))return;\n pending++;$('manualDelete').disabled=true;$('manualSubmit').disabled=true;\n try{\n  const res=await fetch('/api/edits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:manualEditing,field:'manual',value:null,expected:manualExpected})});\n  const j=await res.json();\n  if(res.status===409){if(j.current)applyManualRecord(j.current);$('manualDialog').close();throw Error('This item changed. Reopen Edit item and try again.');}\n  if(!res.ok)throw Error(j.error||'Unable to delete item');\n  applyManualRecord(j);$('manualDialog').close();banner('Manual item deleted from shared dashboard');\n }catch(e){$('manualError').textContent=e.message;banner(e.message);}\n finally{pending--;$('manualDelete').disabled=false;$('manualSubmit').disabled=false;categories();render();}\n};\n$('addManual').onclick=()=>openManual(null);\n$('manualCancel').onclick=()=>{if(!pending)$('manualDialog').close();};\n$('manualDialog').addEventListener('cancel',e=>{if(pending)e.preventDefault();});\n$('manualForm').addEventListener('input',manualPreview);\n$('manualForm').addEventListener('change',manualPreview);\n$('manualForm').addEventListener('submit',async e=>{e.preventDefault();await submitManual(readManual(),manualExpected,true);});\n$('body').addEventListener('click',e=>{const b=e.target.closest('[data-edit-manual]');if(b)openManual(data.find(r=>r.id===b.dataset.editManual));});\n\n['category','stock','age','review'].forEach(k=>$(k).addEventListener('change',render));$('search').addEventListener('input',render);\nsetInterval(()=>refreshShared(),7000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshShared()});setTimeout(()=>refreshShared(true),0);\n";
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
function addManualControls(html){
 const pairs=[["<button class=\"action primary\" id=\"export\">Export view CSV</button>","<button class=\"action primary\" id=\"addManual\" type=\"button\" disabled>+ Add item</button><button class=\"action\" id=\"export\">Export view CSV</button>"],["<script>","<dialog id=\"manualDialog\" aria-labelledby=\"manualTitle\"><form id=\"manualForm\"><h2 id=\"manualTitle\">Add item</h2><p class=\"sub\">Enter what you know. Missing numbers can be filled in later.</p><div class=\"manual-grid\"><label class=\"wide\">Product name<input id=\"manual_name\" type=\"text\" required maxlength=\"300\" placeholder=\"Enter details\"></label><label class=\"wide\">SKU / System ID (optional)<input id=\"manual_sku\" type=\"text\" maxlength=\"100\" placeholder=\"Enter details\"></label><label class=\"\">Store<select id=\"manual_store\"></select></label><label class=\"\">Category<select id=\"manual_cat\"></select></label><label class=\"\">Quantity in stock<input id=\"manual_qty\" type=\"number\" min=\"0\" max=\"1000000\" step=\"1\" placeholder=\"Unknown\"></label><label class=\"\">Unit cost ($)<input id=\"manual_cost\" type=\"number\" min=\"0\" max=\"100000\" step=\".01\" placeholder=\"Unknown\"></label><label class=\"\">Regular price ($)<input id=\"manual_ret\" type=\"number\" min=\".01\" max=\"100000\" step=\".01\" placeholder=\"Unknown\"></label><label class=\"\">Proposed sale price ($)<input id=\"manual_offer\" type=\"number\" min=\".01\" max=\"100000\" step=\".01\" placeholder=\"Unknown\"></label><label class=\"\">Days since sold (optional)<input id=\"manual_sold\" type=\"number\" min=\"0\" max=\"50000\" step=\"1\" placeholder=\"Unknown\"></label><label class=\"\">Days since received (optional)<input id=\"manual_received\" type=\"number\" min=\"0\" max=\"50000\" step=\"1\" placeholder=\"Unknown\"></label><label class=\"wide\">Decision<select id=\"manual_status\"></select></label></div><div class=\"manual-stats\"><span>Sale window <strong id=\"manualWindow\">—</strong></span><span>Customer savings <strong id=\"manualSavings\">—</strong></span><span>Gross margin <strong id=\"manualMargin\">—</strong></span><span>Profit / unit <strong id=\"manualProfit\">—</strong></span><span>Inventory at cost <strong id=\"manualTotal\">—</strong></span></div><p id=\"manualError\" role=\"alert\"></p><div class=\"manual-actions\"><button type=\"button\" class=\"action\" id=\"manualDelete\" hidden style=\"color:#a82c31;margin-right:auto\">Delete item</button><button type=\"button\" class=\"action\" id=\"manualCancel\">Cancel</button><button type=\"submit\" class=\"action primary\" id=\"manualSubmit\">Save item</button></div></form></dialog><script>"],["</style>",".manual-edit{display:inline-block;font-size:11px;color:#087d86;border:1px solid #cbd9dc;border-radius:5px;background:white;padding:3px 7px;margin-top:5px}.manual-sku{display:inline-block;margin-left:6px}#manualDialog{border:1px solid #ccd9dd;border-radius:12px;padding:20px;width:min(600px,calc(100vw - 24px));max-height:90vh;overflow:auto;color:var(--ink)}#manualDialog::backdrop{background:#12333c80}#manualDialog h2{margin:0}.manual-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0}.manual-grid label{display:grid;gap:4px;font-size:12px;font-weight:650;min-width:0}.manual-grid .wide{grid-column:1/-1}.manual-grid input,.manual-grid select{width:100%;min-width:0;padding:9px;border:1px solid #ccd9dd;border-radius:6px;background:white;color:var(--ink)}.manual-stats{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;padding:12px;background:#edf5f4;border-radius:7px;font-size:12px}.manual-stats strong{display:block;font-size:16px;color:#075b57}.manual-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}#manualError{color:#a82c31;font-size:12px}.action:disabled{opacity:.5;cursor:not-allowed}</style>"],["<option value=\"price\">Missing price</option>","<option value=\"price\">Missing price</option><option value=\"manual\">Manually added items</option>"],["review==='catalog_difference'?","review==='manual'?r.manual===true:review==='catalog_difference'?"],["&&r.qty>=stock&&","&&(r.qty>=stock||(r.manual&&stock<=3))&&"],["${r.name} ${r.store} ${r.rank} #${r.rank}","${r.name} ${r.store} ${r.rank??''} ${r.sku??''} #${r.rank??''}"],["const margin=r=>r.offer>0?1-r.cost/r.offer:null;const profit=r=>r.offer>0?r.offer-r.cost:null;","const margin=r=>r.offer>0&&r.cost!=null?1-r.cost/r.offer:null;const profit=r=>r.offer>0&&r.cost!=null?r.offer-r.cost:null;"],["priced=rs.filter(r=>r.offer>0&&!['Exclude','Not in inventory','MAP Restricted'].includes(r.status))","priced=rs.filter(r=>r.offer>0&&r.qty!=null&&r.cost!=null&&!['Exclude','Not in inventory','MAP Restricted'].includes(r.status))"],["'All displayed inventory'","'Known quantities and costs'"],["priced units · sell-through scenario","priced units with known cost · sell-through scenario"],["r.cost.toFixed(2),r.ret","r.cost==null?'':r.cost.toFixed(2),r.ret"],["'Decision','Notes'","'Decision','Notes','Manual entry','SKU / System ID'"],["r.status,r.note])","r.status,r.note,r.manual?'Yes':'',r.sku??''])"],["r.reference==='Retail needed'?'Price needed':r.reference==='Edited reference'","r.reference==='Manual entry'?'Manual':r.reference==='Retail needed'?'Price needed':r.reference==='Edited reference'"]];
 for(const [a,b] of pairs)html=html.replace(a,()=>b);
 return html;
}
function addCatalogControls(html){return html.replace('<div class="manual-grid">',"<div class=\"catalog-box\"><label for=\"catalogQuery\">Find in Lightspeed catalog</label><div class=\"catalog-query\"><input id=\"catalogQuery\" type=\"search\" placeholder=\"SKU, UPC, System ID or product name\" maxlength=\"150\"><button type=\"button\" class=\"action\" id=\"catalogSearch\">Search</button></div><p id=\"catalogMessage\" role=\"status\"></p><div id=\"catalogResults\"></div></div><div class=\"manual-grid\">").replace('<div class="manual-stats">',"<div class=\"catalog-suggest\"><button class=\"action\" type=\"button\" id=\"suggestPrice\">Suggest sale price</button><span id=\"catalogSuggestion\" class=\"sub\"></span></div><div class=\"manual-stats\">").replace('</style>',".catalog-box{padding:10px;border:1px solid #bdd4d3;border-radius:7px;background:#f5faf9;margin:10px 0}.catalog-box label{font-size:12px;font-weight:700}.catalog-query{display:flex;gap:6px;margin:5px 0}.catalog-query input{flex:1;min-width:0;border:1px solid #ccd9dd;border-radius:6px;padding:8px;font:inherit}#catalogMessage{font-size:12px;margin:4px 0;color:var(--muted)}#catalogResults{max-height:180px;overflow:auto}.catalog-match{display:block;text-align:left;background:white;border:1px solid #d3e1e2;border-radius:5px;padding:7px;margin:4px 0;width:100%;color:var(--ink)}.catalog-match strong,.catalog-match span{display:block}.catalog-match span{font-size:11px;color:var(--muted)}.catalog-suggest{display:flex;gap:10px;align-items:center;margin:8px 0}.catalog-suggest .sub{margin:0}</style>");}
function addExportIDs(html){
 const replacements=[["$('export').onclick=()=>{","$('export').onclick=async()=>{const exportButton=$('export'), snapshot=get().map(r=>({...r})),exportStore=store;exportButton.disabled=true;const oldLabel=exportButton.textContent;exportButton.textContent='Matching System IDs…';let catalogMatches=[];try{const res=await fetch('/api/catalog/export-match',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:snapshot.map(r=>({name:r.name,sku:r.sku||''}))})});if(!res.ok)throw Error('Catalog lookup unavailable');const j=await res.json();if(!Array.isArray(j.matches)||j.matches.length!==snapshot.length)throw Error('Incomplete catalog lookup');catalogMatches=j.matches;}catch(e){alert('Catalog lookup unavailable. The CSV will still export, but System IDs will be blank and flagged for review.');}finally{exportButton.disabled=false;exportButton.textContent=oldLabel;}const matchAt=i=>catalogMatches[i]||{status:'Catalog unavailable'};"],["'Manual entry','SKU / System ID'","'Manual entry','SKU / System ID','System ID','Catalog match status','Catalog description','UPC','Custom SKU','Manufacturer SKU'"],["...get().map(r=>[","...snapshot.map((r,i)=>["],["r.status,r.note,r.manual?'Yes':'',r.sku??''])","r.status,r.note,r.manual?'Yes':'',r.sku??'',matchAt(i).system_id??'',matchAt(i).status,matchAt(i).name??'',matchAt(i).upc??'',matchAt(i).sku??'',matchAt(i).msku??''])"],["a.download='FFO_Doorbusters_'+store.replace","a.download='FFO_Doorbusters_'+exportStore.replace"]];
 for(const [a,b] of replacements){if(!html.includes(a))throw Error('Export patch anchor missing: '+a);html=html.replace(a,()=>b);}return html;
}
const renderedPage=addCatalogControls(addManualControls(addReviewControls(cleanProductCells(sourcePage))))
 .replace("['ret','Retail ref.']","['ret','Regular price']")
 .replace("['save','Customer saves']","['save','Savings / 20% comparison']")
 .replace("${pct(s)}</span>",()=>"${pct(s)}</span>${r.ret>0&&r.offer>0?`<div class=\"sub\">20% sale: ${dollars(r.ret*.8)}${r.unit==='yd'?'/yd':''}</div><div class=\"sub\">${r.offer<r.ret*.8?'Extra saving: '+dollars(r.ret*.8-r.offer):'Does not beat 20% sale'}${r.unit==='yd'&&r.offer<r.ret*.8?'/yd':''}</div>`:r.unit==='yd'&&r.offer>0?`<div class=\"sub\">Regular price needed</div><div class=\"sub\">30% savings target: ${dollars(Math.ceil(r.offer/.7*100-1e-9)/100)}/yd</div>`:''}")
 .replace("placeholder=\"—\" aria-label=\"Retail price","placeholder=\"Enter regular\" aria-label=\"Retail price")
 .replace('<button class="action" id="reset">Reset prices</button>','')
 .replace('<div class="scrollhint">','<div style="padding:0 18px 12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span id="syncstatus" role="status" style="font-weight:650;color:#0b737b">Checking shared storage…</span><button class="action" id="localdraft" hidden>Export previous local draft</button></div><div class="scrollhint">')
 .replace('Local edits are saved in this browser when supported; export CSV to preserve or share changes.','When shared storage is connected, individual price and decision changes are saved to the database. If local-only mode is shown, changes stay in this browser. Export CSV for backups. The free database expires January 2, 2027.')
 .replace(/\$\('body'\)\.addEventListener\('input',[\s\S]*?(?=\$\('export'\)\.onclick=)/,()=>sharedClient);
const exportPage=addExportIDs(renderedPage);
if(renderedPage.includes('id="reset"')||renderedPage.includes("Restore all original proposed")||!renderedPage.includes('id="syncstatus"')) throw new Error('Dashboard patch failed');

const manualCategories={"Lee Fisher products":0,"Tackle storage":0,"Fly fishing":0,"Rods":1,"Terminal tackle":1,"Lures":1,"Combos":2,"Tools & accessories":2,"Respooling · by the yard":2,"Packaged line & leaders":2,"Apparel":3,"Footwear":3,"Sunglasses":3,"Coolers":3,"Drinkware":3};
const manualStores=['Tampa','St. Pete','Lakeland','Tarpon'];
const manualStatuses=['Review','Approve','Hold','Exclude','Not in inventory','MAP Restricted'];
const manualId=id=>typeof id==='string'&&/^manual-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
function normalizeManual(id,input,previous){
 if(!manualId(id)||!input||typeof input!=='object'||!input.row||typeof input.row!=='object')throw Error('Invalid item');
 const x=input.row;
 const str=(v,max,required=false)=>{if(typeof v!=='string'||v.length>max||required&&!v.trim())throw Error('Invalid text');return v.trim();};
 const number=(v,max,integer=false,positive=false)=>{if(v==null)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max||integer&&!Number.isInteger(v)||positive&&v===0)throw Error('Invalid number');return integer?v:Math.round(v*100)/100;};
 if(!manualStores.includes(x.store)||!Object.hasOwn(manualCategories,x.cat)||!manualStatuses.includes(x.status))throw Error('Invalid store, category or decision');
 const qty=number(x.qty,1000000,true),cost=number(x.cost,100000),ret=number(x.ret,100000,false,true),offer=number(x.offer,100000,false,true);
 const row={id,manual:true,store:x.store,cat:x.cat,day:manualCategories[x.cat],name:str(x.name,300,true),sku:str(x.sku??'',100),qty,cost,ret,offer,total:qty==null||cost==null?null:Math.round(qty*cost*100)/100,sold:number(x.sold,50000,true),received:number(x.received,50000,true),status:x.status,reference:ret==null?'Retail needed':'Manual entry',rank:null,unit:x.cat==='Respooling · by the yard'?'yd':undefined};
 return {row,baseline:previous?.baseline??{ret,offer}};
}

async function seedStPeteDecember8(db){
 const raw=process.env.MANUAL_BATCH_20261208_STPETE;
 if(!raw)return;
 const batch=JSON.parse(raw);
 if(!Array.isArray(batch)||batch.length!==8||new Set(batch.map(x=>x[0])).size!==8)throw Error('Invalid St Pete import');
 const entries=batch.map(x=>{
  const [sku,name,cost,ret,sold,received]=x;
  if(!/^\d{12}$/.test(sku))throw Error('Invalid import System ID');
  const offer=suggestedDoorbuster(ret,cost,'Fly fishing').price;
  if(!(offer>cost&&offer<=ret*.7))throw Error('Unsafe proposed import price');
  const id='manual-20261208-0000-4000-8000-'+sku;
  return {id,value:normalizeManual(id,{row:{store:'St. Pete',cat:'Fly fishing',name,sku,qty:1,cost,ret,offer,sold,received,status:'Review'}})};
 });
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  await client.query('CREATE TABLE IF NOT EXISTS holiday_imports (id text PRIMARY KEY, imported_at timestamptz NOT NULL DEFAULT now())');
  const marker=await client.query("INSERT INTO holiday_imports(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id",['stpete-fly-20261208']);
  if(!marker.rowCount){await client.query('COMMIT');return;}
  const prior=await client.query("SELECT value FROM holiday_edits WHERE field='manual'");
  const existing=[...candidates,...prior.rows.map(x=>x.value?.row).filter(Boolean)];
  const norm=x=>String(x??'').trim().replace(/\s+/g,' ').toLowerCase();
  let inserted=0;
  for(const {id,value} of entries){
   const row=value.row;
   if(existing.some(x=>x.store===row.store&&(String(x.sku??'')===row.sku||norm(x.name)===norm(row.name))))continue;
   const result=await client.query("INSERT INTO holiday_edits(id,field,value,rev) VALUES($1,'manual',$2::jsonb,1) ON CONFLICT DO NOTHING",[id,JSON.stringify(value)]);
   inserted+=result.rowCount;
  }
  await client.query('COMMIT');
  console.log('St Pete Dec 8 import complete: '+inserted+' new rows, '+(entries.length-inserted)+' existing/skipped');
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}

let pool, setup;
async function database(){
 if(!process.env.DATABASE_URL)return null;
 if(!pool){const {Pool}=require('./.ffo-deps/node_modules/pg');pool=new Pool({connectionString:process.env.DATABASE_URL,max:3,connectionTimeoutMillis:5000});}
 if(!setup){setup=pool.query('CREATE TABLE IF NOT EXISTS holiday_edits (id text NOT NULL, field text NOT NULL, value jsonb, rev integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (id,field))').then(()=>seedStPeteDecember8(pool)).catch(e=>{setup=null;throw e;});}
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
 let {id,field,value,expected}=input||{};
 if(field==='manual'){
  if(!manualId(id)||!Number.isInteger(expected)||expected<0)return json(res,400,{error:'Invalid item or revision'});
  const prior=await db.query("SELECT id,field,value,rev FROM holiday_edits WHERE id=$1 AND field='manual'",[id]);
  const current=prior.rows[0]||null;
  if((current?.rev||0)!==expected)return json(res,409,{current});
  if(current?.value?.deleted)return json(res,409,{current});
  if(value===null){if(!current)return json(res,404,{error:'Item not found'});value={deleted:true};}
  else try{value=normalizeManual(id,value,current?.value);}catch(e){return json(res,400,{error:e.message});}
  const args=[id,'manual',JSON.stringify(value),expected];
  const result=expected===0?await db.query('INSERT INTO holiday_edits(id,field,value,rev) VALUES($1,$2,$3::jsonb,1) ON CONFLICT DO NOTHING RETURNING id,field,value,rev',args.slice(0,3)):await db.query('UPDATE holiday_edits SET value=$3::jsonb,rev=rev+1,updated_at=now() WHERE id=$1 AND field=$2 AND rev=$4 RETURNING id,field,value,rev',args);
  if(result.rowCount)return json(res,200,result.rows[0]);
  const latest=await db.query("SELECT id,field,value,rev FROM holiday_edits WHERE id=$1 AND field='manual'",[id]);return json(res,409,{current:latest.rows[0]||null});
 }
 if(!ids.has(id)||!['ret','offer','status'].includes(field)||!Number.isInteger(expected)||expected<0|| (field==='status'?!['Review','Approve','Hold','Exclude','Not in inventory','MAP Restricted'].includes(value):!(value===null||(typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=100000))))return json(res,400,{error:'Invalid field or value'});
 const args=[id,field,JSON.stringify(value),expected];
 const result=expected===0?await db.query('INSERT INTO holiday_edits(id,field,value,rev) VALUES($1,$2,$3::jsonb,1) ON CONFLICT DO NOTHING RETURNING id,field,value,rev',args.slice(0,3)):await db.query('UPDATE holiday_edits SET value=$3::jsonb,rev=rev+1,updated_at=now() WHERE id=$1 AND field=$2 AND rev=$4 RETURNING id,field,value,rev',args);
 if(result.rowCount)return json(res,200,result.rows[0]);
 const current=await db.query('SELECT id,field,value,rev FROM holiday_edits WHERE id=$1 AND field=$2',[id,field]);
 return json(res,409,{current:current.rows[0]||null});
 }catch(e){console.error('Shared storage error:',e.code||e.name);return json(res,503,{code:'unavailable'});}
}


function parseCSV(text,visit){
 text=text.replace(/^\uFEFF/,'');let row=[],field='',quoted=false,afterQuote=false;
 const finish=()=>{row.push(field);field='';afterQuote=false;if(row.some(v=>v!==''))visit(row);row=[];};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;afterQuote=true;}}else field+=ch;continue;}
  if(ch===',' ){row.push(field);field='';afterQuote=false;}
  else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;finish();}
  else if(ch==='"'&&field===''&&!afterQuote)quoted=true;
  else if(afterQuote){if(ch!==' '&&ch!=='\t')throw Error('Malformed quoted CSV field');}
  else field+=ch;
 }
 if(quoted)throw Error('Unclosed CSV quote');
 if(field||row.length||afterQuote)finish();
}
function moneyField(v,positive=false){
 const str=String(v??'').trim().replace(/[$,]/g,'');
 if(!/^-?\d+(?:\.\d+)?$/.test(str))return null;
 const n=Number(str);return Number.isFinite(n)&&n>=0&&n<=100000&&(!positive||n>0)?n:null;
}
function catalogCategory(x){
 const c=(x.category||'').toLowerCase().trim(),sub=(x.subcat||'').toLowerCase(),brand=(x.brand||'').toLowerCase(),name=(x.name||'').toLowerCase();
 const lee=/^(lee fisher(?: sports)?|ohero|joy fish|bait buster|humpback|trident)$/.test(brand);
 if(c==='fly fishing')return 'Fly fishing';
 if(c==='tackle storage')return 'Tackle storage';
 if(c==='cast net'||c==='nets'&&lee)return 'Lee Fisher products';
 if(c==='rods')return 'Rods';
 if(c==='lures')return 'Lures';
 if(c==='hooks'||c==='terminal tackle')return 'Terminal tackle';
 if(c==='combos - rod & reel')return 'Combos';
 if(c==='bulk line')return 'Respooling · by the yard';
 if(c==='line')return 'Packaged line & leaders';
 if(c==='apparel')return /boot|footwear|sandal|shoe/.test(sub)?'Footwear':'Apparel';
 if(c==='footwear')return 'Footwear';
 if(c==='sunglasses')return 'Sunglasses';
 if(c==='coolers & drinkware')return /drinkware|mug|tumbler|bottle|cup/.test(sub+' '+name)?'Drinkware':'Coolers';
 if(['tools','accessories','nets'].includes(c))return lee?'Lee Fisher products':'Tools & accessories';
 return null;
}
function suggestedDoorbuster(ret,cost,cat){
 if(!Number.isFinite(ret)||ret<=0||!Number.isFinite(cost)||cost<=0)return {price:null,reason:'Regular price and positive cost are needed.'};
 const max=Math.floor(ret*70+1e-8),floorMargin=cat==='Respooling · by the yard'?25:15;
 const min=Math.ceil(cost*100/(1-floorMargin/100)-1e-8),preferred=Math.ceil(cost*100/.75-1e-8);
 if(max<min||max<1)return {price:null,reason:'No price meets 30% savings and '+floorMargin+'% minimum margin.'};
 // Prefer prices just below multiples of five dollars, within the allowed range.
 let candidates=[max];
 if(ret>=5&&cat!=='Respooling · by the yard'){
  const preferredEnding=Math.floor((max+1)/500)*500-1;
  if(preferredEnding>=min)candidates=[preferredEnding];
  else {const cents99=Math.floor((max+1)/100)*100-1;if(cents99>=min)candidates=[cents99];}
 }
 const p=(candidates.find(v=>v>=preferred)||candidates[0])/100;
 return {price:p,reason:1-cost/p>=.25-1e-9?'30%+ savings; 25%+ margin.':'30%+ savings; below preferred 25% margin. Review.'};
}
function readCatalogCSV(raw){
 const rows=[],seen=new Set();let header=null,index,sourceRows=0;
 parseCSV(raw,fields=>{
  if(!header){header=fields.map(x=>x.trim());index=new Map(header.map((x,i)=>[x,i]));for(const k of ['System ID','Item','Price','Default Cost','Manufact. SKU','UPC','Category'])if(!index.has(k))throw Error('Not a Lightspeed item catalog: missing '+k);return;}
  sourceRows++;if(fields.length!==header.length)throw Error('Invalid column count at row '+(sourceRows+1));
  const get=k=>String(fields[index.get(k)]??'').trim(),system_id=get('System ID'),name=get('Item');
  if(!system_id||!name||system_id.length>100||name.length>300)throw Error('Invalid product at row '+(sourceRows+1));
  const x={system_id,name,upc:get('UPC'),ean:get('EAN'),sku:get('Custom SKU'),msku:get('Manufact. SKU'),vendorid:get('Vendor ID'),brand:get('Brand'),category:get('Category'),subcat:get('Subcategory 1'),ret:moneyField(get('Price'),true),cost:moneyField(get('Default Cost'),true)};
  if(Object.values(x).some(v=>typeof v==='string'&&v.length>300))throw Error('Unexpected long catalog value');
  const key=JSON.stringify(x);if(!seen.has(key)){seen.add(key);rows.push(x);}
  if(rows.length>300000)throw Error('Catalog exceeds import limit');
 });
 if(!header||!rows.length)throw Error('No catalog items found');
 return {rows,sourceRows};
}

function readStockCSV(raw){
 const stores={'Lakeland Fishing Outfitters':'Lakeland','St Pete Fishing Outfitters':'St. Pete','Tampa Fishing Outfitters':'Tampa','Tarpon Fishing Outfitters':'Tarpon'};
 let first=null,header=null;const rows=[],seen=new Set();
 parseCSV(raw,fields=>{
  if(!first){first=fields;return;}
  if(!header){header=fields;if(header[0]!=='Item System ID'||Object.keys(stores).some(k=>!first.includes(k)))throw Error('Expected pivoted four-store Items report');return;}
  if(fields.length!==header.length||!/^\d+$/.test(fields[0])||seen.has(fields[0]))throw Error('Invalid or duplicate stock row');
  const quantities={};
  for(const [name,store] of Object.entries(stores)){
   const raw=fields[first.indexOf(name)].trim().replace(/,/g,'');
   if(!/^-?\d+$/.test(raw)||Math.abs(Number(raw))>1000000)throw Error('Invalid stock quantity');
   quantities[store]=Number(raw);
  }
  seen.add(fields[0]);rows.push({system_id:fields[0],quantities});
 });
 if(!rows.length)throw Error('No stock rows');return rows;
}

let catalogSetup;
async function catalogDB(){
 const db=await database();if(!db)return null;
 if(!catalogSetup)catalogSetup=(async()=>{
  await db.query('CREATE TABLE IF NOT EXISTS holiday_catalog (system_id text NOT NULL,name text NOT NULL,upc text,ean text,sku text,msku text,vendorid text,brand text,category text,subcat text,ret double precision,cost double precision)');
  await db.query('CREATE INDEX IF NOT EXISTS holiday_catalog_system_idx ON holiday_catalog (system_id)');
  await db.query('CREATE INDEX IF NOT EXISTS holiday_catalog_sku_idx ON holiday_catalog (lower(sku))');
  await db.query('CREATE INDEX IF NOT EXISTS holiday_catalog_msku_idx ON holiday_catalog (lower(msku))');
  await db.query('CREATE INDEX IF NOT EXISTS holiday_catalog_upc_idx ON holiday_catalog (upc)');
  await db.query('CREATE TABLE IF NOT EXISTS holiday_stock (system_id text PRIMARY KEY, quantities jsonb NOT NULL)');
  await db.query('CREATE TABLE IF NOT EXISTS holiday_catalog_meta (id integer PRIMARY KEY,source_rows integer NOT NULL,loaded_rows integer NOT NULL,imported_at timestamptz NOT NULL DEFAULT now())');
 })().catch(e=>{catalogSetup=null;throw e;});
 await catalogSetup;return db;
}
function resolveExportMatch(rows, supplied){
 const key=String(supplied||'').trim().toLowerCase();
 const candidates=key?rows.filter(c=>[c.system_id,c.upc,c.ean,c.sku,c.msku,c.vendorid].some(v=>String(v||'').trim().toLowerCase()===key)):rows;
 const ids=new Set(candidates.map(c=>c.system_id));
 if(!ids.size)return {status:key?'Identifier/name mismatch or not found':'No exact description match'};
 if(ids.size!==1)return {status:'Ambiguous: '+ids.size+' System IDs'};
 const c=candidates[0];
 if(!/^\d+$/.test(String(c.system_id)))return {status:'Invalid System ID'};
 return {status:key?'Matched - identifier and description':'Matched - exact description',system_id:String(c.system_id),name:c.name,upc:c.upc,sku:c.sku,msku:c.msku};
}
async function catalogAPI(req,res,url){
 if(!valid(req))return json(res,401,{error:'Sign in again'});
 try{
  const db=await catalogDB();if(!db)return json(res,503,{error:'Shared database unavailable'});
  if(url.pathname==='/api/catalog/status'&&req.method==='GET'){
   const q=await db.query('SELECT source_rows,loaded_rows,imported_at FROM holiday_catalog_meta WHERE id=1');
   return json(res,200,{catalog:q.rows[0]||null});
  }
  if(url.pathname==='/api/catalog/export-match'&&req.method==='POST'){
   if(!String(req.headers['content-type']||'').startsWith('application/json'))return json(res,415,{error:'JSON required'});
   let body='';for await(const b of req){body+=b;if(body.length>1024*1024)return json(res,413,{error:'Export too large'});}
   let input;try{input=JSON.parse(body);}catch{return json(res,400,{error:'Invalid JSON'});}
   if(!Array.isArray(input?.items)||input.items.length>2000||input.items.some(x=>!x||typeof x.name!=='string'||x.name.length>300||typeof x.sku!=='string'||x.sku.length>100))return json(res,400,{error:'Invalid export rows'});
   const norm=v=>v.trim().replace(/\s+/g,' ').toLowerCase();
   const names=[...new Set(input.items.map(x=>norm(x.name)))];
   const q=await db.query("SELECT system_id,name,upc,ean,sku,msku,vendorid,lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')) AS normalized FROM holiday_catalog WHERE lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))=ANY($1::text[])",[names]);
   const byName=new Map();for(const c of q.rows){if(!byName.has(c.normalized))byName.set(c.normalized,[]);byName.get(c.normalized).push(c);}
   return json(res,200,{matches:input.items.map(x=>resolveExportMatch(byName.get(norm(x.name))||[],x.sku))});
  }
  if(url.pathname==='/api/catalog/search'&&req.method==='GET'){
   const q=String(url.searchParams.get('q')||'').trim().toLowerCase();
   if(q.length<2||q.length>150)return json(res,400,{error:'Enter at least two characters'});
   const store=String(url.searchParams.get('store')||'');
   if(!manualStores.includes(store))return json(res,400,{error:'Select a valid store'});
   const inStock='EXISTS (SELECT 1 FROM holiday_stock st WHERE st.system_id=holiday_catalog.system_id AND (st.quantities->>$2)::double precision>0)';
   const exact=await db.query('SELECT * FROM holiday_catalog WHERE '+inStock+' AND (system_id=$1 OR lower(upc)=$1 OR lower(ean)=$1 OR lower(sku)=$1 OR lower(msku)=$1 OR lower(vendorid)=$1) ORDER BY name,system_id LIMIT 21',[q,store]);
   let matches=exact.rows;
   if(!matches.length){const names=await db.query('SELECT * FROM holiday_catalog WHERE '+inStock+' AND position($1 in lower(name))>0 ORDER BY name,system_id LIMIT 21',[q,store]);matches=names.rows;}
   const stock=await db.query('SELECT system_id,quantities FROM holiday_stock WHERE system_id=ANY($1::text[])',[matches.map(x=>x.system_id)]);
   const byId=new Map(stock.rows.map(x=>[x.system_id,x.quantities]));
   matches=matches.map(x=>({...x,quantities:byId.get(x.system_id)||null}));
   const meta=await db.query('SELECT loaded_rows FROM holiday_catalog_meta WHERE id=1');
   return json(res,200,{loaded:!!meta.rows[0],more:matches.length>20,matches:matches.slice(0,20).map(x=>({...x,saleCategory:catalogCategory(x),suggestion:suggestedDoorbuster(x.ret,x.cost,catalogCategory(x))}))});
  }
  if(url.pathname==='/api/catalog/stock-import'&&req.method==='POST'){
   if(req.headers['x-catalog-confirm']!=='replace')return json(res,400,{error:'Confirm replacement'});
   const chunks=[];let bytes=0;
   for await(const b of req){bytes+=b.length;if(bytes>40*1024*1024)return json(res,413,{error:'CSV exceeds 40 MB'});chunks.push(b);}
   let rows;try{rows=readStockCSV(Buffer.concat(chunks).toString('utf8'));}catch(e){return json(res,400,{error:e.message});}
   const client=await db.connect();
   try{
    await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73120417)');
    await client.query('TRUNCATE holiday_stock');
    for(let i=0;i<rows.length;i+=1000)await client.query('INSERT INTO holiday_stock SELECT system_id,quantities FROM jsonb_to_recordset($1::jsonb) AS r(system_id text,quantities jsonb)',[JSON.stringify(rows.slice(i,i+1000))]);
    await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   return json(res,200,{loadedRows:rows.length});
  }
  if(url.pathname==='/api/catalog/import'&&req.method==='POST'){
   if(!String(req.headers['content-type']||'').startsWith('text/csv'))return json(res,415,{error:'CSV required'});
   if(req.headers['x-catalog-confirm']!=='replace')return json(res,400,{error:'Confirm catalog replacement'});
   const chunks=[];let bytes=0;
   for await(const b of req){bytes+=b.length;if(bytes>40*1024*1024)return json(res,413,{error:'CSV exceeds 40 MB'});chunks.push(b);}
   let data;try{data=readCatalogCSV(Buffer.concat(chunks).toString('utf8'));}catch(e){return json(res,400,{error:e.message});}
   const client=await db.connect();
   try{
    await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73120416)');
    await client.query('TRUNCATE holiday_catalog');
    for(let i=0;i<data.rows.length;i+=1000){
     await client.query('INSERT INTO holiday_catalog (system_id,name,upc,ean,sku,msku,vendorid,brand,category,subcat,ret,cost) SELECT system_id,name,upc,ean,sku,msku,vendorid,brand,category,subcat,ret,cost FROM jsonb_to_recordset($1::jsonb) AS r(system_id text,name text,upc text,ean text,sku text,msku text,vendorid text,brand text,category text,subcat text,ret double precision,cost double precision)',[JSON.stringify(data.rows.slice(i,i+1000))]);
    }
    await client.query('INSERT INTO holiday_catalog_meta(id,source_rows,loaded_rows,imported_at) VALUES(1,$1,$2,now()) ON CONFLICT(id) DO UPDATE SET source_rows=excluded.source_rows,loaded_rows=excluded.loaded_rows,imported_at=now()',[data.sourceRows,data.rows.length]);
    await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   return json(res,200,{sourceRows:data.sourceRows,loadedRows:data.rows.length});
  }
  return json(res,405,{error:'Method not allowed'});
 }catch(e){console.error('Catalog operation failed:',e.code||e.name);return json(res,503,{error:'Catalog operation failed; previous data is unchanged if import did not complete.'});}
}

const catalogAdmin="<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Catalog import</title><style>body{font:15px system-ui;background:#eef3f5;color:#17343d;margin:0;padding:24px}main{max-width:570px;margin:auto;background:white;border:1px solid #d4e0e2;border-radius:12px;padding:22px}button,input{font:inherit}button{background:#087d86;color:white;border:0;border-radius:6px;padding:10px 16px;cursor:pointer}button:disabled{opacity:.5}label{display:block;margin:15px 0}#out{white-space:pre-wrap}a{color:#087d86}</style></head><body><main><a href=\"/\">← Dashboard</a><h1>Lightspeed catalog import</h1><p>Upload the full Item Search CSV. This replaces only the lookup catalog, not sale candidates or saved manager decisions.</p><p id=\"state\">Checking catalog…</p><form id=\"upload\"><label><input id=\"file\" type=\"file\" accept=\".csv,text/csv\" required></label><label><input id=\"confirm\" type=\"checkbox\" required> Replace the lookup catalog with this file.</label><button id=\"submit\" type=\"submit\">Import catalog</button></form><p id=\"out\" role=\"status\"></p></main><script>const el=id=>document.getElementById(id);async function status(){try{const r=await fetch('/api/catalog/status');const j=await r.json();el('state').textContent=j.catalog?j.catalog.loaded_rows.toLocaleString()+' catalog matches ready ('+j.catalog.source_rows.toLocaleString()+' source rows). Imported '+new Date(j.catalog.imported_at).toLocaleString():j.error||'No catalog imported yet.';}catch{el('state').textContent='Cannot reach catalog.';}}status();el('upload').onsubmit=async e=>{e.preventDefault();const f=el('file').files[0];if(!f||!el('confirm').checked)return;el('submit').disabled=true;el('out').textContent='Uploading and importing…';try{const r=await fetch('/api/catalog/import',{method:'POST',headers:{'Content-Type':'text/csv','X-Catalog-Confirm':'replace'},body:f});const j=await r.json();if(!r.ok)throw Error(j.error||'Import failed');el('out').textContent='Imported '+j.sourceRows.toLocaleString()+' source rows; '+j.loadedRows.toLocaleString()+' distinct catalog records. Lookup is ready.';await status();}catch(e){el('out').textContent=e.message;}finally{el('submit').disabled=false;}};</script></body></html>";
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
  if(path.startsWith('/api/catalog/')){void catalogAPI(req,res,new URL(req.url,'http://localhost'));return;}
  if(path==='/catalog-admin'&&req.method==='GET'){if(!valid(req)){res.writeHead(303,{Location:'/'});res.end();return;}res.end(catalogAdmin);return;}
  if(path==='/api/edits'){void edits(req,res);return;}
  if(req.method==='GET' && path==='/'){
    res.end(valid(req)?exportPage:login());return;
  }
  res.statusCode=404;res.end('Not found');
}).listen(process.env.PORT||10000,'0.0.0.0');
