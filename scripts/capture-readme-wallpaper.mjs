import {inBrowser} from '../tests/browser/chromium.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const W=960,H=592, base=new URL('../',import.meta.url);
const preview=process.argv.includes('--preview');
const out=new URL('artifacts/readme-wallpaper-raw/',base);
await mkdir(out,{recursive:true});
function inject(){
  let t=0, socket, seed=5534, pending=[];
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  Math.random=random;
  Object.defineProperty(performance,'now',{value:()=>t});
  window.requestAnimationFrame=f=>pending.push(f);
  window.fetch=()=>{throw Error("HTTP blocked")};
  window.WebSocket=class {
    constructor(){socket=this;}
    close(){}
  };
  const map=new Map();
  function track(port,rx,tx){
    const rxPps=Math.round(rx*1024/(775+random()*650)),txPps=Math.round(tx*1024/(325+random()*925));
    map.set(port,{port,tcpConnections:1,udpEndpoints:0,connectionCount:1,rxBps:rx*1024,txBps:tx*1024,rxPps,txPps});
  }
  for (const lane of [0,1,3,4,5,7,9,11,12,14,15,16,18,19,20,22,23,25,27,28,29,31]){
    const n=1+(random()*3|0);
    for(let i=0;i<n;i++){
      const kind=random();
      track(lane*2048+Math.floor(100+random()*1800),kind<.38?0:Math.floor(32+random()*640),kind>.62?0:Math.floor(16+random()*360));
    }
  }
  for (const start of [16384,49152]){
    for (const lane of [1,3,4,6,8,9,11,12,14,16,17,19,22,23,25,27,29,30]){
      const kind=random();
      track(start+64*lane+Math.floor(6+random()*52),kind<.39?0:Math.floor(80+random()*900),kind>.66?0:Math.floor(14+random()*300));
    }
  }
  for (const idx of [2,6,10,12,21,25,31,37,38,43,49,52,56,61]){
    track(49984+idx,idx%3===1?0:Math.floor(64+random()*780),idx%3===0?0:Math.floor(48+random()*240));
  }
  track(50000,3328,512);
  const target=map.get(50000);
  const peer=(host,port,rx,tx,rxPps,txPps)=>({protocol:'tcp',pid:4820,processName:'Demo Server',localAddress:'192.0.2.8',localPort:50000,remoteAddress:host,remotePort:port,state:'established',rxBps:rx*1024,txBps:tx*1024,rxPps,txPps});
  Object.assign(target,{tcpConnections:2,connectionCount:2,rxPps:2600,txPps:512,
    connections:[peer('203.0.113.42',54732,2304,320,1800,320),peer('198.51.100.7',61280,1024,192,800,192)]});
  const rows=[...map.values()];
  function sample(){
    const activePorts=rows.map(row=>{
      const mod=row.port===50000?1:1+.23*Math.sin(row.port+0.002*t)+.14*Math.cos(row.port*1.37+.003*t);
      return {...row,rxBps:Math.round(row.rxBps*mod),txBps:Math.round(row.txBps*mod)};
    });
    const sum=k=>activePorts.reduce((total,p)=>total+p[k],0);
    socket.onmessage({data:JSON.stringify({status:'online',displayName:'Demo Link',dataSource:'etw',enhanced:{requested:true,status:'live',dataSource:'etw'},rxBps:sum('rxBps'),txBps:sum('txBps'),activePorts})});
  }
  window.readyForCapture=()=>!!socket?.onmessage && pending.length>0;
  window.tick=(n=1)=>{
    while(n--){
      if(t%100===0) sample();
      t+=25;
      pending.splice(0).forEach(f=>f(t));
    }
    const txt=id=>document.getElementById(id).textContent;
    const panel=document.getElementById('port-detail');
    return [txt('view-range'),txt('hover-range'),panel.hidden?null:txt('detail-port'),txt('status-label'),txt('enhanced-label'),panel.scrollHeight>panel.clientHeight+1];
  };
}
const y=(lane,count=32)=>Math.round(.045*H+(H-H*.045-46)*(lane+.5)/count);
const a=y(8), b=y(24), c=y(13), d=y(16,64);
const waypoints=[[0,4,a],[10,4,a],[22,356,a],[33,356,a],[43,490,y(11)],[59,490,y(11)],[69,955,b],[81,955,b],[94,621,b],[108,621,b],[118,439,c],[144,439,c],[154,559,d],[186,559,d],[197,950,8],[264,950,8]];
function pointer(f){
  let i=1;
  while(f>waypoints[i][0])i++;
  const u=waypoints[i-1],v=waypoints[i];
  let k=(f-u[0])/(v[0]-u[0]);
  k=k*k*(3-2*k);
  return {x:Math.round(u[1]+(v[1]-u[1])*k),y:Math.round(u[2]+(v[2]-u[2])*k)};
}
const clickFrames=[33,108,144,186];
const expected=new Map([[0,['0-65535','--']],[32,['0-65535','16384-18431']],[56,['16384-18431','17088-17151']],[78,['0-65535','--']],[103,['0-65535','49152-51199']],[135,['49152-51199','49984-50047']],[176,['49984-50047','50000']],[210,['49984-50047','ESC BACK','50000']],[223,['49152-51199','ESC BACK']],[238,['0-65535','--']]]);
const escapeFrames=new Set([59,210,223,238]);
await inBrowser(async(send,errors)=>{
  async function run(expression){
    const v=await send('Runtime.evaluate',{expression,returnByValue:true});
    assert.ok(!v.exceptionDetails,v.exceptionDetails?.exception?.description);
    return v.result.value;
  }
  await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+inject+')()'});
  await send('Page.navigate',{url:new URL('dist/wallpaper/index.html',base).href});
  for(let i=0;i<80 && !await run('window.readyForCapture?.()');i++)await wait(50);
  assert.ok(await run('window.readyForCapture?.()'),JSON.stringify(errors));
  await run('tick(146)');
  let lastX,lastY;
  for(let f=0;f<265;f++){
    const {x,y}=pointer(f);
    if(f===0||x!==lastX||y!==lastY) await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    lastX=x; lastY=y;
    if(clickFrames.includes(f))for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,button:'left',x,y,clickCount:1});
    if(escapeFrames.has(f))for(const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    const state=await run('tick(2)');
    if(expected.has(f)){
      const [range,hover,detail=null]=expected.get(f);
      console.log(f, state.join(' | '));
      assert.equal(state[0],'RANGE '+range);
      if(hover)assert.equal(state[1],hover==='ESC BACK'?'ESC BACK':'HOVER '+hover);
      assert.equal(state[2],detail);
      assert.deepEqual(state.slice(3),['LIVE','ETW LIVE',false]);
    }
    if(!preview||expected.has(f)||[37,63,112,148,190,239].includes(f)){
      const {data}=await send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true});
      await writeFile(new URL(String(f).padStart(3,'0')+'.png',out),Buffer.from(data,'base64'));
    }
  }
  console.log(await run("document.querySelector('#port-detail').innerText"));
  assert.deepEqual(errors,[]);
});
console.log('Recorded raw production wallpaper frames only.');
