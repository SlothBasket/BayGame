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
  if(req.method==='GET' && path==='/'){
    res.end(valid(req)?page:login());return;
  }
  res.statusCode=404;res.end('Not found');
}).listen(process.env.PORT||10000,'0.0.0.0');