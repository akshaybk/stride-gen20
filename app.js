"use strict";
const $ = (id) => document.getElementById(id),
  pad = (x) => String(x).padStart(2, "0");
function day(offset = 0, base = new Date()) {
  base.setDate(base.getDate() + offset);
  return [
    base.getFullYear(),
    pad(base.getMonth() + 1),
    pad(base.getDate()),
  ].join("-");
}
const at = (d) => new Date(d + "T12:00:00"),
  label = (d) =>
    at(d).toLocaleDateString("en", { month: "short", day: "numeric" });
const empty = () => ({ days: {}, goal: 8000, units: "km" });
let db = JSON.parse(nativeStorage.getItem("stride-v1") || "null") || empty(),
  selected = day();
const statusMsg = (text) => ($("status").textContent = text);
function save() {
  try {
    nativeStorage.setItem("stride-v1", JSON.stringify(db));
    vault.changed();
  } catch {
    statusMsg("Storage unavailable. Export your data before closing.");
  }
}
function get(d) {
  return (db.days[d] ??= { rows: {} });
}
let indexed = new Map();
function records(d, kind) {
  if (!indexed.has(d)) {
    const groups = new Map();
    for (const row of Object.values(db.days[d]?.rows || {})) {
      if (!groups.has(row.kind)) groups.set(row.kind, []);
      groups.get(row.kind).push(row);
    }
    for (const list of groups.values()) list.sort((a, b) => a.t - b.t);
    indexed.set(d, groups);
  }
  return indexed.get(d).get(kind) || [];
}
function totals(d) {
  const hours = records(d, "hour"),
    sum = hours.reduce((a, r) => a.map((v, i) => v + r.values[i]), [0, 0, 0]);
  const direct = db.days[d]?.total;
  return direct && direct[0] >= sum[0] ? direct : hours.length ? sum : null;
}
function bars(id, data, left, right) {
  const max = Math.max(1, ...data.map((v) => v ?? 0));
  $(id).innerHTML =
    '<div class="bars">' +
    data
      .map(
        (v, i) =>
          '<i title="' +
          (i + 1) +
          " · " +
          (v ?? "No reading") +
          '" class="' +
          (v == null ? "missing" : v === max ? "top" : "") +
          '" style="--index:' +
          i +
          ";height:" +
          Math.max(3, ((v || 0) / max) * 100) +
          '%"></i>',
      )
      .join("") +
    '</div><div class="axis"><span>' +
    left +
    "</span><span>" +
    right +
    "</span></div>";
}
function show(view) {
  const prev=document.querySelector("nav .on")?.dataset.view;
  if(prev!==view)transitionIn($(view),true);
  if (view === "train") $("weightDay").value = selected;
  if (view === "rest") $("nightDate").value = selected;
  for (const b of document.querySelectorAll("nav button")) {
    const active = b.dataset.view === view;
    b.classList.toggle("on", active);
    b.setAttribute("aria-pressed", String(active));
    if (active)
      b.parentElement.style.setProperty(
        "--tab",
        Array.from(b.parentElement.children).indexOf(b) * 100 + "%",
      );
    $(b.dataset.view).hidden = !active;
  }
  if (view === "settings") {
    $("target").value = db.goal;
    $("units").value = db.units;
  }
  render();
}
function choose(d) {
  if(selected!==d)transitionIn($("snap"));
  selected = d;
  $("note").value = db.days[d]?.note || "";
  show("home");
}
function render() {
  indexed.clear();
  document.body.classList.toggle("measuring", !!measuring);
  document.body.classList.toggle("syncing", busy);
  const today = day(),
    a = totals(selected),
    pct = a ? Math.round((100 * a[0]) / db.goal) : null;
  $("dayTitle").textContent =
    selected === today
      ? "Today"
      : at(selected).toLocaleDateString("en", { weekday: "short" });
  $("dateLabel").textContent = label(selected);
  $("next").disabled = selected >= today;
  $("steps").textContent = a ? a[0].toLocaleString() : "—";
  $("goal").textContent = "of " + db.goal.toLocaleString() + " steps";
  $("pct").textContent = a ? pct + "% of goal" : "No readings";
  $("arc").style.opacity = pct > 0 ? 1 : 0;
  $("arc").setAttribute("stroke-dasharray", Math.min(100, pct || 0) + " 100");
  $("distance").textContent = a
    ? (a[1] / (db.units === "km" ? 1000 : 1609.344)).toFixed(2) + " " + db.units
    : "—";
  $("energy").textContent = a ? Math.round(a[2] / 1000) + " kcal" : "—";
  const hr = records(selected, "pulse"),
    values = hr.map((r) => r.values[0]),
    last = hr[hr.length - 1];
  $("hr").innerHTML = (last ? last.values[0] : "—") + " <small>bpm</small>";
  $("hrHint").textContent = last
    ? "Latest " +
      pad(Math.floor(last.t / 3600)) +
      ":" +
      pad(Math.floor(last.t / 60) % 60) +
      " · Range " +
      Math.min(...values) +
      "–" +
      Math.max(...values) +
      " bpm"
    : "Wear the band snugly and keep still.";
  const lo = Math.min(...values),
    hi = Math.max(...values);
  $("spark").innerHTML =
    values.length > 1
      ? '<svg viewBox="0 0 300 50" preserveAspectRatio="none"><polyline pathLength="1" fill="none" stroke="#e67560" stroke-width="2.5" points="' +
        values
          .map((v, i) =>
            [
              (300 * i) / (values.length - 1),
              46 - (42 * (v - lo)) / Math.max(1, hi - lo),
            ].join(","),
          )
          .join(" ") +
        '"/></svg>'
      : "";
  const hours = records(selected, "hour"),
    counts = Array(24).fill(null);
  for (const r of hours) counts[r.t / 3600] = r.values[0];
  $("active").textContent = hours.length ? hours.length + " / 24 hours" : "";
  if (hours.length) bars("hours", counts, "00:00", "23:00");
  else $("hours").innerHTML = '<div class="empty">No hourly readings</div>';
  const max = Math.max(...counts);
  $("peak").textContent = max
    ? "Peak at " + pad(counts.indexOf(max)) + ":00 · " + max + " steps"
    : "";
  const n = Number($("range").value),
    dates = Array.from({ length: n }, (_, i) => day(i + 1 - n));
  insights(dates);
  $("history").replaceChildren();
  for (const d of Object.keys(db.days).sort().reverse()) {
    const r = db.days[d],
      h = records(d, "pulse"),
      o = records(d, "oxygen"),
      a = totals(d);
    const row = document.createElement("button");
    row.className = "row";
    row.textContent = [
      d,
      a && a[0].toLocaleString() + " steps",
      h.length ? h.length + " pulse readings" : "",
      o.length ? "SpO₂ " + o[o.length - 1].values[0] + "%" : "",
      sleepData(d).total
        ? durationText(sleepData(d).total) + " sleep"
        : records(d, "sleep").length
          ? "Raw sleep"
          : "",
      !a && !h.length && !o.length && Object.keys(r.rows).length
        ? Object.keys(r.rows).length + " readings"
        : "",
      r.note ? "Journal" : "",
      r.manual ? "Daily log" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    row.onclick = () => {
      choose(d);
      window.scrollTo?.(0, 0);
    };
    $("history").append(row);
  }
  if (!$("history").children.length)
    $("history").textContent = "Your history will appear after sync.";
  $("info").textContent =
    (tx ? "Connected" : "Disconnected") +
    (db.battery != null ? " · Last battery " + db.battery + "%" : "");
  $("features").textContent = db.features
    ? "Band reports: " +
      Object.entries(db.features)
        .filter(([, v]) => v)
        .map(
          ([k]) =>
            ({
              heart: "heart rate",
              steps: "steps",
              sleepSettings: "sleep settings",
              oxygen: "SpO₂",
              pressure: "pressure estimates",
              stress: "stress",
              hrv: "HRV",
              alarms: "alarms",
              locate: "find band",
              goalWrite: "step goal",
              moveAlert: "move alerts",
              waterAlert: "water alerts",
              interval: "HR intervals",
              sleepAuto: "automatic sleep analysis",
            })[k],
        )
        .join(", ")
    : "Connect to read capabilities.";
  $("last").textContent = db.last
    ? "Last completed sync " + new Date(db.last).toLocaleString()
    : "No completed sync yet.";
  $("connect").textContent = tx
    ? "Disconnect"
    : window.strideInitial
      ? "Connect GEN 20"
      : "Sync options";
  renderTraining();
  scheduleStatus();
  renderMonth();
  renderStudio();
  paintFocus();
  renderGoals();
  $("setClock").disabled = !ready || busy || !!measuring;
  $("measure").hidden = !window.strideInitial;
  $("measure").textContent = measuring === 4 ? "Stop" : "Measure";
  $("sync").disabled = $("todaySync").disabled = !ready || busy || measuring;
  $("measure").disabled =
    busy ||
    measuring === 6 ||
    (measuring !== 4 && selected !== today) ||
    (!!tx && !ready);
}
for (const b of document.querySelectorAll("nav button"))
  b.onclick = () => {
    show(b.dataset.view);
    if (window.scrollY > 80) $("status").scrollIntoView({ block: "center" });
  };
$("prev").onclick = () => choose(day(-1, at(selected)));
$("next").onclick = () => choose(day(1, at(selected)));
$("dateLabel").onclick = () => choose(day());
$("range").onchange = render;
$("goalEdit").onclick = () => {
  show("settings");
  $("target").focus();
};
$("save").onclick = () => {
  if (!$("target").reportValidity() || !$("target").value)
    return statusMsg("Enter a goal from 100 to 100,000 in hundreds.");
  db.goal = Number($("target").value);
  db.units = $("units").value;
  save();
  show("home");
};
$("saveNote").onclick = () => {
  get(selected).note = $("note").value;
  statusMsg("Note saved for " + label(selected));
  save();
  render();
};
$("erase").onclick = async () => {
  if (tx) return statusMsg("Disconnect before clearing data.");
  if (vault.working()) return statusMsg("Wait for the backup to finish first.");
  if (
    confirm(
      "Permanently clear all Stride readings, notes and preferences in this browser?",
    )
  ) {
    vault.lock();
    try{await vault.forget()}catch(e){return statusMsg(e.message)}
    nativeStorage.removeItem("stride-vault-last");
    window.strideTools?.clear();
    clearRoutes();
    db = empty();
    nativeStorage.removeItem("stride-pins");
    $("findNote").value="";$("matches").replaceChildren();
    nativeStorage.removeItem("stride-v1");
    choose(day());
    statusMsg("Local records cleared.");
  }
};
$("export").onclick = () => {
  const rows = [
    "date,type,seconds_or_index,value_1,value_2,value_3,value_4,value_5",
  ];
  for (const [d, r] of Object.entries(db.days)) {
    if (r.total)
      rows.push(
        [d, "steps_metres_millikcal", "", ...r.total, "", ""].join(","),
      );
    for (const x of Object.values(r.rows))
      rows.push(
        [
          d,
          x.kind,
          x.t,
          ...x.values,
          ...Array(5 - x.values.length).fill(""),
        ].join(","),
      );
    window.strideTools?.csv(rows,d,r.manual);
    if (r.note)
      rows.push(d + ",note,,\"'" + r.note.replaceAll('"', '""') + '",,');
  }
  const link = document.createElement("a");
  link.sourceBlob = new Blob([rows.join("\r\n")], { type: "text/csv" });
  link.download = "stride-" + day() + ".csv";
  nativeShare(link);
};
let pendingClock = null;
function clockDone(message) {
  clearTimeout(timeout);
  pendingClock = null;
  busy = false;
  $("clockStatus").textContent = message;
  statusMsg(message);
  render();
}
$("setClock").onclick = async () => {
  if (!ready || busy || measuring) return;
  if (
    !confirm(
      "Set GEN 20 to this phone’s local date and time (" +
        new Date().toLocaleString() +
        ")? Existing readings will keep their timestamps.",
    )
  )
    return;
  const token = generation;
  pendingClock = new Date();
  busy = true;
  render();
  $("clockStatus").textContent = "Waiting for the band…";
  timeout = setTimeout(
    () => clockDone("No clock acknowledgment. Reconnect before retrying."),
    10000,
  );
  try {
    await write(clockCommand(pendingClock));
  } catch (e) {
    if (token === generation && pendingClock)
      clockDone("Clock write failed. Reconnect and try again.");
  }
};
let device,
  tx,
  ready = false,
  busy = false,
  measuring = false,
  timeout,
  seen = new Set(),
  followToday = false,
  receivedDates = new Set(),
  unknown = new Set(),
  chain = Promise.resolve(),
  generation = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = (short) => "0000" + short + "-0000-1000-8000-00805f9b34fb";
let stage = "Bluetooth",
  legacy = false;
async function write(bytes) {
  const dest = tx;
  if (!dest) throw Error("Band disconnected.");
  stage =
    bytes[0] === 253
      ? "Acknowledging packet"
      : {
          0: "Reading features",
          1: "Requesting history",
          2: "Setting clock",
          6: "Heart rate",
        }[bytes[4]] || "Sending command";
  if (!legacy && typeof dest.writeValueWithoutResponse === "function") {
    try {
      return await dest.writeValueWithoutResponse(bytes.buffer);
    } catch (err) {
      // Only retry the initial read-only query on the older API.
      if (
        bytes[0] !== 223 ||
        bytes[4] !== 0 ||
        typeof dest.writeValue !== "function" ||
        dest !== tx
      )
        throw err;
      legacy = true;
    }
  }
  return dest.writeValue(bytes.buffer);
}
function reset(message) {
  alarmTask = null;
  $("alarmList").replaceChildren();
  $("alarmStatus").textContent = "";
  if (scheduleRequest) {
    scheduleRequest.done?.(false);
    scheduleRequest = null;
    $("autoNotice").textContent = "Disconnected before confirmation.";
  }
  if (pendingClock) {
    pendingClock = null;
    $("clockStatus").textContent = "Disconnected before clock confirmation.";
  }
  if (busy) save();
  generation++;
  clearTimeout(timeout);
  ready = busy = measuring = false;
  finishBackground();
  tx = null;
  const old = device;
  device = null;
  if (old) nativeCall("disconnect").catch(console.error);
  $("connect").disabled = false;
  statusMsg(message);
  render();
}
function fail(e) {
  const detail =
    typeof e === "string"
      ? e
      : e?.message || e?.error?.message || e?.name || e?.code;
  const hint =
    stage === "Device picker"
      ? "Allow Bluefy Bluetooth access and select GEN 20."
      : "Close Podsfine and disconnect other Bluetooth clients before retrying.";
  reset(
    stage +
      " failed. " +
      (detail ? String(detail).slice(0, 160) + " · " : "") +
      hint,
  );
}
function watch() {
  clearTimeout(timeout);
  timeout = setTimeout(
    () => reset(stage + " timed out. Close Podsfine and reconnect."),
    32000,
  );
}
async function sync(today = false) {
  if (!ready || busy || measuring) return;
  busy = true;
  seen.clear();
  followToday = !today;
  receivedDates.clear();
  unknown.clear();
  statusMsg("Syncing… Keep this screen open.");
  watch();
  render();
  await write(command(1, today ? 1 : 0, 1));
}
async function measure(key = 4) {
  if (!ready) return statusMsg("Connect your GEN 20 before measuring.");
  if (busy) return;
  const start = !measuring;
  key = measuring || key;
  measuring = start ? key : false;
  clearTimeout(timeout);
  render();
  statusMsg(
    start
      ? "Measuring for up to 45 seconds. Hold still."
      : "Measurement stopped.",
  );
  if (start)
    timeout = setTimeout(() => {
      if (measuring) measure().catch(fail);
    }, 45000);
  await write(command(6, key, start ? 1 : 0));
}
async function receive(f, token) {
  if (token !== generation) return;
  if (f.ack) {
    if (f.g === 2 && f.k === 16) {
      if (alarmTask?.writing)
        endAlarms(
          f.status === 0
            ? "Band acknowledged. Reload to verify."
            : "Band declined alarm update.",
        );
      return;
    }
    if (f.g === 6 && f.k === 8) {
      if (f.status && alarmTask && !alarmTask.writing)
        endAlarms("Band declined alarm request.");
      return;
    }
    if (f.g === 6 && f.k === 0) {
      $("autoNotice").textContent =
        f.status === 0 ? "Band acknowledged Find." : "Find was not confirmed.";
      return;
    }
    if (f.g === 2 && Object.hasOwn(controls, f.k)) {
      if (scheduleRequest?.key === f.k)
        finishSchedule(
          f.status === 0
            ? "Band acknowledged the request. Check readings after your next sync."
            : "Band did not accept this schedule.",
          f.status === 0,
        );
      return;
    }
    if (f.g === 2 && f.k === 8) {
      if (pendingClock)
        clockDone(
          f.status === 0
            ? "Band acknowledged phone time · " + pendingClock.toLocaleString()
            : "Clock update not confirmed.",
        );
      return;
    }
    if (f.status)
      throw Error("Band declined the command. Reconnect and try again.");
    return;
  }
  if (f.v !== 4)
    throw Error("Unexpected protocol version. This app supports GEN 20 v4.");
  if (f.total) get(day()).total = f.total;
  if (f.live || f.liveOxygen) {
    const now = f.arrival || new Date(),
      t = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    f.rows.push({
      kind: f.live ? "pulse" : "oxygen",
      day: day(0, now),
      source: "phone",
      t,
      values: [f.live || f.liveOxygen],
    });
  }
  if (f.rows[0]?.kind === "stage") {
    const bucket = get(f.rows[0].day);
    for (const k of Object.keys(bucket.rows))
      if (k.startsWith("stage-")) delete bucket.rows[k];
  }
  for (const row of f.rows) {
    const id = row.kind + "-" + row.t;
    seen.add(row.day + "/" + id);
    const old = db.days[row.day]?.rows[id];
    if (
      !row.source &&
      row.kind === "pulse" &&
      db.corrections?.[pulseKey(row)]
    ) {
      receivedDates.add(row.day);
      continue;
    }
    if (!old?.original && (old?.source !== "phone" || row.source === "phone"))
      get(row.day).rows[id] = row;
    receivedDates.add(row.day);
  }
  if (f.total) receivedDates.add(day());
  if (
    busy &&
    (f.skipped ||
      ([3, 4].includes(f.g) && !f.rows.length && !f.total && f.k !== 24))
  )
    unknown.add(f.g + "/" + f.k);
  if (f.total) seen.add(day() + "/total");
  if (f.rows.length || f.total) {
    indexed.clear();
    if (!busy) {
      save();
      render();
    }
  }
  await write(command(f.g, f.k, 0, f.v, 253));
  if (token !== generation) return;
  if (f.g === 6 && f.k === 8) {
    drawAlarms(f.alarms);
    return;
  }
  if (f.features && !ready) {
    ready = true;
    db.features = f.features;
    save();
    clearTimeout(timeout);
    await sleep(500);
    if (token === generation) await sync();
  } else if (
    f.g === 1 &&
    f.k === 3 &&
    busy &&
    !alarmTask &&
    !scheduleRequest &&
    !pendingClock
  ) {
    if (followToday) {
      followToday = false;
      statusMsg("History checked · Refreshing today…");
      watch();
      await sleep(120);
      if (token === generation) await write(command(1, 1, 1));
      return;
    }
    busy = false;
    clearTimeout(timeout);
    db.last = Date.now();
    checkMilestones();
    const days = [...receivedDates].sort();
    db.report =
      (seen.size
        ? seen.size +
          (seen.size === 1
            ? " unique record received"
            : " unique records received") +
          (days.length === 1
            ? " for " + days[0]
            : days.length
              ? " across " + days.length + " dates"
              : "") +
          "."
        : "No records returned. Earlier Podsfine readings may require import.") +
      (unknown.size
        ? " Empty or unrecognized packets: " + [...unknown].join(", ")
        : "");
    statusMsg("Sync complete · " + db.report);
    save();
    finishBackground();
    render();
  } else if (busy && !alarmTask && !scheduleRequest && !pendingClock) watch();
  if (f.liveOxygen) statusMsg("Latest SpO₂ estimate · " + f.liveOxygen + "%");
  if (f.live)
    statusMsg(
      "Latest reading: " +
        f.live +
        " bpm · " +
        (measuring ? "Measuring…" : "Saved"),
    );
}
async function connect() {
  if (tx) {
    if (measuring) await measure();
    return reset("Disconnected. Your saved readings are still available.");
  }
  $("connect").disabled = true;
  statusMsg("Looking for GEN 20…");
  const token = ++generation;
  stage = "Connecting to GEN 20";
  legacy = false;
  watch();
  device = {};
  delete db.battery;
  const feed = stream((f) => {
    f.arrival = new Date();
    chain = chain
      .then(() => receive(f, token))
      .catch((e) => {
        if (token === generation) fail(e);
      });
  });
  device.feed = feed;
  await nativeCall("connect");
  if(token !== generation) return;
  window.strideInitial.known = true;
  tx = { writeValueWithoutResponse: bytes => nativeCall("write", {bytes:btoa(String.fromCharCode(...new Uint8Array(bytes)))}) };
  await sleep(1000);
  if (token !== generation) return;
  $("connect").disabled = false;
  render();
  statusMsg("Checking band features…");
  watch();
  await write(command(0, 0, 0, 0));
  if (!ready && token === generation) stage = "Waiting for feature reply";
}
$("connect").onclick = () => { manualStop = !!tx; connect().catch(fail); };
$("sync").onclick = () => sync().catch(fail);
$("todaySync").onclick = () => sync(true).catch(fail);
$("measure").onclick = () => measure().catch(fail);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && busy) save();
});
window.addEventListener("pagehide", () => {
  if (measuring) write(command(6, measuring, 0)).catch(() => {});
  if (device) reset("Disconnected.");
});
setupStudio();
setupTraining();
setupInsights();
setupMonitoring();
vault.setup();
choose(selected);
statusMsg(
  window.strideInitial
    ? "Connect your band to sync readings."
    : "Use Sync options to bring in readings from Bluefy.",
);

function setupStudio(){
  const names=["Steps","Sleep","Pulse","Distance","Energy","SpO₂","HRV"];
  names.forEach((name,i)=>{
    const b=document.createElement("button");
    b.textContent=name;
    b.onclick=()=>{
      const pins=readPins();
      if(!pins.includes(i)&&pins.length>=3){$("pinStatus").textContent="Unpin a reading to add another.";return}
      if(pins.includes(i)&&pins.length===1){$("pinStatus").textContent="Keep at least one reading.";return}
      nativeStorage.setItem("stride-pins",JSON.stringify(pins.includes(i)?pins.filter(n=>n!==i):pins.concat(i)));
      $("pinStatus").textContent="Saved on this iPhone.";
      renderStudio();
    };
    $("pinChoices").append(b);
  });
  for(const tag of ["Walk","Training","Travel","Rest","LateNight"]){
    const b=document.createElement("button");
    b.textContent="#"+tag;
    b.onclick=()=>{
      const note=$("note"),words=note.value.split(/\s+/);
      const next=words.includes(b.textContent)?note.value.replace(new RegExp("(^|\\s)"+b.textContent+"(?=\\s|$)"),"").trim():(note.value+" "+b.textContent).trim();
      if(next.length<=500)note.value=next;
      note.focus();
    };
    $("tags").append(b);
  }
  $("note").maxLength=500;
  $("findNote").oninput=()=>searchJournal();
  $("journalSearch").ontoggle=()=>searchJournal();
  $("moreNotes").onclick=()=>searchJournal($("matches").children.length+10);
  $("shareWeek").onclick=()=>shareActivity().catch(e=>alert(e.message));
}
function readPins(){return JSON.parse(nativeStorage.getItem("stride-pins")||"[1,2,3]")}
function searchJournal(limit=10){
  const query=$("findNote").value.trim().toLowerCase();
  const dates=Object.keys(db.days).filter(d=>db.days[d].note?.toLowerCase().includes(query)).sort().reverse();
  const list=$("matches");list.replaceChildren();
  for(const date of dates.slice(0,limit)){
    const b=document.createElement("button");
    b.textContent=date+" · "+db.days[date].note;
    b.onclick=()=>{choose(date);$("note").closest("article").scrollIntoView({block:"center"})};
    list.append(b);
  }
  if(!dates.length)list.textContent="No matching entries.";
  $("moreNotes").hidden=dates.length<=limit;
}
function weekReview(offset=0){
  const dates=Array.from({length:7},(_,i)=>day(i-6+offset,at(selected)));
  const steps=dates.map(d=>totals(d)?.[0]??null);
  const samples=steps.filter(n=>n!=null);
  const sleep=dates.map(d=>sleepData(d).total).filter(Boolean);
  const total=samples.reduce((a,b)=>a+b,0);
  return {dates,steps,count:samples.length,total,average:mean(samples),hits:samples.filter(n=>n>=db.goal).length,nights:sleep.length,rest:mean(sleep)};
}
function renderStudio(){
  if(!$("trends").hidden && $("journalSearch").open)searchJournal();
  if($("home").hidden)return;
  const a=totals(selected),s=sleepData(selected),pins=readPins();
  const last=k=>records(selected,k).at(-1)?.values[0];
  const values=[a?.[0].toLocaleString(),s.total?durationText(s.total):null,last("pulse"),a?(a[1]/(db.units==="km"?1000:1609.344)).toFixed(1):null,a?Math.round(a[2]/1000):null,last("oxygen"),last("hrv")];
  const units=["steps","asleep","bpm",db.units,"kcal","%","ms"];
  const options=Array.from($("pinChoices").children);
  options.forEach((b,i)=>b.setAttribute("aria-pressed",String(pins.includes(i))));
  const stamp=JSON.stringify([selected,pins,values]);
  const refreshPins=$("snap").dataset.stamp!==stamp;
  $("snap").dataset.stamp=stamp;
  if(refreshPins)$("snap").replaceChildren();
  if(refreshPins)for(const i of pins){
    const b=document.createElement("button"),v=document.createElement("b"),u=document.createElement("span");
    b.className="pin pin"+i;v.textContent=values[i]??"—";u.textContent=values[i]==null?"No data":units[i];
    b.append(options[i].textContent,v,u);
    b.onclick=()=>{
      if(i===1){show("rest");$("rest").scrollIntoView();return}
      const target=i===2?"hr":i>4?"metrics":"steps";
      $(target).closest("article").scrollIntoView({block:"center"});
    };
    $("snap").append(b);
  }
  $("remaining").textContent=a?(a[0]>=db.goal?"Goal reached · "+(a[0]-db.goal).toLocaleString()+" extra steps":(db.goal-a[0]).toLocaleString()+" steps to goal"):"Sync your band to see progress";
  const w=weekReview(),prev=weekReview(-7);
  const weekStamp=JSON.stringify([w,prev,db.goal]);
  if($("weekChart").dataset.stamp===weekStamp)return;
  $("weekChart").dataset.stamp=weekStamp;
  $("reportDates").textContent=label(w.dates[0])+" – "+label(selected);
  $("shareWeek").disabled=!w.count;
  $("weekChart").replaceChildren();
  const max=Math.max(db.goal,...w.steps);
  w.dates.forEach((d,i)=>{
    const b=document.createElement("button"),v=document.createElement("i"),n=w.steps[i];
    v.style.height=(n==null?2:Math.max(4,n/max*66))+"px";
    v.className=n==null?"gap":n>=db.goal?"hit":"";
    b.append(v,at(d).toLocaleDateString("en",{weekday:"short"}));
    b.setAttribute("aria-label",label(d)+" · "+(n==null?"No data":n+" steps"));
    b.onclick=()=>{choose(d);$("dayTitle").scrollIntoView()};
    $("weekChart").append(b);
  });
  $("weekStats").replaceChildren();
  for(const [key,val] of [["Total steps",w.count?w.total.toLocaleString():"—"],["Goals met",w.count?w.hits+" / "+w.count:"—"],["Mean sleep",w.nights?durationText(Math.round(w.rest)):"—"]]){
    const cell=document.createElement("div"),strong=document.createElement("b");
    strong.textContent=val;cell.append(strong,key);$("weekStats").append(cell);
  }
  const change=(a,b,unit)=>{const diff=Math.round(a-b);return (diff>0?"+":"")+diff.toLocaleString()+" "+unit};
  const delta=[];
  if(Math.min(w.count,prev.count)>=3)delta.push(change(w.average,prev.average,"steps/day"));
  if(Math.min(w.nights,prev.nights)>=3)delta.push(change(w.rest,prev.rest,"min/night"));
  $("weekDelta").textContent=delta.length?delta.join(" · "):"Record at least three days in each week to compare averages.";
}
async function shareActivity(){
  const w=weekReview();
  if(!w.count)return;
  const canvas=document.createElement("canvas");
  canvas.width=1080;canvas.height=1350;
  const c=canvas.getContext("2d"),lime="#d1fa77",pale="#b0cdc0";
  const bg=c.createLinearGradient(0,0,1080,1350);
  bg.addColorStop(0,"#205646");bg.addColorStop(1,"#071d1a");c.fillStyle=bg;c.fillRect(0,0,1080,1350);
  function textAt(str,x,y,size,color="#fff"){
    c.font="bold "+size+"px -apple-system, sans-serif";c.fillStyle=color;c.fillText(str,x,y,910);
  }
  textAt("Stride",80,138,76,lime);textAt("WEEK IN REVIEW",80,260,36,pale);
  textAt($("reportDates").textContent,80,350,66);
  textAt(w.total.toLocaleString(),75,550,158,lime);textAt("steps across "+w.count+" recorded days",80,622,44);
  const max=Math.max(db.goal,...w.steps);
  w.steps.forEach((n,i)=>{
    const height=n==null?4:Math.max(10,n/max*338),x=86+i*132;
    c.fillStyle=n==null?"#56766a":n>=db.goal?lime:"#73c7ad";
    c.fillRect(x,1040-height,88,height);
    textAt(at(w.dates[i]).toLocaleDateString("en",{weekday:"short"}),x,1098,32,pale);
  });
  textAt("Daily goal reached on "+w.hits+" of "+w.count+" recorded days",80,1250,37);
  await nativeCall("card",{png:canvas.toDataURL("image/png").split(",")[1]});
}
