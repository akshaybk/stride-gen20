const durationText = (m) =>
  m == null ? "—" : Math.floor(m / 60) + "h " + Math.round(m % 60) + "m";
const clockText = (m) =>
  pad(Math.floor(m / 60) % 24) + ":" + pad(Math.floor(m % 60));
const phaseNames = [
  "Unclassified",
  "Light",
  "Deep",
  "REM",
  "Nap",
  "Awake",
  "Short nap",
];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
function sleepData(d) {
  const phases = records(d, "stage"),
    summary = records(d, "night"),
    stats = records(d, "sleepStats")[0];
  const minutes = Array(7).fill(null),
    blocks = [],
    used = new Set();
  let conflict = false;
  for (const {
    t,
    values: [end, mode],
  } of phases) {
    if (mode === 10000) continue;
    const length = (end - t + 1440) % 1440;
    if (!length || length > 1200) continue;
    for (let j = 0; j < length; j++) {
      const key = (t + j) % 1440;
      if (used.has(key)) conflict = true;
      used.add(key);
    }
    const type = mode >= 1 && mode <= 6 ? mode : 0;
    minutes[type] += length;
    blocks.push({ type, length, t, end });
  }
  if (conflict || !blocks.length) {
    minutes.fill(null);
    blocks.length = 0;
    if (stats) {
      [minutes[1], minutes[2], minutes[3], minutes[5]] = stats.values;
    } else
      for (const {
        values: [, deep, light, awake],
      } of summary) {
        minutes[1] += light;
        minutes[2] += deep;
        minutes[5] += awake;
      }
  }
  // Rotate a clock-sorted sequence at its longest unobserved gap.
  if (blocks.length > 1) {
    const gaps = blocks.map(
      (b, i) =>
        (b.t - blocks[(i + blocks.length - 1) % blocks.length].end + 1440) %
        1440,
    );
    blocks.push(...blocks.splice(0, gaps.indexOf(Math.max(...gaps))));
  }
  const total = minutes[1] + minutes[2] + minutes[3];
  const raw = records(d, "sleep").length;
  return {
    minutes,
    blocks,
    total: total > 0 && total <= 1440 ? total : null,
    raw,
    conflict,
  };
}
const metrics = {
  pulse: ["Heart rate", "bpm"],
  oxygen: ["Oxygen", "%"],
  hrv: ["HRV", "ms"],
  stress: ["Stress", "index"],
  temperature: ["Temperature", "°C"],
  bp: ["Pressure", "band estimate"],
};
function sleepView() {
  renderGoals();
  const d = $("nightDate").value || selected,
    s = sleepData(d);
  renderRecovery(d,s);
  $("duration").textContent = durationText(s.total);
  $("timeline").replaceChildren();
  $("legend").replaceChildren();
  const seq = s.blocks.length
    ? s.blocks
    : s.minutes
        .map((length, type) => ({ type, length }))
        .filter((x) => x.length);
  for (const b of seq) {
    const part = document.createElement("i");
    part.className = "phase p" + b.type;
    part.style.flexGrow = b.length;
    part.title = phaseNames[b.type] + " · " + durationText(b.length);
    $("timeline").append(part);
  }
  if (!seq.length)
    $("legend").textContent = s.conflict
      ? "Overlapping records. Sleep total withheld."
      : s.raw
        ? "Only raw sleep records received. Duration unavailable."
        : "No sleep data for this date. Check History for earlier nights or import an export.";
  else {
    const start = s.blocks[0],
      last = s.blocks.at(-1);
    if (start)
      $("legend").textContent =
        clockText(start.t) +
        " – " +
        clockText(last.end) +
        " · Recorded segments";
    s.minutes.forEach((m, i) => {
      if (m == null) return;
      const item = document.createElement("div");
      item.className = "phaseRow";
      item.innerHTML =
        '<i class="p' +
        i +
        '"></i>' +
        phaseNames[i] +
        "<b>" +
        durationText(m) +
        "</b>";
      $("legend").append(item);
    });
    if (s.blocks.length) {
      const log = document.createElement("details");
      log.innerHTML =
        "<summary>Stage log</summary>" +
        s.blocks
          .map(
            (b) =>
              "<div>" +
              clockText(b.t) +
              " – " +
              clockText(b.end) +
              " · " +
              phaseNames[b.type] +
              "</div>",
          )
          .join("");
      $("legend").append(log);
    }
  }
  const dates = Array.from({ length: 7 }, (_, i) => day(i - 6, at(d))),
    ys = dates.map((x) => sleepData(x).total);
  bars("sleepWeek", ys, label(dates[0]), label(d));
  const valid = ys.filter(Boolean);
  const targetMin = (db.sleepGoal || 8) * 60;
  const span = valid.length >= 2 ? Math.max(...valid) - Math.min(...valid) : 0;
  const tracked = s.minutes[5] != null && s.total ? s.total + s.minutes[5] : 0;
  $("restPattern").textContent =
    (tracked
      ? "Asleep for " +
        Math.round((s.total / tracked) * 100) +
        "% of classified sleep and awake minutes. "
      : "") +
    (valid.length >= 2
      ? valid.filter((m) => m >= targetMin).length +
        " of " +
        valid.length +
        " nights reached your goal. Longest and shortest nights differed by " +
        durationText(span) +
        "."
      : "Sync at least two nights this week to compare durations.");
  $("sleepAvg").textContent = valid.length
    ? durationText(Math.round(mean(valid))) +
      " average · " +
      valid.length +
      " nights with readings"
    : "No sleep totals this week.";
  $("nights").replaceChildren();
  for (const date of Object.keys(db.days).sort().reverse()) {
    const x = sleepData(date);
    if (!x.total && !x.blocks.length && !x.raw) continue;
    const b = document.createElement("button");
    b.className = "row";
    b.textContent = date + " · " + durationText(x.total);
    b.onclick = () => {
      $("nightDate").value = date;
      sleepView();
      $("rest").scrollIntoView({ behavior: "auto" });
    };
    $("nights").append(b);
  }
}
function insights(dates) {
  $("strip").replaceChildren();
  for (let i = -6; i <= 0; i++) {
    const d = day(i, at(selected)),
      b = document.createElement("button");
    b.textContent = at(d).toLocaleDateString("en", { weekday: "short" });
    b.title = d;
    const n = document.createElement("b");
    n.textContent = at(d).getDate();
    b.append(n);
    b.className =
      (db.days[d] ? "recorded " : "") + (d === selected ? "picked" : "");
    b.onclick = () => choose(d);
    $("strip").append(b);
  }
  const rest = sleepData(selected);
  const activeHours = records(selected, "hour").filter(
    (r) => r.values[0] > 0,
  ).length;
  if (activeHours)
    $("peak").textContent += " · " + activeHours + " hours with steps";
  $("preview").textContent = rest.total
    ? durationText(rest.total) + " ↗"
    : "View nights ↗";
  $("metrics").replaceChildren();
  for (const [kind, [name, unit]] of Object.entries(metrics)) {
    const data = records(selected, kind);
    if (!data.length) continue;
    const values = data.map((r) => r.values[0]),
      el = document.createElement("details");
    const header = document.createElement("summary");
    header.textContent =
      name +
      " · " +
      (kind === "bp"
        ? data.at(-1).values.join("/")
        : Number(mean(values).toFixed(1)) + " avg") +
      " " +
      unit +
      " · " +
      data.length;
    el.append(header);
    const log = document.createElement("div");
    log.className = "log";
    for (const x of data.slice().reverse()) {
      const line = document.createElement("div");
      line.textContent =
        clockText(x.t / 60) + " · " + x.values.join("/") + " " + unit;
      line.textContent =
        clockText(x.t / 60) +
        ":" +
        pad(x.t % 60) +
        " · " +
        x.values.join("/") +
        " " +
        unit +
        (x.original ? " · edited" : x.source === "phone" ? " · phone" : "");
      if (kind === "pulse") {
        const edit = document.createElement("button");
        edit.textContent = "Edit time";
        edit.className = "light";
        edit.disabled = busy || !!measuring;
        edit.onclick = () => editPulse(x);
        line.append(" ", edit);
      }
      log.append(line);
    }
    el.append(log);
    $("metrics").append(el);
  }
  for (const x of records(selected, "workout")) {
    const line = document.createElement("p");
    line.textContent =
      "Workout · Mode " +
      x.values[1] +
      " · " +
      x.values[2] +
      " steps · " +
      x.values[3] +
      " m";
    $("metrics").append(line);
  }
  for (const x of records(selected, "trip")) {
    const line = document.createElement("p");
    line.textContent =
      sports[x.values[0]] +
      " · " +
      elapsedText(x.values[1]) +
      (x.values[2] ? " · " + distanceText(x.values[2]) : "");
    $("metrics").append(line);
  }
  for (const x of records(selected, "weight")) {
    const line = document.createElement("p");
    line.textContent = "Weight · " + x.values[0] + " kg";
    $("metrics").append(line);
  }
  if (!$("metrics").children.length)
    $("metrics").textContent = "No samples on this day.";
  const days = Object.keys(db.days)
    .filter((k) => db.days[k].total || Object.keys(db.days[k].rows).length)
    .sort();
  $("coverage").textContent =
    (days.length
      ? (days.length === 1
          ? "1 recorded day · " + days[0]
          : days.length +
            " recorded days · " +
            days[0] +
            " to " +
            days.at(-1)) + "."
      : "No saved readings yet.") +
    " " +
    (db.report || "Sync while the band is connected.");
  const kind = $("metric").value;
  const a = dates.map((d) => {
    const v = totals(d);
    if (kind === "steps") return v?.[0];
    if (kind === "energy") return v ? v[2] / 1000 : null;
    if (kind === "distance")
      return v ? v[1] / (db.units === "km" ? 1000 : 1609.344) : null;
    if (kind === "sleep") return sleepData(d).total;
    return mean(records(d, kind).map((r) => r.values[0]));
  });
  const valid = a.filter((x) => x != null);
  bars("week", a, label(dates[0]), "Today");
  const fmt = (v) =>
    kind === "sleep"
      ? durationText(Math.round(v))
      : Number(v.toFixed(2)) +
        " " +
        ({ steps: "steps", distance: db.units, energy: "kcal" }[kind] ||
          metrics[kind]?.[1]);
  $("summary").textContent = valid.length
    ? fmt(mean(valid)) + " daily average · " + valid.length + " recorded days"
    : "No readings for this period.";
  $("best").textContent = valid.length
    ? "Highest day · " +
      label(dates[a.indexOf(Math.max(...valid))]) +
      " · " +
      fmt(Math.max(...valid)) +
      (kind === "steps"
        ? " · " + valid.filter((x) => x >= db.goal).length + " goals met"
        : "")
    : "";
  const columns = $("week").querySelectorAll("i");
  columns.forEach((el, i) => {
    el.title =
      label(dates[i]) + " · " + (a[i] == null ? "No reading" : fmt(a[i]));
    el.onclick = () => {
      choose(dates[i]);
      if (kind === "sleep") show("rest");
    };
  });
  $("pull").disabled = busy || measuring || !ready;
  $("oxygenBtn").hidden = !db.features?.oxygen;
  $("oxygenBtn").disabled =
    busy ||
    (selected !== day() && measuring !== 6) ||
    (!!measuring && measuring !== 6);
  $("oxygenBtn").textContent = measuring === 6 ? "Stop" : "Check SpO₂";
  if (!$("rest").hidden) sleepView();
}
function mergeHistory(input, target) {
  let count = 0;
  const validDay = (d) =>
    typeof d === "string" &&
    /^20\d\d-\d\d-\d\d$/.test(d) &&
    Number.isFinite(+at(d)) &&
    day(0, at(d)) === d;
  const bucket = (d) => (target[d] ??= { rows: {} });
  function add(d, kind, t, values, source) {
    const size = {
      pulse: 1,
      oxygen: 1,
      stress: 1,
      hrv: 1,
      temperature: 1,
      bp: 2,
      hour: 3,
      stage: 2,
      night: 4,
      sleep: 3,
      sleepStats: 4,
      workout: 5,
      trip: 3,
      weight: 1,
    }[kind];
    if (
      typeof kind !== "string" ||
      !Number.isInteger(size) ||
      !validDay(d) ||
      !Number.isInteger(t) ||
      t < 0 ||
      !Array.isArray(values) ||
      values.length !== size ||
      !values.every((v) => Number.isFinite(v) && v >= 0 && v < 4294967296)
    )
      return;
    if (
      kind === "stage" &&
      (t >= 1440 || values[0] >= 1440 || !values.every(Number.isInteger))
    )
      return;
    if (
      kind === "trip" &&
      (values[0] > 2 || !Number.isInteger(values[0]) || t >= 86400)
    )
      return;
    if (kind === "weight" && (values[0] < 1 || values[0] > 650)) return;
    if (kind === "hour" && (t % 3600 || t >= 86400)) return;
    if (kind === "sleepStats" && values.reduce((a, b) => a + b, 0) > 1440)
      return;
    if (
      Object.prototype.hasOwnProperty.call(metrics, kind) &&
      (t >= 86400 || values[0] > 255 || (kind === "oxygen" && values[0] > 100))
    )
      return;
    const rows = bucket(d).rows,
      key = kind + "-" + t;
    if (!rows[key] || (kind === "hour" && rows[key].values[0] < values[0])) {
      rows[key] = { kind, t, day: d, values };
      if(kind==="trip" && Array.isArray(source?.laps) && source.laps.length<=200 &&
        source.laps.every((v,i,a)=>Array.isArray(v)&&v.length===2&&v.every(Number.isInteger)&&v[0]>(a[i-1]?.[0]??0)&&v[0]<=values[1]&&v[1]>=(a[i-1]?.[1]??0)&&v[1]<=values[2]))
        rows[key].laps=source.laps;
      if (source?.source === "phone") rows[key].source = "phone";
      if (
        validDay(source?.original?.day) &&
        Number.isInteger(source.original.t)
      )
        rows[key].original = { day: source.original.day, t: source.original.t };
      count++;
    }
  }
  if (input?.format === "stride-3") {
    for (const [d, x] of Object.entries(input.days)) {
      if (!validDay(d)) continue;
      if(x.manual && window.strideTools){
        const validated=window.strideTools.validate(x.manual);
        if(Object.keys(validated).length){
          const dest=bucket(d);
          dest.manual??={};
          for(const [key,value] of Object.entries(validated)){
            if(!Object.hasOwn(dest.manual,key)){dest.manual[key]=value;count++}
          }
        }
      }
      if (x.note && typeof x.note === "string" && !target[d]?.note) {
        bucket(d).note = x.note.slice(0, 500);
        count++;
      }
      if (
        Array.isArray(x.total) &&
        x.total.length === 3 &&
        x.total.every((v) => Number.isInteger(v) && v >= 0 && v <= 44640000) &&
        (!target[d]?.total || target[d].total[0] < x.total[0])
      ) {
        bucket(d).total = x.total;
        count++;
      }
      for (const r of Object.values(x.rows || {}))
        add(d, r.kind, r.t, r.values, r);
    }
    return count;
  }
  const list = Array.isArray(input)
    ? input
    : Object.values(input || {})
        .filter(Array.isArray)
        .flat();
  for (const x of list) {
    if (!x) continue;
    const d = x.date || x.sleepDayStr;
    if (!validDay(d)) continue;
    if (x.countLightTime != null)
      add(d, "sleepStats", 0, [
        x.countLightTime,
        x.countDeepTime,
        x.countRemTime ?? 0,
        x.countWakeupTime ?? 0,
      ]);
    for (const q of x.sleepPartList || [])
      add(d, "stage", q.startTime, [q.endTime, q.mode]);
    for (const [j, q] of (x.hourData || []).entries())
      add(d, "hour", (q.time ?? j) * 3600, [q.step, q.distance, q.calorie]);
    for (const [group, kind, ...fields] of [
      ["hrDataList", "pulse", "heartRate"],
      ["boDataList", "oxygen", "bloodOxygen"],
      ["bpDataList", "bp", "bpH", "bpL"],
      ["hrvDataList", "hrv", "hrv"],
      ["temperatureDataList", "temperature", "bodyTemperature"],
    ]) {
      for (const q of x[group] || [])
        add(
          d,
          kind,
          q.timeSeconds,
          fields.map((k) => q[k]),
        );
    }
    if (x.pressureValue != null)
      add(d, "stress", x.timeSeconds, [x.pressureValue]);
  }
  return count;
}
function setupInsights() {
  $("jump").max = day();
  $("jump").onchange = () => {
    if ($("jump").value && $("jump").value <= day()) choose($("jump").value);
  };
  $("nightDate").max = day();
  $("nightDate").onchange = sleepView;
  $("nightLink").onclick = () => show("rest");
  $("metric").onchange = render;
  $("launch").hidden = !!window.strideInitial;

  $("pull").onclick = () => sync().catch(fail);
  $("oxygenBtn").onclick = () => measure(6).catch(fail);
  $("backup").onclick = () => {
    const a = document.createElement("a");
    a.sourceBlob = new Blob([JSON.stringify({ format: "stride-3", days: db.days })], {
        type: "application/json",
      });
    a.download = "stride-" + day() + ".json";
    nativeShare(a);
  };
  $("import").onchange = async (e) => {
    const out = $("importResult");
    try {
      const files = [...e.target.files];
      if (files.reduce((n, f) => n + f.size, 0) > 25000000)
        throw Error("Select fewer files at once.");
      const docs = [];
      for (const f of files) {
        if (/^(personal_info|track|device)(\.|$)/i.test(f.name || "")) continue;
        docs.push(JSON.parse(await f.text()));
      }
      const merged = JSON.parse(JSON.stringify(db.days));
      const n = docs.reduce((a, x) => a + mergeHistory(x, merged), 0);
      if (!n) {
        out.textContent =
          "No new matching records. Check the export format or choose another file.";
        return;
      }
      nativeStorage.setItem(
        "stride-v1",
        JSON.stringify({ ...db, days: merged }),
      );
      db.days = merged;
      vault.changed();
      out.textContent = "Imported " + n + " entries.";
      render();
    } catch (err) {
      out.textContent =
        err.name === "QuotaExceededError"
          ? "Storage full. No changes made."
          : "Unable to import. Select unpacked Podsfine JSON or a Stride backup.";
    } finally {
      e.target.value = "";
    }
  };
}

function pulseKey(x) {
  return [x.day, x.t, x.values[0]].join("/");
}
function editPulse(x) {
  const previous = x.day + " " + clockText(x.t / 60) + ":" + pad(x.t % 60);
  const text = prompt(
    "Enter the known local time for this " +
      x.values[0] +
      " bpm reading (YYYY-MM-DD HH:MM:SS). This changes only your local history.",
    previous,
  );
  if (!text || text === previous) return;
  const match =
    /^(20[0-9]{2}-[01][0-9]-[0-3][0-9]) ([0-2][0-9]):([0-5][0-9])(?::([0-5][0-9]))?$/.exec(
      text.trim(),
    );
  if (
    !match ||
    Number(match[2]) > 23 ||
    day(0, at(match[1])) !== match[1] ||
    match[1] > day()
  )
    return alert("Check the date and time. No changes made.");
  const [, d, h, m, sec = "00"] = match,
    t = 3600 * Number(h) + 60 * Number(m) + Number(sec);
  if (d === x.day && t === x.t) return;
  const key = "pulse-" + t;
  if (db.days[d]?.rows[key])
    return alert("A reading already exists at that second. No changes made.");
  const next = JSON.parse(JSON.stringify(db));
  const from = next.days[x.day];
  delete from.rows["pulse-" + x.t];
  if (!from.manual && !from.note && !from.total && !Object.keys(from.rows).length)
    delete next.days[x.day];
  const original = x.original || { day: x.day, t: x.t };
  const id = pulseKey({ ...original, values: x.values });
  next.corrections ??= {};
  const restored = original.day === d && original.t === t;
  if (restored) delete next.corrections[id];
  else next.corrections[id] = true;
  const dest = (next.days[d] ??= { rows: {} });
  dest.rows[key] = {
    ...x,
    day: d,
    t,
    original: restored ? undefined : original,
  };
  try {
    nativeStorage.setItem("stride-v1", JSON.stringify(next));
  } catch {
    return alert("Storage full. No changes made.");
  }
  db = next;
  vault.changed();
  choose(d);
  statusMsg(
    "Pulse time updated. Original time: " +
      original.day +
      " " +
      clockText(original.t / 60) +
      ":" +
      pad(original.t % 60),
  );
}

function midpoint(values) {
  const sorted=values.slice().sort((a,b)=>a-b);
  const n=sorted.length;
  return n ? (sorted[(n-1)>>1]+sorted[n>>1])/2 : null;
}
function morningPulse(date){
  const hours=new Map();
  for(const r of records(date,"pulse")){
    if(r.t<0 || r.t>=21600 || !r.values[0])continue;
    const h=Math.floor(r.t/3600);
    if(!hours.has(h))hours.set(h,[]);
    hours.get(h).push(r.values[0]);
  }
  return hours.size>=3 ? Math.round(midpoint([...hours.values()].map(midpoint))) : null;
}
function renderRecovery(d,s){
  const previous=Array.from({length:14},(_,i)=>day(-i-1,at(d)));
  const nights=previous.map(x=>sleepData(x).total).filter(Boolean);
  const pulses=previous.map(morningPulse).filter(Boolean);
  function compare(value,baseline,unit){
    if(baseline.length<3)return " · "+baseline.length+"/3 prior dates for comparison";
    const diff=Math.round(value-midpoint(baseline));
    return " · "+(diff?(diff>0?"+":"")+diff+" "+unit+" vs":"Matches")+" median of "+baseline.length+" prior dates";
  }
  $("vsSleep").textContent=s.total?"Sleep"+compare(s.total,nights,"min"):"Waiting for sleep data";
  const pulse=morningPulse(d);
  $("vsPulse").textContent=pulse?"00–06 h · "+pulse+" bpm"+compare(pulse,pulses,"bpm"):"Pulse trend needs readings in three different hours between midnight and 6 AM.";
  const blocks=s.blocks.filter(b=>[1,2,3].includes(b.type));
  let longest=0,run=0,last=null;
  for(const b of blocks){
    run=(last===b.t?run:0)+b.length;
    longest=Math.max(run,longest);last=b.end;
  }
  const details=$("sleepDetails");
  details.replaceChildren();
  if(blocks.length){
    for(const [title,value] of [
      ["First sleep",clockText(blocks[0].t)],["Last sleep end",clockText(last)],
      ["Longest stretch",durationText(longest)],["Awake time",durationText(s.minutes[5])]
    ]){
      const cell=document.createElement("div"),number=document.createElement("b");
      cell.textContent=title;number.textContent=value;cell.append(number);details.append(cell);
    }
  }else details.textContent=s.conflict?"Overlapping stages excluded.":"Timing requires sleep stages from your band.";
  const week=[s.total,...previous.slice(0,6).map(x=>sleepData(x).total)].filter(Boolean);
  const short=week.reduce((a,v)=>a+Math.max(0,(db.sleepGoal||8)*60-v),0);
  $("sleepBalance").textContent=week.length?week.length+"/7 nights recorded · "+durationText(short)+" total below nightly goals. Missing nights excluded.":"No nights recorded this week.";
}
