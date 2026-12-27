// Gives the game the multiplayer, identity and saved-settings calls it uses, backed by server.js.
(function(){
  const hex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,'0')).join('');
  let token='';try{token=localStorage.getItem('harbor-token')||''}catch(e){}
  if(!/^[a-f0-9]{32}$/.test(token)){token=hex(16);try{localStorage.setItem('harbor-token',token)}catch(e){}}
  let ws=null,me={id:'',peer:''},state=null,banned=false;const mine={},peerFns=[],stateFns=[];let welcomed;const ready=new Promise(r=>welcomed=r);
  function connect(){
    ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws');
    ws.onopen=()=>{ws.send(JSON.stringify({t:'hello',token}));if(Object.keys(mine).length)ws.send(JSON.stringify({t:'presence',p:mine}))};
    ws.onmessage=e=>{const m=JSON.parse(e.data);
      if(m.t==='welcome'){me={id:m.id,peer:m.peer};welcomed()}
      if(m.t==='peers'){const peers=m.peers.map(p=>({peer:p.peer,by:p.by,kind:'viewer',sameTab:p.peer===me.peer,presence:p.presence}));peerFns.forEach(f=>f({peers}))}
      if(m.t==='state'){state=m.state;stateFns.forEach(f=>f(snap()))}
      if(m.t==='banned'||m.t==='full'){banned=true;welcomed();const el=document.getElementById('banned');if(el){if(m.t==='full')el.textContent='The server is full. Try again later.';el.hidden=false}}};
    ws.onclose=()=>{peerFns.forEach(f=>f({peers:[]}));if(!banned)setTimeout(connect,2000)};
  }
  const snap=()=>({exists:!!state,data:()=>state});
  const room={presence(patch){for(const k in patch){if(patch[k]===null)delete mine[k];else mine[k]=patch[k]}if(ws&&ws.readyState===1&&ws.bufferedAmount<65536)ws.send(JSON.stringify({t:'presence',p:mine}));return Promise.resolve()},
    onPeers(f){peerFns.push(f)}};
  const user={id:async()=>{await ready;return me.id},canEdit:async()=>false}; // admin work is done on the server only
  const db={doc:()=>({onSnapshot(f){stateFns.push(f);if(state)f(snap())},set:()=>Promise.reject(new Error('server only'))})};
  window.claude={use:async name=>({room,user,db})[name]||null};
  connect();
})();
