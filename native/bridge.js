"use strict";
const nativeCall = (op,args={}) => window.webkit.messageHandlers.stride.postMessage({op,...args});
const nativeStorage = Object.assign(Object.create(null),strideInitial.data);
function persist(key,value) {
  nativeCall("put",{key,value}).catch(()=>alert("Unable to save on iPhone. Export your readings before closing Stride."));
}
Object.defineProperties(nativeStorage,{
  getItem:{value(key){return this[key]??null}},
  setItem:{value(key,value){this[key]=String(value);persist(key,this[key])}},
  removeItem:{value(key){delete this[key];persist(key,null)}}
});
async function nativeShare(link){
  try{
    const text=await link.sourceBlob.text();
    await nativeCall("share",{name:link.download,text});
  }catch(e){alert(e.message)}
}
let manualStop=false, gpsCallback, gpsFailure;
const nativeGPS={
  watchPosition(fn,fail){
    gpsCallback=fn;gpsFailure=fail;
    nativeCall("gps",{enabled:true}).catch(fail);
    return 1;
  },
  clearWatch(){
    gpsCallback=gpsFailure=null;
    nativeCall("gps",{enabled:false}).catch(console.error);
  }
};
function resumeBand(){
  if(strideInitial.known && !manualStop && !device && !document.hidden && $("reconnect").checked && !$("connect").disabled)
    connect().catch(fail);
}
let finishing=false;
function finishBackground(){
  if(!finishing)return;
  finishing=false;
  nativeCall("endTask").catch(console.error);
}
function refreshIfDue(){
  if(!$("smartSync").checked || !ready || busy || measuring || !tx || (db.last && Date.now()-db.last<900000))return;
  sync().catch(fail);
}
window.nativeEvent=(name,value)=>{
  switch(name){
    case "navigate":
      if(["home","rest","train","trends","settings"].includes(value)){
        show(value);window.scrollTo(0,0);
      }
      break;
    case "packet":
      try{device?.feed(Uint8Array.from(atob(value),c=>c.charCodeAt(0)))}catch(e){fail(e)}
      break;
    case "battery": if(device){db.battery=value;render();if(value<=20)notifyOnce("low")} break;
    case "disconnected":
      if(device){device=null;reset(value);setTimeout(resumeBand,2500)}
      break;
    case "location":gpsCallback?.(value);break;
    case "gpsError":gpsFailure?.({message:value});break;
    case "active":
      permissionState();
      finishing=false;
      resumeBand();
      refreshIfDue();
      break;
    case "background":
      finishing=true;
      save();
      refreshIfDue();
      if(!busy || alarmTask || pendingClock || scheduleRequest)finishBackground();
      break;
  }
};
let scriptFailure;
window.addEventListener("error",e=>{scriptFailure=e.message+" line "+e.lineno});
window.addEventListener("load",async()=>{
  try{
    const auto=$("reconnect");
    setupPersonal();
    setupExtras();
    const smart=$("smartSync");
    smart.checked=nativeStorage.getItem("stride-refresh")!=="false";
    smart.onchange=()=>nativeStorage.setItem("stride-refresh",smart.checked);
    let todayKey=day();
    setInterval(()=>{
      if(document.hidden)return;
      if(todayKey!==day()){
        if(selected===todayKey && !$("home").hidden && $("note").value===(db.days[selected]?.note||""))choose(day());
        todayKey=day();
      }
      paintFocus();refreshIfDue();
    },60000);
    auto.checked=nativeStorage.getItem("stride-auto")!=="false";
    auto.onchange=()=>nativeStorage.setItem("stride-auto",auto.checked);
    $("forget").onclick=async()=>{
      if(!confirm("Forget GEN 20? Your readings will stay on this iPhone."))return;
      manualStop=true;strideInitial.known=false;
      await nativeCall("forget");
      reset("Band forgotten. Tap Connect to scan again.");
    };
    if(strideInitial.smoke){
      await nativeCall("put",{key:"stride-smoke",value:"persisted"});
      if(scriptFailure)throw Error(scriptFailure);
      for(const page of ["train","rest","settings","trends","home"])show(page);
      if(!command(0,0,0,0).length || !$("connect").onclick)throw Error("App startup incomplete");
      if($("monthMap").querySelectorAll("button").length!==28 || $("alertChoices").children.length!==5)throw Error("Calendar or alerts missing");
      for(const mode of ["dark","light","system"]){
        $("appearance").value=mode;
        $("appearance").onchange();
        await nativeCall("appearance",{value:mode});
        if(mode!=="system" && document.documentElement.classList.contains("dark")!==(mode==="dark"))throw Error("Theme failure");
      }
      await nativeCall("notice",{key:"test",enabled:false});
      if($("snap").children.length!==3 || $("weekChart").children.length!==7)throw Error("Dashboard missing");
      if(window.CanvasRenderingContext2D){
        const original=db.days[selected];
        db.days[selected]={rows:{},total:[8123,5000,1000]};
        render();
        await shareActivity();
        if(original)db.days[selected]=original;else delete db.days[selected];
        render();
      }
      if(window.CanvasRenderingContext2D){
        if(!window.strideTools || Object.keys(strideTools.titles).length!==20)throw Error("Tools not ready");
        for(const tool of Object.keys(strideTools.titles)){
          strideTools.open(tool);
          if(!$("toolMain").children.length)throw Error("Empty tool "+tool);
        }
        $("toolbox").close();
      }
      let credentialTest="mock";
      if(window.CanvasRenderingContext2D){
        if(!strideInitial.widgets)throw Error("Missing extension");
        const key="stride-vault-access-v1";
        if(!strideInitial.data[key]){
          const ok=await nativeCall("put",{key,value:"simulator-fixture"});
          credentialTest=ok?"verified Keychain readback":"SQLite fallback";
          if(ok)await nativeCall("put",{key,value:null});
        }
        if(!$("glass").checked)$("glass").click();
        if(!document.documentElement.classList.contains("glass"))throw Error("Glass transition");
        $("glass").click();
        for(const v of ["training","records","sleep","pace"]){
          $("focusChoice").value=v;$("focusChoice").onchange();
          if($("focusBars").children.length!==7)throw Error("Dashboard data");
        }
        window.nativeEvent("navigate","train");
        if($("train").hidden)throw Error("Shortcut routing");
      }
      await nativeCall("smoke",{result:"PASS widgets, themes, routing, SQLite and "+credentialTest});
    }else resumeBand();
  }catch(e){
    if(strideInitial.smoke)await nativeCall("smoke",{result:"FAIL "+e.message});
    else console.error(e);
  }
});

const alerts=[
  ["sync","Sync reminder","20:00"],["bed","Wind down","22:00"],
  ["move","Movement break","15:00"],["goal","Step goal reached"],["low","Battery at 20%"]
];
const alertPref=k=>"stride-alert-"+k;
async function permissionState(){
  try{
    const n=await nativeCall("permission");
    $("permissionState").textContent=["Enable an alert to allow notifications.","Notifications off in iPhone settings.","Notifications allowed.","Quiet notifications.","Temporary permission."][n]||"";
  }catch{}
}
async function notifyOnce(key){
  const last=alertPref(key)+"-last";
  if(!nativeStorage.getItem(alertPref(key)) || nativeStorage.getItem(last)===day())return;
  const date=day();
  nativeStorage.setItem(last,date);
  try{await nativeCall("notice",{key,enabled:true})}
  catch(e){nativeStorage.removeItem(last);$("alertResult").textContent=e.message}
}
function checkMilestones(){
  if((totals(day())?.[0]??0)>=db.goal)notifyOnce("goal");
}
const appearanceQuery=window.matchMedia?.("(prefers-color-scheme: dark)");
function paintMode(){
  const mode=nativeStorage.getItem("stride-theme")||"system";
  document.documentElement.classList.toggle("dark",mode==="dark"||(mode==="system"&&!!appearanceQuery?.matches));
}
paintMode();
appearanceQuery?.addEventListener("change",paintMode);
function setupPersonal(){
  const picker=$("appearance");
  picker.value=nativeStorage.getItem("stride-theme")||"system";
  picker.onchange=()=>{
    nativeStorage.setItem("stride-theme",picker.value);
    paintMode();
    nativeCall("appearance",{value:picker.value}).catch(console.error);
  };
  if(picker.value!=="system")picker.onchange();
  $("mapMode").onchange=renderMonth;
  permissionState();
  if(nativeStorage.getItem("stride-notice")==="true"){
    nativeStorage.setItem(alertPref("sync"),"20:00");
    nativeStorage.removeItem("stride-notice");
  }
  for(const [key,title,defaultTime] of alerts){
    const row=document.createElement("div"),label=document.createElement("label"),box=document.createElement("input");
    const pref=alertPref(key),time=defaultTime?document.createElement("input"):null;
    let saved=nativeStorage.getItem(pref);
    row.className="alertRow";
    box.type="checkbox";box.checked=!!saved;
    label.append(box,title);row.append(label);
    if(time){
      time.type="time";time.value=saved||defaultTime;time.setAttribute("aria-label",title+" time");row.append(time);
    }
    const update=async()=>{
      if(time && !box.checked)return;
      await commit();
    };
    async function commit(){
      box.disabled=true;
      if(time)time.disabled=true;
      try{
        if(box.checked && time && !time.value)throw Error("Choose a time.");
        const [h,m]=(time?.value||"00:00").split(":").map(Number);
        await nativeCall("notice",{key,enabled:box.checked,minutes:h*60+m,checkOnly:!time});
        saved=box.checked?(time?.value||"on"):null;
        if(saved)nativeStorage.setItem(pref,saved);else nativeStorage.removeItem(pref);
        $("alertResult").textContent=title+(saved?" enabled.":" disabled.");
      }catch(e){
        box.checked=!!saved;if(time)time.value=saved||defaultTime;
        $("alertResult").textContent=e.message;
      }finally{box.disabled=false;if(time)time.disabled=false;permissionState()}
    }
    box.onchange=commit;if(time)time.onchange=update;
    $("alertChoices").append(row);
  }
  $("alertSettings").onclick=()=>nativeCall("openSettings");
  $("testAlert").onclick=async()=>{
    try{await nativeCall("notice",{key:"test",enabled:true});$("alertResult").textContent="Test sent."}
    catch(e){$("alertResult").textContent=e.message}
    permissionState();
  };
}
function renderMonth(){
  if($("home").hidden)return;
  const sleepMode=$("mapMode").value==="sleep";
  const goal=sleepMode?(db.sleepGoal||8)*60:db.goal;
  const fmt=v=>sleepMode?durationText(v):v.toLocaleString()+" steps";
  const map=$("monthMap");map.replaceChildren();
  let count=0,hits=0,sum=0;
  for(let i=-27;i<-20;i++){
    const date=day(i,at(selected));
      const head=document.createElement("small");
      head.textContent=at(date).toLocaleDateString("en",{weekday:"short"});map.append(head);
  }
  for(let i=-27;i<=0;i++){
    const date=day(i,at(selected));
    const value=sleepMode?sleepData(date).total:totals(date)?.[0];
    const cell=document.createElement("button");
    const detail=label(date)+" · "+(value==null?"No readings":fmt(value));
    cell.textContent=value==null?"–":at(date).getDate();
    cell.setAttribute("aria-label",detail);
    cell.dataset.level=value==null?"none":value>=goal?"hit":value>=goal/2?"half":"some";
    if(value!=null){count++;sum+=value;if(value>=goal)hits++}
    cell.onclick=()=>{
      for(const b of map.querySelectorAll("button"))b.removeAttribute("aria-pressed");
      cell.setAttribute("aria-pressed","true");$("mapDetail").textContent=detail;
    };
    map.append(cell);
    if(!i)cell.onclick();
  }
  $("mapSummary").textContent=count?hits+" goals in "+count+" recorded days · Avg "+fmt(Math.round(sum/count)):"Sync or import readings to fill this calendar.";
}

function transitionIn(node,stagger=false){
  if(!node?.animate || document.documentElement.classList.contains("calm") || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;
  const items=stagger?[...node.children].filter(el=>!el.hidden).slice(0,7):[node];
  for(const [i,item] of items.entries()){
    item.animate([{opacity:.35,transform:"translateY(9px) scale(.989)"},{opacity:1,transform:"none"}],
      {duration:320,delay:i*28,easing:"cubic-bezier(.2,.8,.26,1)",fill:"backwards"});
  }
}
function applyLook(){
  const root=document.documentElement;
  root.classList.toggle("glass",nativeStorage.getItem("stride-glass")==="true");
  root.classList.toggle("calm",nativeStorage.getItem("stride-motion")==="less");
}
applyLook();
function setupExtras(){
  const glass=$("glass"),motion=$("motion"),choice=$("focusChoice"),target=$("trainGoal"),live=$("liveTrip");
  glass.checked=nativeStorage.getItem("stride-glass")==="true";
  motion.value=nativeStorage.getItem("stride-motion")||"system";
  glass.onchange=()=>{nativeStorage.setItem("stride-glass",glass.checked);applyLook();transitionIn($("personal"))};
  motion.onchange=()=>{nativeStorage.setItem("stride-motion",motion.value);applyLook()};
  target.value=nativeStorage.getItem("stride-training-goal")||"150";
  target.onchange=()=>{
    if(!target.value||!target.checkValidity()){target.value=nativeStorage.getItem("stride-training-goal")||"150";return}
    nativeStorage.setItem("stride-training-goal",target.value);paintFocus();
  };
  choice.value=nativeStorage.getItem("stride-focus")||"pace";
  choice.onchange=()=>{nativeStorage.setItem("stride-focus",choice.value);paintFocus();transitionIn($("focusDeck"))};
  $("nextFocus").onclick=()=>{choice.selectedIndex=(choice.selectedIndex+1)%4;choice.onchange()};
  $("widgetInfo").textContent=strideInitial.widgets?
    "Add Stride from your iPhone widget gallery. Pick the small Day dial, circular Lock Screen dial or medium Quick launch. Live timers require iOS 16.2 or later.":
    "This installation has no widget extension. To use iPhone widgets, sign Stride-Widgets.ipa with extensions retained. Today widgets work in either edition.";
  $("liveLabel").hidden=!strideInitial.widgets;
  live.checked=nativeStorage.getItem("stride-live")==="true";
  live.onchange=()=>{nativeStorage.setItem("stride-live",live.checked);if(!live.checked)liveTimer("end");else if(trip?.since)liveTimer("start")};
  document.addEventListener("toggle",e=>{if(e.target.tagName==="DETAILS"&&e.target.open)transitionIn(e.target)},true);
  document.addEventListener("click",e=>{
    const b=e.target.closest?.("button");
    if(b && !b.disabled && b.animate && !document.documentElement.classList.contains("calm") && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      b.animate([{scale:".965"},{scale:"1.015"},{scale:"1"}],{duration:225,easing:"ease-out"});
  });
  paintFocus();
}
function paintFocus(){
  const deck=$("focusDeck"),mode=nativeStorage.getItem("stride-focus")||"pace";
  deck.hidden=mode==="off";
  if(deck.hidden||$("home").hidden)return;
  const dates=Array.from({length:7},(_,i)=>day(i-6,at(selected)));
  let values=dates.map(d=>totals(d)?.[0]??null);
  let title,number,detail,goal=db.goal;
  if(mode==="training"){
    title="Training · 7 days";
    goal=Number(nativeStorage.getItem("stride-training-goal")||150);
    values=dates.map(d=>records(d,"trip").reduce((sum,r)=>sum+r.values[1],0)/60);
    const minutes=Math.floor(values.reduce((a,b)=>a+b,0));
    number=minutes+" / "+goal+" min";
    detail=values.filter(v=>v>0).length+" active days · "+(minutes>=goal?"Target reached":(goal-minutes)+" min left")+" in Stride workouts";
  }else if(mode==="sleep"){
    title="Sleep balance · 7 nights";
    goal=(db.sleepGoal||8)*60;
    values=dates.map(d=>sleepData(d).total);
    const known=values.filter(Boolean);
    number=known.length?durationText(Math.round(mean(known))):"No nights yet";
    detail=known.length?"Average across "+known.length+" nights · "+known.filter(n=>n>=goal).length+" met your goal":"Sync sleep records to see your trend.";
  }else if(mode==="records"){
    title="Personal best · 7 days";
    const best=Math.max(...values);
    number=values.some(v=>v!==null)?best.toLocaleString()+" steps":"No readings";
    detail=values.includes(best)?label(dates[values.indexOf(best)])+" · "+values.filter(v=>v!=null).length+" recorded days":"Sync activity to see your best day.";
  }else{
    title="Step pace · 7 days";
    const today=values.at(-1),recent=values.slice(0,-1).filter(v=>v!==null);
    number=today==null?"No step total":today>=goal?"Goal reached":(goal-today).toLocaleString()+" to go";
    const hours=(1440-new Date().getHours()*60-new Date().getMinutes())/60;
    detail=today!=null && today<goal && selected===day()?Math.ceil((goal-today)/hours).toLocaleString()+" steps/hour to reach your goal by midnight":
      recent.length?"Previous recorded days averaged "+Math.round(mean(recent)).toLocaleString()+" steps.":"Sync daily readings to compare your pace.";
  }
  const stamp=JSON.stringify([mode,selected,number,detail,values,goal]);
  if(deck.dataset.key===stamp)return;
  deck.dataset.key=stamp;deck.dataset.mode=mode;
  $("focusLabel").textContent=title;$("focusValue").textContent=number;$("focusText").textContent=detail;
  const bars=$("focusBars");bars.replaceChildren();
  const max=Math.max(goal,...values);
  values.forEach((v,i)=>{
    const bar=document.createElement("i");
    bar.style.height=(v==null?2:Math.max(4,v/max*42))+"px";
    bar.className=v==null?"absent":v>=goal?"reached":"";
    bar.title=label(dates[i])+" · "+(v==null?"No data":mode==="sleep"?durationText(v):Math.round(v)+(mode==="training"?" min":" steps"));
    bars.append(bar);
  });
}
