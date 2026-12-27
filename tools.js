"use strict";
window.strideTools=(()=>{
  const dialog=$("toolbox"),main=$("toolMain"),message=$("toolMsg");
  let screen="all",date=day(),timer=null,clock=null,lastPhase="";
  const titles={
    water:"Hydration",checkin:"Daily check-in",habits:"Habits",review:"Daily diary",
    interval:"Intervals",lift:"Strength",planner:"Training plan",pace:"Pace calculator",
    bedtime:"Bedtime",nap:"Nap timer",breath:"Breathe",sleepstudy:"Sleep patterns",
    records:"Records",compare:"Compare",rhythm:"Peak hours",tags:"Tag insights",
    challenge:"Challenges",progress:"Goal streaks",load:"Training mix",coverage:"Data coverage"
  };
  const hints=["Log a drink","Mood & energy","Daily streaks","Past entries","Work & rest","Sets & reps","Seven days","Time & splits","Wake schedule","Rest reminder","Guided rhythm","Timing range","All-time bests","7, 14 or 30 days","Hourly averages","Journal patterns","Step targets","Consistency","By sport","Missing days"];
  const groups=["Daily routine","Training","Rest","Explore","Progress"];
  const presets=["Walk","Run","Cycle","Strength","Mobility","Rest"];
  const habits=["Stretch","Read","Outdoors","Screen break","Meditate","Journal"];
  const exercises=["Squat","Push-up","Row","Chest press","Deadlift","Lunge","Pull-up","Shoulder press","Curl","Calf raise"];
  const bounded=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const range=(n,end=date)=>Array.from({length:n},(_,i)=>day(i+1-n,at(end)));
  const personal=d=>db.days[d??date]?.manual||{};
  const pref=(k,d)=>nativeStorage.getItem("stride-tools-"+k)??d;
  const remember=(k,v)=>nativeStorage.setItem("stride-tools-"+k,v);
  const field=(id,label,min,max,value)=>'<label>'+label+'<input type="number" id="'+id+'" min="'+min+'" max="'+max+'" value="'+value+'" inputmode="numeric"></label>';
  const picker=(id,label,names)=>'<label>'+label+'<select id="'+id+'">'+names.map((s,i)=>'<option value="'+i+'">'+s+'</option>').join("")+'</select></label>';
  const action=(id,text)=>'<button id="'+id+'">'+text+'</button>';
  const panel=(tag,big,sub)=>'<div class="toolHero"><span>'+tag+'</span><b>'+big+'</b><small>'+sub+'</small></div>';
  const line=(a,b)=>'<div class="toolLine"><span>'+a+'</span><b>'+b+'</b></div>';
  const meter=(n,max)=>'<progress max="'+max+'" value="'+Math.min(n,max)+'"></progress>';
  const note=s=>'<p>'+s+'</p>';
  function validate(x){
    const out={};
    if(!x||typeof x!=="object")return out;
    for(const k of ["mood","energy","quality"])if(bounded(x[k],1,5))out[k]=x[k];
    if(bounded(x.habits,0,63))out.habits=x.habits;
    if(Array.isArray(x.water)&&x.water.length<=100&&x.water.every(v=>bounded(v,1,2000)))out.water=x.water;
    if(Array.isArray(x.sets)&&x.sets.length<=200&&x.sets.every(v=>Array.isArray(v)&&v.length===3&&bounded(v[0],0,exercises.length-1)&&bounded(v[1],1,999)&&bounded(v[2],0,10000)))out.sets=x.sets;
    if(Array.isArray(x.plan)&&x.plan.length===2&&bounded(x.plan[0],0,5)&&bounded(x.plan[1],0,1440))out.plan=x.plan;
    return out;
  }
  function csv(rows,d,x){
    if(!x)return;
    for(const k of ["mood","energy","quality","habits"])if(x[k]!=null)rows.push([d,k,0,x[k],"","","",""].join(","));
    (x.water||[]).forEach((v,i)=>rows.push([d,"water_ml",i,v,"","","",""].join(",")));
    (x.sets||[]).forEach(([type,reps,kg],i)=>rows.push([d,"strength",i,exercises[type],reps,kg/10,"",""].join(",")));
    if(x.plan)rows.push([d,"plan",0,presets[x.plan[0]],x.plan[1],"","",""].join(","));
  }
  function log(changes,d=date){
    const sanitized=validate(changes);
    if(Object.keys(sanitized).length!==Object.keys(changes).length){message.textContent="Check the values or daily entry limit.";return false}
    get(d).manual={...personal(d),...sanitized};save();render();return true;
  }
  function number(id){
    const el=$(id);
    if(!el.value||!el.checkValidity()){el.reportValidity();throw new RangeError("Check the highlighted value.")}
    return Number(el.value);
  }
  function bind(id,fn){
    $(id).onclick=async()=>{message.textContent="";try{await fn()}catch(e){message.textContent=e.message}};
  }
  function datePicker(){
    main.innerHTML='<label>Log date<input type="date" id="logDate" min="2000-01-01" max="'+day()+'" value="'+date+'"></label><div id="sheet"></div>';
    $("logDate").onchange=e=>{if(e.target.value&&e.target.checkValidity()){date=e.target.value;draw(screen)}};
    return $("sheet");
  }
  function open(id="all"){
    if(!dialog.open){
      date=selected;
      if(!$("rest").hidden)date=$("nightDate").value||date;
      dialog.showModal();document.body.classList.add("toolOpen");
    }
    draw(id);
  }
  function draw(id){
    screen=id;main.replaceChildren();message.textContent="";
    $("toolTitle").textContent=titles[id]||"Tools";$("toolBack").hidden=id==="all";
    $("toolBody").scrollTop=0;
    if(id==="all"){
      const names=Object.keys(titles);
      groups.forEach((group,g)=>{
        const title=document.createElement("h3");title.textContent=group;main.append(title);
        const grid=document.createElement("div");grid.className="toolGrid group"+g;
        names.slice(g*4,g*4+4).forEach((key,i)=>{
          const b=document.createElement("button");b.innerHTML='<b>'+titles[key]+'</b><small>'+hints[4*g+i]+'</small>';
          b.onclick=()=>draw(key);grid.append(b);
        });
        main.append(grid);
      });
    }else if(["water","checkin","habits","lift","review"].includes(id))daily(id);
    else if(["interval","nap","breath"].includes(id))timerView(id);
    else if(id==="planner")planner();
    else if(id==="pace")pace();
    else if(id==="bedtime")bedtime();
    else analysis(id);
    transitionIn(main);
  }
  function daily(id){
    const box=datePicker(),p=personal(),dates=range(7);
    if(id==="water"){
      const drinks=p.water||[],total=sum(drinks),goal=Number(pref("water",2000));
      box.innerHTML=panel("WATER LOG",total.toLocaleString()+" ml",drinks.length+" drinks · "+Math.max(0,goal-total)+" ml to your target")+meter(total,goal)+
      '<div class="shortcuts">'+[150,250,500].map(v=>action("w"+v,"+"+v+" ml")).join("")+'</div>'+
      field("drink","Custom ml",1,2000,300)+action("addDrink","Log drink")+" "+action("undoDrink","Undo last")+
      field("waterGoal","Personal target in ml",1,20000,goal)+action("setWater","Set target")+note("Your target is editable. Entries are manual.")+
      dates.map(d=>line(label(d),personal(d).water?.length?sum(personal(d).water)+" ml":"—")).join("");
      const add=n=>{if(log({water:drinks.concat(n)}))draw(id)};
      for(const n of [150,250,500])bind("w"+n,()=>add(n));
      bind("addDrink",()=>add(number("drink")));
      $("undoDrink").disabled=!drinks.length;bind("undoDrink",()=>{log({water:drinks.slice(0,-1)});draw(id)});
      bind("setWater",()=>{remember("water",number("waterGoal"));draw(id)});
    }else if(id==="checkin"){
      const keys=["mood","energy","quality"];
      box.innerHTML=panel("SELF-REPORTED","How was your day?","1 = low · 5 = high")+
      keys.map((k,i)=>picker("feel"+k,["Mood","Energy","Sleep quality"][i],["Choose","1","2","3","4","5"])).join("")+action("saveFeel","Save check-in");
      for(const k of keys)$("feel"+k).value=p[k]||0;
      bind("saveFeel",()=>{
        const answers=Object.fromEntries(keys.map(k=>[k,+$("feel"+k).value]).filter(pair=>pair[1]));
        if(!Object.keys(answers).length)return message.textContent="Select a rating.";
        if(log(answers))message.textContent="Saved for "+label(date);
      });
    }else if(id==="habits"){
      const mask=p.habits||0;
      box.innerHTML=note("Tap to check off or undo. Streaks end on the selected date.")+habits.map((name,i)=>{
        let count=0;
        while(count<3660&&(personal(day(-count,at(date))).habits&(1<<i)))count++;
        return '<button class="habit" id="habit'+i+'" aria-pressed="'+!!(mask&(1<<i))+'">'+(mask&(1<<i)?"✓ ":"○ ")+name+'<span>'+count+' d</span></button>';
      }).join("");
      habits.forEach((_,i)=>bind("habit"+i,()=>{log({habits:mask^(1<<i)});draw(id)}));
    }else if(id==="lift"){
      const sets=p.sets||[];
      box.innerHTML=panel("STRENGTH LOG",sets.length+" sets",sum(sets.map(x=>x[1]))+" reps · "+(sum(sets.map(x=>x[1]*x[2]))/10).toLocaleString()+" kg lifted")+
      picker("exercise","Exercise",exercises)+field("reps","Repetitions",1,999,pref("reps",10))+field("loadKg","Load in kg",0,1000,pref("kg",0))+
      note("Use zero for bodyweight. Volume counts external load only.")+action("addSet","Log set")+" "+action("restSet","Rest 90s")+
      sets.map(([e,r,k],i)=>line(exercises[e],r+" × "+k/10+" kg "+action("removeSet"+i,"Remove"))).join("");
      $("exercise").value=pref("exercise",0);$("loadKg").step="0.1";$("loadKg").inputMode="decimal";
      bind("addSet",()=>{
        const n=+$("exercise").value,r=number("reps"),kg=number("loadKg");
        if(log({sets:[...sets,[n,r,Math.round(kg*10)]]})){remember("reps",r);remember("kg",kg);remember("exercise",n);draw(id)}
      });
      bind("restSet",()=>startClock("interval",90,0,1,"Rest"));
      sets.forEach((_,i)=>bind("removeSet"+i,()=>{log({sets:sets.filter((_,j)=>j!==i)});draw(id)}));
    }else{
      box.innerHTML=range(14).reverse().map(d=>{
        const x=personal(d);
        return '<h3>'+label(d)+'</h3>'+line("Mood · Energy · Sleep",[x.mood,x.energy,x.quality].map(v=>v||"—").join(" / "))+
          line("Drinks · Sets",(x.water?.length?sum(x.water)+" ml":"—")+" · "+(x.sets?.length||0))+
          note(habits.filter((_,i)=>x.habits&(1<<i)).join(" · ")||"No habits logged");
      }).join("");
    }
  }
  function planner(){
    const dates=range(7,day(6));
    main.innerHTML=note("Plan the next seven days. Recorded minutes use matching Stride sessions. Strength shows set counts.")+
      picker("planDay","Day",dates.map(label))+picker("planType","Session",presets)+field("planMinutes","Minutes",1,1440,30)+
      action("savePlan","Save plan")+dates.map(d=>{
        const plan=personal(d).plan;
        if(!plan)return line(label(d),"Open");
        const [type,min]=plan;
        const actual=Math.floor(sum(records(d,"trip").filter(r=>r.values[0]===type).map(r=>r.values[1]))/60);
        return line(label(d),presets[type]+(type===5?"":type===3?" · "+(personal(d).sets?.length||0)+" sets":type===4?" · "+min+" min":" · "+actual+"/"+min+" min"));
      }).join("");
    const update=()=>{$("planMinutes").closest("label").hidden=[3,5].includes(+$("planType").value)};
    $("planType").onchange=update;
    $("planDay").onchange=()=>{
      const p=personal(dates[+$("planDay").value]).plan;
      $("planType").value=p?.[0]??0;$("planMinutes").value=p?.[1]||30;update();
    };
    $("planDay").onchange();
    bind("savePlan",()=>{
      const type=+$("planType").value,d=dates[+$("planDay").value];
      if(log({plan:[type,[3,5].includes(type)?0:number("planMinutes")]},d)){draw("planner");message.textContent="Plan saved for "+label(d)}
    });
  }
  function pace(){
    main.innerHTML='<div id="paceOutput"></div>'+field("paceDist","Distance ("+db.units+")",0.1,1000,5)+field("paceMin","Finish time in minutes",1,1440,30)+
      '<div class="shortcuts">'+[5,10,21.0975,42.195].map((d,i)=>action("race"+i,["5K","10K","Half","Full"][i])).join("")+'</div>'+action("calcPace","Calculate splits")+'<div id="splitList"></div>';
    $("paceDist").step="any";$("paceDist").inputMode="decimal";
    function calc(){
      const d=number("paceDist"),s=number("paceMin")*60;
      $("paceOutput").innerHTML=panel("TARGET PACE",elapsedText(Math.round(s/d)).replace(/^00:/,"")+" / "+db.units,(d*3600/s).toFixed(2)+" "+db.units+"/h");
      const step=Math.max(1,Math.ceil(d/50));
      let html="";
      for(let i=step;i<d;i+=step)html+=line(i+" "+db.units,elapsedText(Math.round(i*s/d)));
      $("splitList").innerHTML=html+line("Finish",elapsedText(s));
    }
    bind("calcPace",calc);
    [5,10,21.0975,42.195].forEach((d,i)=>bind("race"+i,()=>{$("paceDist").value=(d/(db.units==="mi"?1.609344:1)).toFixed(4);calc()}));
    calc();
  }
  function bedtime(){
    main.innerHTML='<div id="bedOut"></div><label>Wake time<input type="time" id="wakeTime" value="07:00"></label>'+
    field("windDelay","Wind-down minutes",0,180,pref("wind",30))+action("windOn","Set daily reminder")+" "+action("windOff","Turn off")+
    note("Uses your sleep goal in Sleep. This is a reminder, not a wake-up alarm.");
    $("wakeTime").value=pref("wake","07:00");
    function calc(){
      if(!$("wakeTime").value)throw Error("Select a wake time.");
      const [h,m]=$("wakeTime").value.split(":").map(Number),delay=number("windDelay");
      const bedtime=(1440+60*h+m-Math.round((db.sleepGoal||8)*60))%1440;
      const wind=(bedtime+1440-delay)%1440;
      $("bedOut").innerHTML=panel("WIND DOWN AT",clockText(wind),"Bedtime "+clockText(bedtime)+" · "+durationText((db.sleepGoal||8)*60)+" sleep goal");
      remember("wake",$("wakeTime").value);remember("wind",delay);return wind;
    }
    $("wakeTime").onchange=$("windDelay").onchange=()=>{try{calc()}catch(e){message.textContent=e.message}};
    for(const enabled of [true,false])bind(enabled?"windOn":"windOff",async()=>{
      const minutes=enabled?calc():0;
      await nativeCall("notice",{key:"wind",enabled,minutes});
      remember("windState",enabled?clockText(minutes):"Off");
      message.textContent="Daily reminder · "+pref("windState","Off");
    });
    calc();message.textContent="Daily reminder · "+pref("windState","Off");
  }
  const totalTime=t=>t.work*t.rounds+t.rest*(t.rounds-(t.kind==="breath"?0:1));
  function phase(t,now=Date.now()){
    const passed=Math.max(0,Math.floor(((t.paused||now)-t.start)/1000)),cycle=t.work+t.rest;
    if(passed>=totalTime(t))return {name:"Complete",left:0,round:t.rounds};
    const offset=passed%cycle,rest=offset>=t.work;
    return {name:rest?t.kind==="breath"?"Exhale":"Rest":t.label,left:(rest?cycle:t.work)-offset,round:1+Math.floor(passed/cycle)};
  }
  function cueTimer(){
    const t=timer;
    const enabled=!!t&&!t.paused&&t.kind!=="breath"&&t.alert;
    if(enabled||t?.alert)nativeCall("notice",{key:"timer",enabled,fire:t?t.start/1000+totalTime(t):0}).catch(()=>{if(timer===t)message.textContent="Timer running. Enable iPhone notifications for a finish alert."});
  }
  function stopClock(){
    if(timer?.alert)nativeCall("notice",{key:"timer",enabled:false}).catch(()=>{});
    timer=null;lastPhase="";clearInterval(clock);clock=null;$("runningTool").hidden=true;
    nativeStorage.removeItem("stride-tools-clock");
  }
  function tick(){
    if(!timer)return;
    const p=phase(timer),visible=dialog.open&&screen===timer.kind&&$("clockFace");
    const text=(timer.paused?"Paused":p.name)+" · "+elapsedText(p.left);
    $("runningTool").hidden=dialog.open||!p.left;
    $("runningTool").textContent=text;
    if(visible){
      $("clockFace").textContent=elapsedText(p.left);
      $("phase").textContent=(timer.paused?"Paused":p.name)+" · "+p.round+" / "+timer.rounds;
      $("orb").style.transitionDuration=(p.name==="Inhale"?timer.work:timer.rest)+"s";
      $("orb").classList.toggle("expand",p.name==="Inhale"&&!timer.paused);
    }
    const key=p.name+p.round;
    if(key!==lastPhase&&lastPhase&&!timer.paused&&!document.hidden&&timer.kind!=="breath")nativeCall("cue").catch(()=>{});
    lastPhase=key;
    if(!p.left){
      const name=timer.label;
      timer.alert=false;stopClock();
      if(visible){draw(screen);message.textContent=name+" complete."}
      else statusMsg(name+" complete.");
    }
  }
  function startClock(kind,work,rest,rounds,label){
    if(timer&&!confirm("Replace the active timer?"))return;
    stopClock();
    timer={kind,work,rest,rounds,label,start:Date.now(),paused:0,alert:kind!=="breath"&&($("timerNotice")?.checked??true)};
    remember("clock",JSON.stringify(timer));draw(kind);cueTimer();clock=setInterval(tick,250);
  }
  function timerView(id){
    if(timer?.kind===id){
      main.innerHTML='<div class="toolHero clockHero"><span id="phase"></span><div id="orb"></div><b id="clockFace"></b></div>'+
        action("holdClock",timer.paused?"Resume":"Pause")+" "+action("endClock","End timer")+note("The timer continues when you close this panel. Keep Stride visible for interval cues.");
      bind("holdClock",()=>{
        if(timer.paused){timer.start+=Date.now()-timer.paused;timer.paused=0}else timer.paused=Date.now();
        remember("clock",JSON.stringify(timer));cueTimer();draw(id);
      });
      bind("endClock",()=>{stopClock();draw(id)});tick();return;
    }
    const interval=id==="interval",breath=id==="breath";
    main.innerHTML=(timer?action("activeClock","Return to active timer"):"")+
      (interval?field("workSec","Work seconds",1,3600,30)+field("restSec","Rest seconds",0,3600,15)+field("rounds","Rounds",1,100,8)+
        '<div class="shortcuts">'+action("quick20","20 / 10 × 8")+action("quick60","60 / 60 × 5")+'</div>':
        breath?picker("rhythm","Rhythm",["4s in · 4s out","4s in · 6s out","3s in · 3s out"])+field("rounds","Breaths",1,60,6)+note("Follow the circle at a comfortable pace. Stop if uncomfortable."):
        field("napTime","Rest minutes",1,180,20)+note("Optional notification only. Focus or silent settings may suppress it."))+
      (breath?"":'<label>Notify at finish<input type="checkbox" id="timerNotice" checked></label>')+action("beginClock","Start timer");
    if(timer)bind("activeClock",()=>draw(timer.kind));
    if(interval)for(const [i,w,r,n] of [[20,20,10,8],[60,60,60,5]])bind("quick"+i,()=>{$("workSec").value=w;$("restSec").value=r;$("rounds").value=n});
    bind("beginClock",()=>{
      if(interval)return startClock(id,number("workSec"),number("restSec"),number("rounds"),"Work");
      if(!breath)return startClock(id,number("napTime")*60,0,1,"Nap");
      const [a,b]=[[4,4],[4,6],[3,3]][+$("rhythm").value];
      startClock(id,a,b,number("rounds"),"Inhale");
    });
  }
  function analysis(id){
    const dates=range(28),known=Object.keys(db.days).filter(d=>d<=date).sort();
    const step=d=>totals(d)?.[0],sleep=d=>sleepData(d).total;
    const km=v=>(v/(db.units==="km"?1000:1609.344)).toFixed(2)+" "+db.units;
    const avg=(days,fn,fmt=v=>Math.round(v).toLocaleString())=>{
      const values=days.map(fn).filter(Number.isFinite);
      return values.length?fmt(mean(values))+" · "+values.length+"d":"—";
    };
    main.innerHTML='<label>Through<input id="endDay" type="date" min="2000-01-01" max="'+day()+'" value="'+date+'"></label><div id="analytics"></div>';
    $("endDay").onchange=e=>{if(e.target.value&&e.target.checkValidity()){date=e.target.value;draw(id)}};
    const box=$("analytics");
    if(id==="records"){
      const recordsFor=(title,fn,format)=>{
        let best;
        for(const d of known){const n=fn(d);if(Number.isFinite(n)&&(!best||n>best.n))best={n,d}}
        return line(title,best?format(best.n)+" · "+best.d:"—");
      };
      const trips=(d,i)=>records(d,"trip").filter(r=>r.values[0]===i&&r.values[2]>0).map(r=>r.values[2]);
      box.innerHTML=note("Best recorded values through this date. Distances are estimates.")+
        recordsFor("Daily steps",step,n=>n.toLocaleString())+recordsFor("Daily distance",d=>totals(d)?.[1],km)+
        recordsFor("Busiest hour",d=>Math.max(...records(d,"hour").map(r=>r.values[0])),n=>n.toLocaleString()+" steps")+
        presets.slice(0,3).map((s,i)=>recordsFor("Longest "+s.toLowerCase(),d=>Math.max(...trips(d,i)),km)).join("")+
        recordsFor("Most reps",d=>personal(d).sets?.length?sum(personal(d).sets.map(s=>s[1])):null,n=>n);
    }else if(id==="compare"){
      box.innerHTML=picker("windowSize","Period",["7 days","14 days","30 days"])+'<div id="periodResults"></div>';
      const compare=()=>{
        const n=[7,14,30][+$("windowSize").value];
        $("periodResults").innerHTML=[date,day(-n,at(date))].map(end=>{
          const a=range(n,end);
          return '<h3>'+label(a[0])+" – "+label(end)+'</h3>'+line("Steps",avg(a,step))+line("Distance",avg(a,d=>totals(d)?.[1],km))+
            line("Sleep",avg(a,sleep,x=>durationText(Math.round(x))))+line("Morning pulse",avg(a,morningPulse,x=>Math.round(x)+" bpm"))+
            line("Energy rating",avg(a,d=>personal(d).energy,x=>x.toFixed(1)+"/5"))+
            line("Workouts",sum(a.map(d=>records(d,"trip").length)));
        }).join("")+note("Daily averages show how many dates contributed. Workouts are counts.");
      };$("windowSize").onchange=compare;compare();
    }else if(id==="rhythm"){
      const hrs=Array.from({length:24},()=>[]);
      for(const d of dates)for(const r of records(d,"hour"))hrs[Math.floor(r.t/3600)]?.push(r.values[0]);
      const ranked=hrs.map((a,h)=>({n:a.length,h,m:mean(a)})).filter(o=>o.n).sort((a,b)=>b.m-a.m);
      box.innerHTML=ranked.length?panel("BUSIEST HOUR · 28 DAYS",pad(ranked[0].h)+":00",Math.round(ranked[0].m)+" average steps")+
        ranked.map(o=>line(pad(o.h)+":00 · "+o.n+" days",Math.round(o.m)+" steps")+meter(o.m,Math.max(1,ranked[0].m))).join(""):note("Sync hourly steps to compare times of day.");
    }else if(id==="tags"){
      box.innerHTML='<label>Journal tag<input type="search" id="tagInput" value="#Walk" maxlength="40"></label><div id="tagOut"></div>';
      const update=()=>{
        const term=$("tagInput").value.trim().toLowerCase();
        const logged=dates.filter(d=>db.days[d]?.note?.trim());
        $("tagOut").innerHTML=term?[true,false].map(match=>{
          const a=logged.filter(d=>db.days[d].note.toLowerCase().includes(term)===match);
          return "<h3>"+(match?"Matching":"Other")+" entries · "+a.length+"</h3>"+line("Mean steps",avg(a,step))+line("Mean sleep",avg(a,sleep,v=>durationText(Math.round(v))))+line("Mean mood",avg(a,d=>personal(d).mood,v=>v.toFixed(1)+"/5"));
        }).join("")+note("Journal dates in the last 28 days. Differences don’t establish cause."):"";
      };$("tagInput").oninput=update;update();
    }else if(id==="sleepstudy"){
      const starts=[],ends=[];
      for(const d of dates){
        const b=sleepData(d).blocks.filter(x=>[1,2,3].includes(x.type));if(!b.length)continue;
        starts.push(b[0].t<720?b[0].t+1440:b[0].t);
        ends.push(b.at(-1).end);
      }
      const time=n=>clockText(Math.round(n)%1440);
      const spread=a=>durationText(Math.max(...a)-Math.min(...a));
      box.innerHTML=starts.length?panel("SLEEP TIMING · 28 DAYS",time(midpoint(starts)),starts.length+" nights · median first sleep")+
        line("Median last sleep end",time(midpoint(ends)))+line("Bedtime range",spread(starts))+line("End time range",spread(ends))+
        line("Weekday mean",avg(dates.filter(d=>![0,6].includes(at(d).getDay())),sleep,v=>durationText(Math.round(v))))+
        line("Weekend mean",avg(dates.filter(d=>[0,6].includes(at(d).getDay())),sleep,v=>durationText(Math.round(v))))+
        note("Timing uses recorded stages. Daytime sleep or incomplete nights can skew the range."):note("This view needs sleep stages with start and end times.");
    }else if(id==="challenge"){
      const n=Number(pref("challenge",50000)),a=dates.slice(-7).map(step).filter(Number.isFinite),total=sum(a);
      box.innerHTML=panel("ROLLING 7 DAYS",total.toLocaleString()+" steps",a.length+" recorded days · "+(total>=n?"Target reached":(n-total).toLocaleString()+" left"))+
        meter(total,n)+field("targetSteps","Step challenge",1,1000000,n)+action("setChallenge","Set challenge")+
        note("A rolling target for the seven days ending on the selected date. Your daily band goal stays unchanged.");
      bind("setChallenge",()=>{remember("challenge",number("targetSteps"));draw(id)});
    }else if(id==="progress"){
      box.innerHTML=note("Consecutive recorded days meeting your current targets. Missing days break the streak.")+
        [["Steps",d=>step(d)>=db.goal],["Sleep",d=>sleep(d)>=(db.sleepGoal||8)*60],["Water",d=>sum(personal(d).water||[])>=+pref("water",2000)],["Journal",d=>!!db.days[d]?.note?.trim()],["Training",d=>records(d,"trip").length||personal(d).sets?.length]].map(([name,fn])=>{
          let best=0,current=0,prev="";
          for(const d of known){current=fn(d)?(prev===day(-1,at(d))?current+1:1):0;best=Math.max(best,current);prev=d}
          return line(name,(prev===date?current:0)+" now · "+best+" best");
        }).join("");
    }else if(id==="load"){
      const all=dates.flatMap(d=>records(d,"trip"));
      box.innerHTML=panel("28 DAYS · STRIDE",all.length+" sessions",durationText(Math.round(sum(all.map(x=>x.values[1]))/60))+" active time")+
      presets.slice(0,3).map((s,i)=>{
        const a=all.filter(x=>x.values[0]===i);
        return line(s+" · "+a.length,durationText(Math.round(sum(a.map(x=>x.values[1]))/60))+" · "+km(sum(a.map(x=>x.values[2]))));
      }).join("")+line("Strength",sum(dates.map(d=>personal(d).sets?.length||0))+" sets")+note("Distances include recorded GPS sessions. Timer-only sessions add time.");
    }else{
      box.innerHTML=note("Recorded days in the last four weeks. Coverage measures availability, not accuracy.")+
        [["Steps",d=>step(d)!=null],["Heart rate",d=>records(d,"pulse").length],["Sleep",sleep],["Sleep stages",d=>sleepData(d).blocks.length],["Oxygen",d=>records(d,"oxygen").length],["HRV",d=>records(d,"hrv").length],["Journal",d=>db.days[d]?.note],["Check-in",d=>personal(d).mood||personal(d).quality||personal(d).energy]].map(([name,fn])=>{
          const n=dates.filter(fn).length;return line(name,n+" / 28")+meter(n,28);
        }).join("")+note("Last successful sync · "+(db.last?new Date(db.last).toLocaleString():"None"));
    }
  }
  document.querySelectorAll("[data-tool]").forEach(b=>b.onclick=()=>open(b.dataset.tool));
  $("toolClose").onclick=()=>dialog.close();$("toolBack").onclick=()=>draw("all");
  dialog.onclose=()=>{document.body.classList.remove("toolOpen");main.replaceChildren();if(timer)tick()};
  $("runningTool").onclick=()=>{if(timer)open(timer.kind)};
  const draft=pref("clock","");
  if(draft){
    try{timer=JSON.parse(draft);clock=setInterval(tick,250);tick()}catch{stopClock()}
  }
  function clear(){
    stopClock();
    nativeCall("notice",{key:"wind",enabled:false}).catch(()=>{});
    for(const k of Object.keys(nativeStorage))if(k.startsWith("stride-tools-"))nativeStorage.removeItem(k);
    if(dialog.open)dialog.close();
  }
  return {open,clear,validate,csv,phase,titles};
})();
