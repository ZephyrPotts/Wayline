(()=>{
'use strict'
const $=id=>document.getElementById(id),show=(id,on)=>$(id).hidden=!on
const VERSION='3.3'
const modes=['Explore','Two-spot','Multi-spot','Joystick','Favourites','News','Settings']
const paths=['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z M14.5 10a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0','M6.5 17.5L17.5 6.5 M6.5 15a2.5 2.5 0 1 0 .01 0 M17.5 4a2.5 2.5 0 1 0 .01 0','M4 6h11a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h11 M4 4v4 M20 16v4','M12 3.5a8.5 8.5 0 1 0 .01 0 M12 9.5a2.5 2.5 0 1 0 .01 0','M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z','M4 5h13v14H6a2 2 0 0 1-2-2z M17 9h3v8a2 2 0 0 1-2 2 M7.5 9h6 M7.5 12.5h6 M7.5 16h4','M12 9a3 3 0 1 0 .01 0 M19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-2 1.2L14.8 21h-4l-.3-2.4a7 7 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-2.3L4.6 10l2-3.4 1.9.7a7 7 0 0 1 2-1.2L10.8 3h4l.3 2.1a7 7 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 2.3z']
const tips=['Click the map to drop a marker','Click a start, then a finish','Click the map to add stops in order','Click a start, then drag the stick or use WASD']
let api,state={saved:[],recent:[],prefs:{}},queue=Promise.resolve(),timer,mode=0,pts=[],road=[],pos=null,job=null,dir=[0,0],drag=false,revision=0
let run={done:0,t:0},noise={x:0,y:0,v:0},sendTimer=null,routeLen=0,stopsAt=[0]
let simOn=false,simCleared=false,autoTried=false,phones=[],scanning=false,linked=false,busy=false,start=null,sending=false,epoch=0,scanError=''
const prefs=()=>state.prefs||(state.prefs={})

/* ---------- map ---------- */
const map=L.map('map',{zoomControl:false,zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false,keyboard:false,maxZoom:19}).setView([51.505,-.09],13)
map.attributionControl.setPrefix('Leaflet')
L.control.zoom({position:'bottomright'}).addTo(map)
const streets=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{className:'street-map',maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map)
const air=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{className:'sat-map',maxZoom:19,attribution:'Esri World Imagery, Maxar, Earthstar Geographics, GIS User Community'})
for(const layer of [streets,air])layer.once('tileerror',()=>note('Check your connection or switch map layers.',true))
const lines=L.layerGroup().addTo(map),icon=(html,size=28)=>L.divIcon({html,className:html?'pin':'pin cursor',iconSize:[size,size]})
const marker=L.marker([0,0],{icon:icon('',22),interactive:false,zIndexOffset:1000}).bindTooltip('Preview',{permanent:true,direction:'top',offset:[0,-12]})
new ResizeObserver(()=>map.invalidateSize({animate:false})).observe($('map'))

function note(msg,error=false){clearTimeout(timer);const n=$('notice');n.textContent=msg;n.classList.toggle('err',error);show('notice',true);timer=setTimeout(()=>show('notice',false),4500)}
function persist(){if(!api)return;const snapshot=structuredClone(state);queue=queue.then(()=>api.save(snapshot)).catch(()=>note('Could not save your library. Check folder permissions.',true))}
function button(parent,label,action,cls=''){const b=document.createElement('button');b.textContent=label;b.onclick=action;b.className=cls;b.title=label;parent.append(b);return b}

/* chip group: one choice from a list, remembered in prefs */
function chips(id,options,fallback,onchange){
 const box=$(id),key=id
 const set=v=>{prefs()[key]=v;[...box.children].forEach((b,i)=>b.ariaPressed=String(options[i][1]===v));onchange&&onchange(v)}
 options.forEach(([label,v])=>button(box,label,()=>{set(v);persist()}))
 const ctl={get:()=>options.some(o=>o[1]===prefs()[key])?prefs()[key]:fallback,set,refresh:()=>set(ctl.get())}
 ctl.refresh();return ctl
}

/* ---------- sidebar ---------- */
const tabs=modes.map((m,i)=>{const b=document.createElement('button');b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[i]+'"/></svg><span></span>';b.lastChild.textContent=m;b.title=m;b.onclick=()=>select(i);$('tabs').append(b);return b})

const fmt=p=>p.map(x=>x.toFixed(5)).join(', '),track=()=>road.length?road:pts
const km=m=>m>=100000?(m/1000).toFixed(0):m>=10000?(m/1000).toFixed(1):(m/1000).toFixed(2)
const clock=s=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=String(s%60).padStart(2,'0');return h?h+':'+String(m).padStart(2,'0')+':'+x:m+':'+x}
const lengthOf=t=>t.reduce((s,p,i)=>i?s+map.distance(t[i-1],p):0,0)
function focus(p,z=map.getZoom()){const c=map.unproject(map.project(p,z).subtract([182,0]),z);map.setView(c,z,{animate:false})}
function sent(){if(!pos)return null;const d=prefs().drift?noise:{x:0,y:0};return [pos[0]+d.y/111195,pos[1]+d.x/111195/Math.cos(pos[0]*Math.PI/180)]}
function move(p,force=false){
 pos=p;marker.setLatLng(p);if(!map.hasLayer(marker))marker.addTo(map)
 $('coords').textContent=fmt(sent())
 if(force||$('follow').ariaPressed==='true'&&!map.getBounds().pad(-.17).contains(p))focus(p)
}
function stop(){job=null;drag=false;dir=[0,0];hero()}

/* ---------- route drawing ---------- */
function render(){
 revision++;stop();lines.clearLayers();const list=$('points');list.replaceChildren()
 const t=track(),total=lengthOf(t);routeLen=total
 stopsAt=[0];{let acc=0;for(let k=1,s=1;k<t.length&&s<pts.length;k++){acc+=map.distance(t[k-1],t[k]);if(map.distance(t[k],pts[s])<3||k===t.length-1){stopsAt.push(acc);s++}}}
 if(t.length>1){
  L.polyline(t,{color:'#0d1a10',weight:10,opacity:.35,interactive:false}).addTo(lines)
  L.polyline(t,{color:accentColour(),weight:5,interactive:false,lineJoin:'round'}).addTo(lines)
 }
 if(!pts.length){const e=document.createElement('div');e.className='empty';e.textContent='No stops yet.';list.append(e)}
 pts.forEach((p,i)=>{
  if(pts.length>1)L.marker(p,{icon:icon(prefs().numbers===false?' ':String(i+1),prefs().numbers===false?16:28),interactive:false}).addTo(lines)
  const row=document.createElement('div');row.className='stop-row';list.append(row)
  const n=document.createElement('span');n.className='n';n.textContent=i+1;row.append(n)
  button(row,fmt(p),()=>{focus(p);list.querySelectorAll('.stop-row').forEach(r=>r.classList.remove('selected'));row.classList.add('selected')},'xy')
  button(row,'×',()=>{pts.splice(i,1);road=[];render()},'x').title='Remove stop '+(i+1)
 })
 if(t.length)move(t[0]);else{pos=null;marker.remove();$('coords').textContent='–'}
 $('save').disabled=$('export').disabled=$('copy').disabled=!t.length
 $('snap').disabled=pts.length<2;$('undo').disabled=!pts.length;$('reverse').disabled=pts.length<2
 $('sTotal').textContent=km(total)
 run={done:0,t:0};legs();hero();stats()
}
function select(i){
 const change=mode!==i;mode=i;stop();tabs.forEach((b,j)=>b.ariaPressed=String(j===i));$('heading').textContent=modes[i]
 show('tools',i<4);show('route',i===1||i===2);show('motion',i>0&&i<4);show('realism',i===1||i===2);show('stick',i===3)
 show('library',i===4);show('news',i===5);show('prefs',i===6);document.querySelector('aside').classList.toggle('wide',i>=5);show('stopTools',i!==3);show('reverse',i===1||i===2)
 $('tip').textContent=tips[i]||''
 if(i===4)library()
 if(i===5){news();seen()}
 if(i===6)settingsView()
 phoneWarning()
 if(change&&i<4){
  if(i===0||i===3){pts=pos?[pos]:[];road=[]}
  if(i===1&&pts.length>2){pts=[pts[0],pts.at(-1)];road=[]}
  render()
 }
 hero()
}
function add(p){
 if(mode>3)return
 if(Math.abs(p[0])>85||Math.abs(p[1])>180)return note('Choose coordinates within the map.',true)
 if(mode===0||mode===3||mode===1&&pts.length===2)pts=[]
 pts.push(p);road=[];render()
 state.recent=[p,...state.recent.filter(q=>fmt(q)!==fmt(p))].slice(0,12);persist()
}
map.on('click',e=>{const p=e.latlng.wrap();add([p.lat,p.lng])})
map.on('dragstart',()=>$('follow').ariaPressed='false')
$('follow').onclick=()=>{const on=$('follow').ariaPressed!=='true';$('follow').ariaPressed=String(on);if(on&&pos)focus(pos)}
function layer(sat){map.removeLayer(sat?streets:air);map.addLayer(sat?air:streets);$('tiles').textContent=sat?'Streets':'Satellite';prefs().sat=prefs().mapStyle=sat}
$('tiles').onclick=()=>{layer(!map.hasLayer(air));persist()}
$('clear').onclick=()=>{pts=[];road=[];render();$('results').replaceChildren()}
$('undo').onclick=()=>{if(pts.length){pts.pop();road=[];render()}}
$('reverse').onclick=()=>{pts.reverse();road.reverse();render();note('Route reversed.')}
function copyText(text){
 const done=()=>note('Copied '+text)
 if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).then(done,fallback);else fallback()
 function fallback(){const t=document.createElement('textarea');t.value=text;document.body.append(t);t.select();try{document.execCommand('copy');done()}catch{note('Could not copy.',true)}t.remove()}
}
$('copy').onclick=()=>{const p=sent();if(p)copyText(fmt(p))}
$('query').onsubmit=async e=>{
 e.preventDefault();const q=$('address').value.trim(),out=$('results');out.replaceChildren();if(!q)return
 const pick=p=>{add(p);fit();out.replaceChildren();$('address').value=''}
 if(/^[+-]?[\d.]+[,\s]+[+-]?[\d.]+$/.test(q)){
  const p=q.split(/[,\s]+/).map(Number);if(p.every(Number.isFinite)&&Math.abs(p[0])<=85&&Math.abs(p[1])<=180)pick(p);else note('Check latitude and longitude.',true);return}
 if(!api)return out.textContent='Search needs the desktop app.'
 out.textContent='Searching…'
 try{const rows=await api.search(q);out.replaceChildren();if(!rows.length)out.textContent='No matches. Try a nearby town.'
  for(const [name,a,b] of rows)button(out,name,()=>pick([a,b]))}
 catch{out.textContent='Search unavailable. Enter coordinates or try later.'}
}
$('snap').onclick=async()=>{
 if(!api)return
 const version=revision;$('snap').disabled=true;$('snap').textContent='Routing…'
 try{const t=await api.roads(pts,profile.get());if(version===revision){road=t;render();fit()}}
 catch{note('No road route. Try closer stops, up to 40, or check your connection.',true)}
 finally{$('snap').textContent='Follow roads';$('snap').disabled=pts.length<2}
}
function fit(){if(track().length)map.fitBounds(track(),{paddingTopLeft:[400,75],paddingBottomRight:[55,60],maxZoom:16,animate:false})}
function openTrack(t,stops){select(t.length===1?0:2);pts=stops||[t[0],t.at(-1)];road=stops?[]:t;render();fit()}
$('import').onclick=async()=>{if(!api)return;try{const t=await api.read_track();if(t)openTrack(t,t.length===1?t:null)}catch{note('Choose a GPX file under 8 MB with 1–50,000 valid points.',true)}}
$('export').onclick=async()=>{if(!api)return;try{if(await api.write_track(track()))note('GPX saved.')}catch{note('Could not write GPX. Choose a writable folder.',true)}}

/* ---------- favourites ---------- */
const dialog=$('nameDlg')
function nameItem(item){
 $('title').value=item.name;dialog.showModal();$('title').select()
 $('editor').onsubmit=e=>{e.preventDefault();const name=$('title').value.trim();if(!name)return;item.name=name;if(!state.saved.includes(item))state.saved.unshift(item);persist();dialog.close();library();note('Saved to favourites.')}
}
$('cancel').onclick=()=>dialog.close()
$('save').onclick=()=>nameItem({name:pts.length>1?'Route '+(state.saved.length+1):fmt(pts[0]),pts:pts.slice(),road:road.slice()})
function library(){
 const list=$('library');list.replaceChildren()
 const h=document.createElement('h2');h.textContent='Saved';list.append(h)
 if(!state.saved.length){const e=document.createElement('p');e.className='note';e.textContent='Save a spot or route to find it here.';list.append(e)}
 for(const item of state.saved){
  const row=document.createElement('div');row.className='fav';list.append(row)
  button(row,item.name,()=>{openTrack(item.pts,item.pts);road=item.road;render();fit()})
  button(row,'Rename',()=>nameItem(item))
  button(row,'Delete',()=>{state.saved.splice(state.saved.indexOf(item),1);persist();library()})
 }
 const r=document.createElement('h2');r.textContent='Recent places';r.style.marginTop='20px';list.append(r)
 if(!state.recent.length){const e=document.createElement('p');e.className='note';e.textContent='Places you click show up here.';list.append(e)}
 for(const p of state.recent){const row=document.createElement('div');row.className='fav';list.append(row);button(row,fmt(p),()=>openTrack([p],[p])).classList.add('mono')}
 if(state.recent.length)button(list,'Clear history',()=>{state.recent=[];persist();library()},'link')
}

/* ---------- settings & choices ---------- */
const applyLook=()=>{document.body.classList.toggle('light',!!state.light);$('light').checked=!!state.light}
$('light').onchange=()=>{state.light=$('light').checked;applyLook();persist()}
const profile=chips('profile',[['Walking','foot'],['Cycling','bike'],['Driving','car']],'foot',()=>{road=[];if(pts.length)render()})
const repeat=chips('repeat',[['One way','once'],['Round trip','back'],['Forever','forever']],'once',v=>{$('laps').disabled=$('lapsUp').disabled=$('lapsDown').disabled=v==='forever';hero()})
const dwell=chips('dwell',[['Off',0],['10 s',10],['30 s',30],['1 min',60]],0)
const drift=chips('drift',[['Off',0],['3 m',3],['10 m',10],['25 m',25]],0,v=>{prefs().drift=v;if(!v)noise={x:0,y:0,v:noise.v}})
const vary=chips('vary',[['Steady',0],['Light',.1],['Lively',.25]],0)
const rate=chips('rate',[['1 / s',1000],['2 / s',500],['4 / s',250],['10 / s',100]],250,v=>{clearInterval(sendTimer);sendTimer=setInterval(push,v)})
const laps=v=>{$('laps').value=Math.min(999,Math.max(1,Math.floor(+v||1)))}
$('lapsUp').onclick=()=>laps(+$('laps').value+1);$('lapsDown').onclick=()=>laps(+$('laps').value-1);$('laps').onchange=()=>laps($('laps').value)
const presets=[...$('presets').children],speeds=[5,10,18,60],presetProfile=['foot','foot','bike','car']
$('range').oninput=()=>{const v=+$('range').value;$('speed').innerHTML=v+'<small>km/h</small>';$('range').style.setProperty('--p',(v-1)/119*100+'%');presets.forEach((b,i)=>b.ariaPressed=String(v===speeds[i]));prefs().speed=v;stats()}
$('range').onchange=persist
presets.forEach((b,i)=>b.onclick=()=>{$('range').value=speeds[i];$('range').oninput();profile.set(presetProfile[i]);persist()})
$('range').oninput()

/* ---------- playback ---------- */
function stopIndices(path){
 // vertices where the moving marker reaches a planned stop
 const out=new Set();let from=0
 const targets=repeat.get()==='back'?[...pts.slice(1),...pts.slice(0,-1).reverse()]:pts.slice(1)
 for(const s of targets){
  let best=-1,bd=Infinity
  for(let k=from+1;k<path.length;k++){const d=map.distance(path[k],s);if(d<bd){bd=d;best=k}if(d<1)break}
  if(best<0)break;out.add(best);from=best
 }
 out.delete(path.length-1);return out
}
$('play').onclick=()=>{
 if(mode===3){stop();return}
 if(job)job.pause=!job.pause
 else{
  const path=track().slice(),r=repeat.get()
  if(path.length<2)return
  if(r==='back')path.push(...path.slice(0,-1).reverse())
  const lap=lengthOf(path)
  job={path,i:1,d:0,lap,laps:r==='forever'?Infinity:+$('laps').value,left:r==='forever'?Infinity:+$('laps').value,pause:false,wait:0,stops:stopIndices(path),lapDone:0}
  run={done:0,t:0};fit();move(path[0])
 }
 hero()
}
function advance(m){
 const j=job,t=j.path
 if(j.wait>0)return
 j.d+=m;run.done+=m;j.lapDone+=m
 for(let n=0;n<5000;n++){
  const a=t[j.i-1],b=t[j.i],len=map.distance(a,b)
  if(j.d<len){move(a.map((x,i)=>x+(b[i]-x)*j.d/len));return}
  j.d-=len
  if(j.stops.has(j.i)&&dwell.get()){move(b);j.i++;j.d=0;j.wait=dwell.get();hero();return}
  if(++j.i===t.length){
   if(--j.left<=0){move(b);run.done=j.lap*j.laps;stats();stop();note('Route complete.');return}
   j.i=1;j.lapDone=0
  }
 }
}
let legCount=0
function legs(){legCount=mode===3?0:Math.min(12,Math.max(0,pts.length-1))}
function stats(){
 const v=+$('range').value/3.6
 $('sDone').textContent=km(run.done);$('sTime').textContent=clock(run.t)
 let pct=0,left=null,legNo=''
 if(job){
  const total=job.lap*job.laps
  if(Number.isFinite(total)){pct=Math.min(1,run.done/total);left=(total-run.done)/v+job.wait}else pct=job.lapDone/job.lap
  // leg progress follows the stops along the current lap (outbound part for round trips)
  const per=routeLen
  if(legCount&&per){
   const along=job.lapDone<=per?job.lapDone:Math.max(0,2*per-job.lapDone)
   for(let i=0;i<legCount;i++){const a=stopsAt[i]??0,z=stopsAt[i+1]??per;if(along>=a&&along<z)legNo='leg '+(i+1)+' of '+legCount}
  }
 }
 if(mode===3)left=null
 $('sEta').textContent=left===null?'–':clock(left)
 $('legText').textContent=legNo
}
function hero(){
 const moving=job&&!job.pause&&!job.wait||mode===3&&(dir[0]||dir[1])
 let word='Ready',cls='ready',sub=''
 if(job&&job.pause){word='Paused';cls='paused';sub='Space or Resume to carry on'}
 else if(job&&job.wait){word='At a stop';cls='paused';sub='Moving again in '+Math.ceil(job.wait)+' s'}
 else if(moving){word='Moving';cls='moving';sub=$('range').value+' km/h · '+(profile.get()==='foot'?'walking':profile.get()==='bike'?'cycling':'driving')+(job&&job.laps>1&&Number.isFinite(job.laps)?' · trip '+(job.laps-job.left+1)+' of '+job.laps:'')}
 if(linked)sub=(moving?'Sending to ':'Linked to ')+$('appName').textContent
 if(simOn)sub=moving?'Moving your iPhone':'Your iPhone is here'
 if(mode>3){word='';cls='ready';sub=''}
 $('stateWord').textContent=word;$('stateWord').className=cls;$('dot').className='dot '+(linked&&cls==='ready'?'linked':cls);$('stateSub').textContent=sub
 const p=$('play');show('play',mode>0&&mode<4);document.querySelector('.state').hidden=mode>3
 p.textContent=mode===3?'Stop':job?(job.pause?'Resume':'Pause'):'Start'
 p.disabled=mode===3?false:routeLen<.01
}

/* ---------- joystick ---------- */
const pad=$('pad'),keys=new Set()
function steer(x,y){const d=Math.max(1,Math.hypot(x,y));const was=dir[0]||dir[1];dir=[x/d,y/d];if(!!was!==!!(x||y))hero()}
pad.onpointerdown=e=>{drag=true;pad.setPointerCapture(e.pointerId);pad.onpointermove(e)}
pad.onpointermove=e=>{if(drag){const r=pad.getBoundingClientRect();steer((e.clientX-r.left-75)/50,(e.clientY-r.top-75)/50)}}
pad.onlostpointercapture=()=>{drag=false;if(!$('auto').checked)steer(0,0)}
$('auto').onchange=()=>steer(0,0)
const vectors={w:[0,-1],a:[-1,0],s:[0,1],d:[1,0],arrowup:[0,-1],arrowdown:[0,1],arrowleft:[-1,0],arrowright:[1,0]}
function aim(){let x=0,y=0;for(const k of keys){x+=vectors[k][0];y+=vectors[k][1]}if(keys.size||!$('auto').checked)steer(x,y)}
window.onkeydown=e=>{
 if(dialog.open||$('phones').open||e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input:not([type=checkbox]):not([type=range]),select'))return
 const k=e.key.toLowerCase()
 if(mode===3&&Object.hasOwn(vectors,k)){e.preventDefault();keys.add(k);aim();return}
 if(e.repeat)return
 if(k==='t')select(0)
 if(k==='j')select(3)
 if(k==='r')$('clear').click()
 if(k==='z')$('undo').click()
 if(k==='c'&&pos)$('copy').click()
 if(k==='f'&&pos)nameItem({name:fmt(pos),pts:[pos],road:[]})
 if(k===' '&&(mode===1||mode===2)&&(!e.target.matches('button')||job)){e.preventDefault();$('play').click()}
}
window.onkeyup=e=>{if(keys.delete(e.key.toLowerCase()))aim()}
window.onblur=()=>{keys.clear();steer(0,0)}

/* ---------- frame loop ---------- */
let last=performance.now(),slow=0,gust=0,statT=0
function frame(now){
 const dt=Math.min(.2,(now-last)/1000);last=now
 // speed variation: a slow random swing around the chosen speed
 gust+=(Math.random()-.5)*dt*1.4-gust*dt*.35;gust=Math.max(-1,Math.min(1,gust))
 const m=dt*$('range').value/3.6*(1+vary.get()*gust)
 // GPS drift: a smooth wander that stays within roughly the chosen radius
 const r=drift.get()
 if(r){const k=dt*.6;noise.x+=(-noise.x*k)+(Math.random()-.5)*r*Math.sqrt(dt)*1.6;noise.y+=(-noise.y*k)+(Math.random()-.5)*r*Math.sqrt(dt)*1.6;const d=Math.hypot(noise.x,noise.y);if(d>r*1.6){noise.x*=r*1.6/d;noise.y*=r*1.6/d}}
 if(job&&!job.pause){
  run.t+=dt
  if(job.wait>0){job.wait=Math.max(0,job.wait-dt);if(!job.wait)hero();else if((slow+=dt)>.5){slow=0;hero()}}
  else advance(m)
 }
 if(mode===3){
  const [x,y]=dir;pad.firstChild.style.transform='translate('+x*50+'px,'+y*50+'px)'
  if(x||y){
   if(!pos){const p=map.getCenter().wrap();add([p.lat,p.lng]);steer(x,y)}
   run.t+=dt;run.done+=m
   move([Math.max(-85,Math.min(85,pos[0]-m*y/111195)),(pos[1]+m*x/111195/Math.cos(pos[0]*Math.PI/180)+540)%360-180])
   pts=[pos];const xy=$('points').querySelector('.xy');if(xy)xy.textContent=fmt(pos)
  }
 }
 if(pos&&r)$('coords').textContent=fmt(sent())
 if((statT+=dt)>.1){statT=0;stats()}
 requestAnimationFrame(frame)
}

/* ---------- iPhone link ---------- */
// The phone receives coordinates only during an explicitly linked debug session.
const chosen=()=>phones.find(d=>d.key===$('targets').value)
const isMac=/Mac/.test(navigator.platform)
function feedback(message=''){$('feedback').textContent=message}
function controls(){
 const d=chosen(),usb=d?.paired&&d.transport==='USB'
 $('deviceName').textContent=d?d.name:scanning?'Checking iPhones…':scanError?'Check connection':'No iPhone connected'
 $('deviceSub').textContent=simOn?'Location live':linked?'App test running':d?[d.version?'iOS '+d.version:'',d.transport].filter(Boolean).join(' · '):''
 $('details').textContent=d?(!d.paired?'Unlock the phone and tap Trust.':d.transport!=='USB'?'Wi-Fi detected. Connect USB for app tests.':'Paired via USB'+(typeof d.developer==='boolean'?' · Developer Mode '+(d.developer?'on':'off'):''))
 :scanning?'Looking for devices…':(scanError||'Connect an unlocked iPhone via USB, then refresh.')
 $('targets').disabled=linked||busy||scanning||!phones.length
 $('scan').disabled=linked||busy||scanning
 $('link').disabled=$('code').disabled=!usb||busy||scanning||simOn
 $('simGo').disabled=!usb||busy||scanning||linked
 $('simEnd').disabled=busy
 show('simOff',!simOn&&!linked);show('simLive',simOn)
 $('endTest').disabled=$('disconnect').disabled=busy
 show('endTest',linked||simOn);$('endTest').textContent=simOn?'Stop':'End test';show('pair',!linked&&!simOn);show('linked',linked)
 $('status').textContent=simOn?'Live on iPhone':linked?'App test':'Map preview'
 $('status').classList.toggle('live',linked||simOn)
 marker.setTooltipContent(simOn?'iPhone':linked?'App test':'Preview')
 hero();phoneWarning();guideStatus()
}
async function scan(){
 if(!api||busy||scanning||linked||simOn)return
 scanning=true;controls()
 const old=$('targets').value
 try{const result=await api.devices();phones=result.devices||[];scanError=result.error||''}
 catch{phones=[];scanError=isMac?'Check the cable and that the iPhone trusts this Mac.':'Check Apple Devices and refresh.'}
 $('targets').replaceChildren(...phones.map(d=>new Option(d.name+' · '+d.model+' · '+d.transport,d.key)))
 if(!phones.length)$('targets').add(new Option('No device',''))
 if(phones.some(d=>d.key===old))$('targets').value=old
 scanning=false;controls()
 if(!$('guide').open)autoStart()
}
function setStart(p){start=p;show('base',true);if(mode>3)select(0);pts=[p];road=[];render();focus(p,16)}
function parseStart(raw){
 const s=raw.trim().toUpperCase().replace(/−/g,'-')
 let p
 if(/^[+-]?[\d.]+[,\s]+[+-]?[\d.]+$/.test(s))p=s.split(/[,\s]+/).map(Number)
 else{
  const parts=[...s.matchAll(/(\d+(?:\.\d+)?)\s*°?\s*(?:(\d+)\s*['′’]\s*(?:(\d+(?:\.\d+)?)\s*["″”]?)?)?\s*([NSEW])/g)]
  if(parts.length!==2||!/[NS]/.test(parts[0][4])||!/[EW]/.test(parts[1][4]))return
  if(parts.some(m=>+m[2]>=60||+m[3]>=60))return
  p=parts.map(([,d,m=0,s=0,h])=>(+d+m/60+s/3600)*(/[SW]/.test(h)?-1:1))
 }
 if(p.every(Number.isFinite)&&Math.abs(p[0])<=85&&Math.abs(p[1])<=180)return p
}
$('manual').onsubmit=e=>{
 e.preventDefault();const p=parseStart($('point').value)
 if(!p)return feedback('Enter decimal coordinates, or degrees, minutes and seconds with N/S/E/W.')
 setStart(p);$('point').value='';$('phones').close()
}
$('base').onclick=()=>{if(start){if(!pts.length)setStart(start);else focus(start,16)}}
$('device').onclick=()=>{feedback();$('phones').showModal();scan()}
$('done').onclick=()=>$('phones').close()
$('scan').onclick=()=>{feedback();scan()}
$('targets').onchange=()=>{feedback();$('code').value='';controls()}
$('pairForm').onsubmit=async e=>{
 e.preventDefault();if(busy||linked||!chosen())return
 busy=true;controls();feedback('Connecting…')
 try{
  const r=await api.link_phone(chosen().key,$('code').value)
  $('code').value=''
  if(r.error)return feedback(r.error)
  linked=true;epoch++;feedback()
  start=null;show('base',false)
  if(r.base){start=r.base;show('base',true);if(!pts.length)setStart(start)}
  $('appName').textContent=r.app;$('status').title=r.app
  $('linkInfo').textContent='Linked to '+r.app+'. Clear the marker to use the app’s normal location.'
  $('phones').close();note($('linkInfo').textContent)
 }catch{feedback('Could not connect. Restart the test in the app.')}
 finally{busy=false;controls()}
}
function unlinked(){linked=false;epoch++;$('status').title='';controls();scan()}
$('endTest').onclick=$('disconnect').onclick=async()=>{
 if(simOn)return simStop()
 busy=true;stop();controls()
 try{await api.unlink_phone()}finally{busy=false;unlinked();feedback('Test ended.')}
}
async function simStop(){
 busy=true;stop();controls()
 try{await api.sim_stop()}finally{busy=false;simOn=false;epoch++;controls();scan();note('Stopped. Your iPhone is back on its real location.')}
}
$('simEnd').onclick=simStop
$('simGo').onclick=()=>startSim(false)
async function startSim(auto){
 if(busy||linked||simOn||!chosen())return
 busy=true;controls();feedback('Connecting to your iPhone… the first time can take a minute.');if(auto)note('iPhone found. Connecting… the first time can take a minute.')
 try{
  const r=await api.sim_start(chosen().key)
  if(r.error){feedback(r.error);if(auto)note(r.error,true);return}
  simOn=true;simCleared=false;epoch++;feedback()
  if(!pos){const c=map.getCenter().wrap();if(mode>3)select(0);pts=[[c.lat,c.lng]];road=[];render()}
  $('phones').close();note('Your iPhone now uses the marker as its location. Click the map to move it.')
 }catch{feedback('Could not start. Unlock the iPhone and try again.')}
 finally{busy=false;controls()}
}
function autoStart(){
 const d=phones.find(x=>x.paired&&x.transport==='USB')
 if(!api||!d||autoTried||simOn||linked||busy||prefs().autoStart===false)return
 autoTried=true;$('targets').value=d.key;startSim(true)
}
async function push(){
 if(!(linked||simOn)||busy||sending)return
 const p=sent()
 if(simOn&&!p&&simCleared)return
 sending=true;const session=epoch
 try{
  const r=simOn?await api.sim_point(p):await api.send_point(p)
  if(r.error)throw Error(r.error)
  if(simOn)simCleared=!p
 }catch(e){
  if(epoch!==session)return
  stop()
  if(simOn){simOn=false;epoch++;controls();scan();note(e.message||'Lost the iPhone. Start again from the phone button.',true)}
  else{unlinked();note('Test disconnected. Open your test app and link again.',true)}
 }
 finally{sending=false}
}


/* ---------- settings (3.2) ---------- */
const ACCENTS=[['Green','#6fd57c'],['Blue','#4aa3ff'],['Purple','#b07cf0'],['Orange','#f5a547'],['Pink','#f06aa8']]
function accentColour(){return prefs().accent||'#6fd57c'}
function applyAccent(){
 const c=prefs().accent,b=document.body.style
 if(c){b.setProperty('--green',c);b.setProperty('--on-green','#10141a')}else{b.removeProperty('--green');b.removeProperty('--on-green')}
}
const accent=chips('accent',ACCENTS.map(([n,c])=>[n,c]),'#6fd57c',v=>{prefs().accent=v==='#6fd57c'?undefined:v;applyAccent();if(track().length>1)render()})
;[...$('accent').children].forEach((b,i)=>{b.style.setProperty('--c',ACCENTS[i][1]);b.title=ACCENTS[i][0];b.setAttribute('aria-label',ACCENTS[i][0]);b.textContent=''})
const mapStyle=chips('mapStyle',[['Streets',false],['Satellite',true]],false,v=>{if(map.hasLayer(air)!==v)layer(v)})
$('followDefault').onchange=()=>{prefs().follow=$('followDefault').checked;$('follow').ariaPressed=String(prefs().follow);persist()}
$('stopNumbers').onchange=()=>{prefs().numbers=$('stopNumbers').checked;render();persist()}
$('warnPhone').onchange=()=>{prefs().warnPhone=$('warnPhone').checked;phoneWarning();persist()}
$('autoStart').onchange=()=>{prefs().autoStart=$('autoStart').checked;persist()}
$('newsPopup').onchange=()=>{prefs().newsPopup=$('newsPopup').checked;persist()}
$('openGuide').onclick=()=>guide(0)
$('openNews').onclick=()=>select(5)
$('wipeRecent').onclick=()=>{state.recent=[];persist();note('Recent places cleared.')}
let resetArmed=0
$('resetPrefs').onclick=()=>{
 const b=$('resetPrefs')
 if(!resetArmed){resetArmed=setTimeout(()=>{resetArmed=0;b.textContent='Reset settings';b.classList.remove('confirm')},4000);b.textContent='Click again to reset';b.classList.add('confirm');return}
 clearTimeout(resetArmed);resetArmed=0;b.textContent='Reset settings';b.classList.remove('confirm')
 const keep={seen:prefs().seen,setupDone:prefs().setupDone};state.prefs=keep;state.light=false
 applyLook();applyAccent();layer(false);for(const c of [profile,repeat,dwell,drift,vary,rate,accent,mapStyle])c.refresh()
 $('range').value=5;$('range').oninput();settingsView();render();persist();note('Settings reset.')
}
function settingsView(){
 $('followDefault').checked=prefs().follow!==false;$('stopNumbers').checked=prefs().numbers!==false
 $('warnPhone').checked=prefs().warnPhone!==false;$('autoStart').checked=prefs().autoStart!==false;$('newsPopup').checked=prefs().newsPopup!==false
 accent.refresh();mapStyle.set(map.hasLayer(air))
}

/* ---------- news ---------- */
const NEWS=[
 {v:'3.3',date:'20 December 2026',title:'Change your iPhone’s real location',items:[
  'New: Start on iPhone moves the location for every app on the phone, like Xcode’s Simulate Location.',
  'Works over USB with Developer Mode on. No admin prompt and no extra software.',
  'Stop, or closing Wayline, puts the phone back on its real GPS.',
  'Routes, joystick, GPS drift and pauses at stops all work in whole-phone mode.',
  'Testing your own app with the Wayline receiver still works as before.']},
 {v:'3.2',date:'20 December 2026',title:'Setup guide, news and a cleaner look',items:[
  'A step-by-step setup guide opens on first launch, and any time from Settings.',
  'A clear warning in the middle of the screen when no iPhone is connected.',
  'News page and update popups so you always know what changed.',
  'Bigger Settings: accent colours, map style, stop numbers, data and help.',
  'Tidier bottom bar with route length, distance done and time left.']},
 {v:'3.1',date:'20 December 2026',title:'New look and more realistic movement',items:[
  'Fresh design with rounded buttons, a green accent and the new W logo.',
  'Pause at each stop, GPS drift and speed variation.',
  'Undo, reverse route, copy position, Jog preset and trip counter.',
  'Runs on macOS as well as Windows.']},
 {v:'3.0',date:'December 2026',title:'App testing over USB',items:[
  'Send test locations to your own iPhone debug build with a six-digit code.',
  'Explore, two-spot, multi-spot and joystick modes with GPX import and export.']}
]
const FREE='<div class="freeBanner"><svg viewBox="0 0 24 24"><path d="M20 12v8H4v-8M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/></svg>Wayline is completely free for all users. No accounts, no ads, no paid tiers.</div>'
function esc(t){const d=document.createElement('div');d.textContent=t;return d.innerHTML}
function news(){
 const [top,...rest]=NEWS
 $('news').innerHTML='<div class="newsHero"><span class="vtag">v'+top.v+'</span><span class="vdate">'+esc(top.date)+'</span><h2>'+esc(top.title)+'</h2><ul>'+top.items.map(i=>'<li>'+esc(i)+'</li>').join('')+'</ul>'+FREE+'</div>'
  +rest.map(n=>'<div class="oldNews"><span class="vtag">v'+n.v+'</span><span class="vdate">'+esc(n.date)+'</span><h3>'+esc(n.title)+'</h3><ul>'+n.items.map(i=>'<li>'+esc(i)+'</li>').join('')+'</ul></div>').join('')
  +'<p style="margin-top:14px">Made by Zephyr.</p>'
}
function newsDot(on){const t=tabs[5];let d=t.querySelector('.bdot');if(on&&!d){d=document.createElement('i');d.className='bdot';t.append(d)}if(!on&&d)d.remove()}
let wnTimer=null
function seen(){if(prefs().seen!==VERSION){prefs().seen=VERSION;persist()}newsDot(false);show('whatsnew',false);show('wnPill',false);clearTimeout(wnTimer)}
function minimise(){clearTimeout(wnTimer);show('whatsnew',false);show('wnPill',true)}
function whatsNew(){
 if(prefs().seen===VERSION)return
 newsDot(true)
 if(prefs().newsPopup===false){show('wnPill',true);return}
 const n=NEWS[0];$('wnBadge').textContent='New · v'+n.v;$('wnTitle').textContent='Wayline '+n.v+' is here';$('wnPillText').textContent='What’s new in '+n.v
 $('wnList').replaceChildren(...n.items.slice(0,3).map(t=>{const li=document.createElement('li');li.textContent=t;return li}))
 show('wnPill',false);show('whatsnew',true)
 const bar=$('wnTimer');bar.style.transition='none';bar.style.transform='scaleX(1)';bar.offsetWidth;bar.style.transition='transform 60s linear';bar.style.transform='scaleX(0)'
 clearTimeout(wnTimer);wnTimer=setTimeout(minimise,60000)
}
$('wnClose').onclick=minimise
$('wnRead').onclick=$('wnPill').onclick=()=>select(5)

/* ---------- no phone warning ---------- */
let phoneDismissed=false
function phoneWarning(){
 const usb=phones.some(d=>d.paired&&d.transport==='USB')
 const want=!!api&&prefs().warnPhone!==false&&!phoneDismissed&&!linked&&!simOn&&!scanning&&!usb&&mode<4&&!$('guide').open&&!$('phones').open
 if(want){const d=phones[0];$('nophoneText').textContent=d&&!d.paired?'Your iPhone is plugged in but not trusted yet. Unlock it and tap Trust This Computer.':d&&d.transport!=='USB'?'Your iPhone was found over Wi-Fi. Connect it with a USB cable to test your app.':scanError||'Plug your iPhone in with a USB cable and unlock it. You can still plan routes in preview.'}
 show('nophone',want)
 $('device').classList.toggle('warn',!usb&&!linked&&!simOn)
}
$('npDismiss').onclick=()=>{phoneDismissed=true;phoneWarning()}
$('npScan').onclick=()=>{phoneDismissed=false;scan()}
$('npGuide').onclick=()=>guide(0)

/* ---------- setup guide ---------- */
const ART={
 hello:'<svg viewBox="0 0 64 64"><path d="M12 22L21 46L32 28L43 46L52 22"/><circle cx="12" cy="22" r="4"/><circle cx="52" cy="22" r="4"/></svg>',
 pc:'<svg viewBox="0 0 64 64"><rect x="8" y="12" width="48" height="32" rx="4"/><path d="M24 52h16M32 44v8"/></svg>',
 code:'<svg viewBox="0 0 64 64"><path d="M24 20L12 32l12 12M40 20l12 12-12 12M35 16l-6 32"/></svg>',
 phone:'<svg viewBox="0 0 64 64"><rect x="20" y="6" width="24" height="52" rx="6"/><path d="M29 12h6M8 40h8M6 46h10"/></svg>',
 link:'<svg viewBox="0 0 64 64"><path d="M32 54s-14-12-14-24a14 14 0 0 1 28 0c0 12-14 24-14 24z"/><circle cx="32" cy="30" r="5"/></svg>'
}
function steps(){
 const mac=isMac
 return [
  {art:'hello',title:'Welcome to Wayline',html:'<p>Wayline changes your iPhone’s location from this computer. Pick a spot or plan a route, press Start, and your phone follows the map.</p><p class="free">Completely free for all users.</p><p>This guide takes about two minutes.</p>'},
  {art:'pc',title:mac?'Get your Mac ready':'Get your PC ready',html:mac?'<p>Nothing to install. macOS already knows how to talk to an iPhone over USB.</p><p>Keep a USB cable handy for the next steps.</p>':'<ol><li>Install <b>Apple Devices</b> from the Microsoft Store.</li><li>Open it once so the Apple Mobile Device Service starts.</li><li>Keep a USB cable handy for the next steps.</li></ol>'},
  {art:'code',title:'Turn on Developer Mode',html:'<ol><li>On the iPhone, open <b>Settings › Privacy &amp; Security</b>.</li><li>Scroll to the bottom and turn on <b>Developer Mode</b>.</li><li>Restart when asked, then tap <b>Turn On</b> after it starts up.</li></ol><p>If you can’t see Developer Mode yet, plug the iPhone in and open Wayline first; it often appears after a computer connects.</p>'},
  {art:'phone',title:'Plug in your iPhone',html:'<ol><li>Connect the iPhone with a USB cable and unlock it.</li><li>Tap <b>Trust This Computer</b> if it asks.</li></ol><div class="gStatus"><span class="dot" id="gDot"></span><span id="gPhone">Checking…</span><button id="gScan">Check again</button></div>'},
  {art:'link',title:'Change your location',html:'<ol><li>Click the phone button in the bottom bar and press <b>Start on iPhone</b>. The first time takes about a minute.</li><li>Click anywhere on the map, or plan a route and press <b>Start</b>.</li><li>Press <b>Stop</b> to put your iPhone back on its real location. Closing Wayline does the same.</li></ol><p>Building your own app? You can also link a debug build with the Wayline receiver instead.</p>'}
 ]
}
let gIndex=0
function guideStatus(){
 const dot=$('gDot'),txt=$('gPhone');if(!dot)return
 const d=phones.find(x=>x.paired&&x.transport==='USB')||phones[0]
 if(scanning){dot.className='dot paused';txt.textContent='Looking for iPhones…'}
 else if(d&&d.paired&&d.transport==='USB'){dot.className='dot moving';txt.textContent=d.name+' is connected'}
 else if(d&&!d.paired){dot.className='dot paused';txt.textContent='Found an iPhone. Unlock it and tap Trust.'}
 else{dot.className='dot paused';txt.textContent='No iPhone found yet'}
}
function guide(i){
 const all=steps();gIndex=Math.max(0,Math.min(all.length-1,i));const st=all[gIndex]
 $('gStep').textContent='Step '+(gIndex+1)+' of '+all.length
 $('gArt').innerHTML=ART[st.art];$('gTitle').textContent=st.title;$('gBody').innerHTML=st.html
 $('gDots').innerHTML=all.map((_,k)=>'<i class="'+(k===gIndex?'on':'')+'"></i>').join('')
 $('gBack').disabled=gIndex===0;$('gNext').textContent=gIndex===all.length-1?'Finish':'Next'
 if($('gScan')){$('gScan').onclick=()=>scan().then(guideStatus);guideStatus();if(!phones.length)scan().then(guideStatus)}
 show('nophone',false)
 if(!$('guide').open)$('guide').showModal()
}
function guideDone(){prefs().setupDone=true;persist();$('guide').close()}
$('gBack').onclick=()=>guide(gIndex-1)
$('gNext').onclick=()=>gIndex===steps().length-1?guideDone():guide(gIndex+1)
$('gSkip').onclick=guideDone
$('guide').addEventListener('close',()=>{if(!prefs().setupDone){prefs().setupDone=true;persist()}phoneWarning();whatsNew()})
$('phones').addEventListener('close',phoneWarning)

/* ---------- start ---------- */
select(0);render();requestAnimationFrame(frame)
function boot(){
 api=window.pywebview.api
 scan()
 setInterval(()=>{if(!document.hidden&&!$('phones').open&&!linked)scan()},15000)
 api.load().then(saved=>{
  Object.assign(state,saved);state.prefs=state.prefs||{}
  applyLook();applyAccent();layer(!!prefs().sat)
  for(const c of [profile,repeat,dwell,drift,vary,rate,accent,mapStyle])c.refresh()
  $('follow').ariaPressed=String(prefs().follow!==false);settingsView()
  if(!prefs().setupDone)guide(0);else whatsNew()
  if(prefs().speed){$('range').value=prefs().speed;$('range').oninput()}
  if(mode===4)library()
  api.info&&api.info().then(i=>{if(i?.version)$('ver').textContent='Wayline '+i.version+' for '+i.platform})
 }).catch(()=>{note('Could not read the local library. Check library.json.',true);api=null})
}
if(window.pywebview?.api)boot();else window.addEventListener('pywebviewready',boot)
})()
