// Wammu World server. Needs Node.js 18 or newer and nothing else.
//   ADMIN_PASSWORD="a long password" node server.js
'use strict';
const http=require('http'),crypto=require('crypto'),fs=require('fs'),path=require('path'),readline=require('readline');
const PORT=+process.env.PORT||3000,MAX=+process.env.MAX_PLAYERS||20,TRUST_PROXY=process.env.TRUST_PROXY==='1';
const PASSWORD=process.env.ADMIN_PASSWORD||crypto.randomBytes(9).toString('base64url');
if(PASSWORD.length<10){console.error('ADMIN_PASSWORD must be at least 10 characters.');process.exit(1)}
const FILES={'/':['public/index.html','text/html'],'/index.html':['public/index.html','text/html'],'/net.js':['public/net.js','text/javascript'],'/extra.js':['public/extra.js','text/javascript'],'/admin':['admin.html','text/html']};
const STATE=path.join(__dirname,'state.json');
const RANKS=['','VIP','Police Chief','Boss','Don','Admin'],MODES=['normal','peace','chaos','moon','giant','tiny'],POWERS=['god','ammo','fly','speed'],CARS=['sport','sedan','taxi','truck','auto','monster','bike','hatch','jeep','supercar','bus','tractor','ambulance'];
let state={banned:{},bannedIps:{},players:{},mode:'normal',time:null,objects:[],note:null,history:{}};
try{Object.assign(state,JSON.parse(fs.readFileSync(STATE,'utf8')))}catch(e){if(e.code!=='ENOENT'){console.error('state.json is damaged:',e.message);process.exit(1)}}
function save(){try{fs.writeFileSync(STATE+'.tmp',JSON.stringify(state,null,1));fs.renameSync(STATE+'.tmp',STATE)}catch(e){console.error('Could not save:',e.message)}}
const clients=new Map();let dirty=true;
const publicState=()=>{const{bannedIps,history,...rest}=state;return rest};

// ---------- chat and the list of everyone who has played ----------
const chatLog=[];
function chat(c,m){
  const text=typeof m.text==='string'?m.text.trim().slice(0,120):'';
  if(!text||!c.name||Date.now()-(c.chatAt||0)<700)return;c.chatAt=Date.now();
  if(m.to){const to=clients.get(String(m.to));if(!to||!to.id||to===c)return send(c,{t:'chat',system:true,text:'That player is not online now.'});
    const out={t:'chat',private:true,from:c.name,fromPeer:c.peer,to:to.name||'player',toPeer:to.peer,text,at:Date.now()};send(to,out);send(c,out);return} // private messages are never stored
  const out={t:'chat',from:c.name,fromPeer:c.peer,text,at:Date.now()};chatLog.push(out);if(chatLog.length>50)chatLog.shift();
  for(const o of clients.values())if(o.id)send(o,out);
}
function remember(c){
  const name=typeof c.presence.n==='string'?c.presence.n.replace(/[\x00-\x1f]/g,'').slice(0,14):'';
  if(!name||name===c.name)return;c.name=name;
  const now=Date.now(),h=state.history[c.id]||(state.history[c.id]={name,first:now,visits:0});
  h.name=name;h.last=now;if(!c.counted){c.counted=true;h.visits++}
  const ids=Object.keys(state.history);if(ids.length>2000)delete state.history[ids[0]];
  console.log('PLAYED '+JSON.stringify(name)+' '+c.id);save();
}

// ---------- a small WebSocket ----------
function frame(op,data){const n=data.length,h=n<126?Buffer.from([128|op,n]):n<65536?Buffer.from([128|op,126,n>>8,n&255]):(()=>{const b=Buffer.alloc(10);b[0]=128|op;b[1]=127;b.writeBigUInt64BE(BigInt(n),2);return b})();return Buffer.concat([h,data])}
function send(c,obj){if(!c.socket.destroyed&&c.socket.writableLength<1e6)c.socket.write(frame(1,Buffer.from(JSON.stringify(obj))))}
function drop(c){clients.delete(c.peer);c.socket.destroy();dirty=true}
function onData(c,chunk){
  c.buf=Buffer.concat([c.buf,chunk]);c.seen=Date.now();
  while(c.buf.length>=2){
    const fin=c.buf[0]&128,op=c.buf[0]&15,masked=c.buf[1]&128;let len=c.buf[1]&127,at=2;
    if(len===126){if(c.buf.length<4)return;len=c.buf.readUInt16BE(2);at=4}
    if(!fin||!masked||len===127||len>8192)return drop(c);
    if(c.buf.length<at+4+len)return;
    const mask=c.buf.subarray(at,at+4),data=Buffer.from(c.buf.subarray(at+4,at+4+len));for(let i=0;i<len;i++)data[i]^=mask[i&3];
    c.buf=c.buf.subarray(at+4+len);
    if(op===8)return drop(c);
    if(op===9)c.socket.write(frame(10,data.subarray(0,125)));
    else if(op===1)onMessage(c,data.toString('utf8'));
  }
}
function onMessage(c,text){
  if(++c.count>60)return drop(c); // more than 60 messages a second
  let m;try{m=JSON.parse(text)}catch(e){return drop(c)}
  if(!m||typeof m!=='object')return drop(c);
  if(m.t==='hello'&&!c.id){
    if(typeof m.token!=='string'||!/^[a-f0-9]{32}$/.test(m.token))return drop(c);
    c.id=crypto.createHash('sha256').update(m.token).digest('hex').slice(0,16);
    if(state.banned[c.id]||state.bannedIps[c.ip]){send(c,{t:'banned'});return setTimeout(()=>drop(c),200)}
    send(c,{t:'welcome',id:c.id,peer:c.peer});send(c,{t:'state',state:publicState()});send(c,{t:'history',list:chatLog});dirty=true;
  }else if(m.t==='chat'&&c.id){chat(c,m);
  }else if(m.t==='presence'&&c.id&&m.p&&typeof m.p==='object'&&!Array.isArray(m.p)){
    if(JSON.stringify(m.p).length>4096)return;c.presence=m.p;dirty=true;remember(c);
  }
}
setInterval(()=>{if(!dirty)return;dirty=false;const peers=[...clients.values()].filter(c=>c.id).map(c=>({peer:c.peer,by:c.id,presence:c.presence}));for(const c of clients.values())if(c.id)send(c,{t:'peers',peers})},66);
setInterval(()=>{for(const c of clients.values())c.count=0},1000);
setInterval(()=>{for(const c of clients.values()){if(Date.now()-c.seen>60000)drop(c);else c.socket.write(frame(9,Buffer.alloc(0)))}},20000);

// ---------- admin actions (used by the web console and the terminal) ----------
const nameOf=c=>String(c.presence.n||'(in menu)').slice(0,14);
const players=()=>[...clients.values()].filter(c=>c.id).map(c=>({id:c.id,name:nameOf(c),x:Math.round(+c.presence.x||0),z:Math.round(+c.presence.z||0),knockouts:+c.presence.k2||0,ip:c.ip,...state.players[c.id]}));
function act(a){
  const online=[...clients.values()].filter(c=>c.id===a.id),rec=()=>{const p=state.players[a.id]||(state.players[a.id]={});if(online[0])p.name=nameOf(online[0]);return p};
  const needId=()=>{if(!/^[a-f0-9]{16}$/.test(a.id||''))throw new Error('Unknown player')};
  switch(a.type){
    case'mode':if(!MODES.includes(a.value))throw new Error('Modes: '+MODES.join(', '));state.mode=a.value;break;
    case'time':state.time=a.value===null||a.value==='auto'?null:Math.max(0,Math.min(24,+a.value||0));break;
    case'say':state.note={t:String(a.text||'').slice(0,80),id:Date.now()};break;
    case'money':{needId();const n=Math.max(-1e7,Math.min(1e7,Math.round(+a.value||0)));const p=rec();p.given=(p.given||0)+n;break}
    case'rank':{needId();const n=a.value|0;if(!RANKS[n]&&n!==0)throw new Error('Rank is 0 to 5');rec().rank=n;break}
    case'power':{needId();if(!POWERS.includes(a.value))throw new Error('Powers: '+POWERS.join(', '));const p=rec();p[a.value]=!p[a.value];break}
    case'kick':needId();online.forEach(drop);break;
    case'ban':needId();state.banned[a.id]=online[0]?nameOf(online[0]):'player';for(const c of online){if(a.ip)state.bannedIps[c.ip]=a.id;send(c,{t:'banned'});setTimeout(()=>drop(c),200)}break;
    case'unban':needId();delete state.banned[a.id];for(const ip in state.bannedIps)if(state.bannedIps[ip]===a.id)delete state.bannedIps[ip];break;
    case'add':{needId();const c=online[0];if(!c)throw new Error('That player is not online');const h=+c.presence.a||0,o={id:Date.now(),type:a.what,x:Math.round((+c.presence.x||0)+Math.sin(h)*10),z:Math.round((+c.presence.z||0)+Math.cos(h)*10)};
      if(a.what==='car'){if(!CARS.includes(a.kind))throw new Error('Cars: '+CARS.join(', '));o.kind=a.kind}else if(a.what==='sign')o.text=String(a.text||'').slice(0,30);else if(!['tree','ramp'].includes(a.what))throw new Error('Add: sign, tree, ramp or car');
      state.objects=state.objects.concat(o).slice(-60);break}
    case'undo':state.objects=state.objects.slice(0,-1);break;
    default:throw new Error('Unknown action');
  }
  save();for(const c of clients.values())if(c.id)send(c,{t:'state',state:publicState()});
}

// ---------- web ----------
const ipOf=req=>{const direct=req.socket.remoteAddress||'';return TRUST_PROXY&&/127\.0\.0\.1|::1$/.test(direct)?String(req.headers['x-forwarded-for']||direct).split(',').pop().trim():direct};
const fails=new Map();setInterval(()=>fails.clear(),600000);
function allowed(req,res){const ip=ipOf(req);if((fails.get(ip)||0)>=10){res.writeHead(429).end('Too many wrong passwords. Wait 10 minutes.');return false}
  const h=v=>crypto.createHash('sha256').update(v).digest();if(crypto.timingSafeEqual(h(String(req.headers['x-admin-key']||'')),h(PASSWORD)))return true;
  fails.set(ip,(fails.get(ip)||0)+1);res.writeHead(401).end('Wrong password');return false}
const server=http.createServer((req,res)=>{
  const url=req.url.split('?')[0];
  if(url==='/api/state'&&req.method==='GET'){if(!allowed(req,res))return;return res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({players:players(),state}))}
  if(url==='/api/action'&&req.method==='POST'){if(!allowed(req,res))return;let body='';req.on('data',d=>{body+=d;if(body.length>4096)req.destroy()});
    return void req.on('end',()=>{try{act(JSON.parse(body));res.writeHead(200).end('OK')}catch(e){res.writeHead(400).end(e.message)}})}
  const f=Object.prototype.hasOwnProperty.call(FILES,url)&&FILES[url];
  if(!f||req.method!=='GET')return res.writeHead(404).end('Not found');
  fs.readFile(path.join(__dirname,f[0]),(err,data)=>{if(err)return res.writeHead(500).end('Missing file');res.writeHead(200,{'content-type':f[1]+'; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff','x-frame-options':'DENY'}).end(data)});
});
server.on('upgrade',(req,socket)=>{
  const key=req.headers['sec-websocket-key'];let origin='';try{origin=new URL(req.headers.origin).host}catch(e){}
  if(req.url!=='/ws'||!key||(req.headers.origin&&origin!==req.headers.host))return socket.destroy();
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  const c={socket,peer:crypto.randomBytes(8).toString('hex'),id:'',presence:{},buf:Buffer.alloc(0),count:0,seen:Date.now(),ip:ipOf(req)};
  socket.setNoDelay(true);socket.on('error',()=>drop(c));socket.on('close',()=>drop(c));
  if(clients.size>=MAX){send(c,{t:'full'});return socket.end()}
  clients.set(c.peer,c);socket.on('data',d=>onData(c,d));
});
// Hosting proxies keep connections open longer than Node does by default, which can cause 502 errors.
server.keepAliveTimeout=120000;server.headersTimeout=121000;
server.listen(PORT,()=>{console.log('Wammu World: http://localhost:'+PORT+'   console: /admin');if(!process.env.ADMIN_PASSWORD)console.log('Admin password for this run: '+PASSWORD);console.log('Type "help" for commands.')});

// ---------- terminal console ----------
const HELP=`list                      players online
money N AMOUNT            give (or take, with -) cash
rank N 0-5                ${RANKS.map((r,i)=>i+'='+(r||'none')).join(' ')}
power N god|ammo|fly|speed
kick N | ban N | banip N  | banned | unban ID
mode ${MODES.join('|')}
time 0-24|auto            say MESSAGE
add N tree|ramp|sign TEXT|car KIND      undo`;
if(process.stdin.isTTY){const rl=readline.createInterface({input:process.stdin,output:process.stdout,prompt:'admin> '});
  rl.on('line',line=>{const[cmd,...r]=line.trim().split(/\s+/);try{
    const who=()=>{const p=players()[(+r[0])-1];if(!p)throw new Error('No player with that number. Type list.');return p.id};
    if(!cmd){}else if(cmd==='help')console.log(HELP);
    else if(cmd==='list')console.log(players().map((p,i)=>`${i+1}. ${p.name}  ${p.id}  ${RANKS[p.rank|0]||''}`).join('\n')||'Nobody online.');
    else if(cmd==='banned')console.log(Object.entries(state.banned).map(([i,n])=>i+'  '+n).join('\n')||'Nobody.');
    else{if(cmd==='money'||cmd==='rank'||cmd==='power')act({type:cmd,id:who(),value:r[1]});else if(cmd==='kick'||cmd==='ban')act({type:cmd,id:who()});else if(cmd==='banip')act({type:'ban',id:who(),ip:true});
      else if(cmd==='unban')act({type:cmd,id:r[0]});else if(cmd==='mode'||cmd==='time')act({type:cmd,value:r[0]});else if(cmd==='say')act({type:cmd,text:r.join(' ')});else if(cmd==='undo')act({type:cmd});
      else if(cmd==='add')act({type:cmd,id:who(),what:r[1],kind:r[2],text:r.slice(2).join(' ')});else throw new Error('Unknown command. Type help.');console.log('Done.')}
  }catch(e){console.log(e.message)}rl.prompt()});
  rl.prompt()}
process.on('SIGTERM',()=>{save();process.exit(0)});
