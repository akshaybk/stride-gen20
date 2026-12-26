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
    case "packet":
      try{device?.feed(Uint8Array.from(atob(value),c=>c.charCodeAt(0)))}catch(e){fail(e)}
      break;
    case "battery": if(device){db.battery=value;render()} break;
    case "disconnected":
      if(device){device=null;reset(value);setTimeout(resumeBand,2500)}
      break;
    case "location":gpsCallback?.(value);break;
    case "gpsError":gpsFailure?.({message:value});break;
    case "active":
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
      break;
  }
};
let scriptFailure;
window.addEventListener("error",e=>{scriptFailure=e.message+" line "+e.lineno});
window.addEventListener("load",async()=>{
  try{
    const auto=$("reconnect"), reminder=$("reminder");
    const smart=$("smartSync");
    smart.checked=nativeStorage.getItem("stride-refresh")!=="false";
    smart.onchange=()=>nativeStorage.setItem("stride-refresh",smart.checked);
    setInterval(()=>{if(!document.hidden)refreshIfDue()},60000);
    auto.checked=nativeStorage.getItem("stride-auto")!=="false";
    auto.onchange=()=>nativeStorage.setItem("stride-auto",auto.checked);
    reminder.checked=nativeStorage.getItem("stride-notice")==="true";
    reminder.onchange=async()=>{
      reminder.disabled=true;
      try{
        await nativeCall("notice",{enabled:reminder.checked});
        nativeStorage.setItem("stride-notice",reminder.checked);
      }catch(e){reminder.checked=!reminder.checked;alert(e.message)}
      finally{reminder.disabled=false}
    };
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
      await nativeCall("smoke",{result:"PASS navigation, protocol and SQLite"});
    }else resumeBand();
  }catch(e){
    if(strideInitial.smoke)await nativeCall("smoke",{result:"FAIL "+e.message});
    else console.error(e);
  }
});
