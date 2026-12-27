"use strict";
const sports = ["Walk", "Run", "Cycle"],
  draftName = "stride-active-trip";
let sport = 0,
  trip = null,
  watchId = null,
  tickId = null,
  anchor = null;
const elapsedText = (n) =>
  [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n) % 60]
    .map(pad)
    .join(":");
const secondsActive = () =>
  trip
    ? Math.max(
        0,
        Math.floor(
          (trip.ms + (trip.since ? Date.now() - trip.since : 0)) / 1000,
        ),
      )
    : 0;
function metresBetween(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a[0] - b[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) *
      Math.cos(b[0] * rad) *
      Math.sin(((a[1] - b[1]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function distanceText(m) {
  return (
    (m / (db.units === "mi" ? 1609.344 : 1000)).toFixed(2) + " " + db.units
  );
}
function rateText(mode, m, s) {
  if (!m || !s) return "—";
  const units = m / (db.units === "mi" ? 1609.344 : 1000);
  if (mode === 2)
    return ((units * 3600) / s).toFixed(1) + " " + db.units + "/h";
  const pace = Math.round(s / units);
  return Math.floor(pace / 60) + ":" + pad(pace % 60) + " /" + db.units;
}
function drawPath(el, points) {
  if (points.length < 2) {
    el.replaceChildren();
    return;
  }
  const xs = [],
    ys = [];
  for (const p of points) {
    xs.push((p[1] - points[0][1]) * Math.cos((points[0][0] * Math.PI) / 180));
    ys.push(points[0][0] - p[0]);
  }
  const minX = Math.min(...xs),
    minY = Math.min(...ys),
    dx = Math.max(...xs) - minX,
    dy = Math.max(...ys) - minY;
  const scale = Math.min(290 / (dx || 1e-8), 125 / (dy || 1e-8));
  const xy = points.map((p, i) => [
    (160 + (xs[i] - minX - dx / 2) * scale).toFixed(2),
    (75 + (ys[i] - minY - dy / 2) * scale).toFixed(2),
  ]);
  const d = xy
    .map(([x, y], i) => (points[i][3] || !i ? "M" : "L") + x + " " + y)
    .join(" ");
  el.innerHTML =
    '<svg viewBox="0 0 320 150" role="img" aria-label="Recorded route with start and finish"><path d="' +
    d +
    '" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>' +
    [0, points.length - 1]
      .map(
        (i) =>
          '<circle cx="' +
          xy[i][0] +
          '" cy="' +
          xy[i][1] +
          '" r="5" fill="' +
          (i ? "#ff9476" : "#5bcec2") +
          '" stroke="white"/>',
      )
      .join("") +
    "</svg>";
}
function keepDraft() {
  try {
    nativeStorage.setItem(draftName, JSON.stringify(trip));
  } catch {
    $("gpsStatus").textContent =
      "Storage full. Keep this screen open and export your route before closing.";
  }
}
function receivePosition({ coords, timestamp }) {
  if (
    !trip?.since ||
    timestamp < trip.since ||
    !Number.isFinite(coords.accuracy) ||
    coords.accuracy > 40
  ) {
    if (trip?.since)
      $("gpsStatus").textContent = "Waiting for a more precise GPS fix…";
    return;
  }
  const next = [
    coords.latitude,
    coords.longitude,
    timestamp,
    !anchor || timestamp - anchor[2] > 45000,
  ];
  if (!next.slice(0, 3).every(Number.isFinite)) return;
  if (!next[3]) {
    const dt = (timestamp - anchor[2]) / 1000,
      m = metresBetween(anchor, next);
    if (
      dt < 2 ||
      m < Math.max(4, coords.accuracy * 0.65) ||
      m / dt > [4, 12, 35][sport]
    )
      return;
    trip.m += m;
  }
  trip.points.push(next);
  anchor = next;
  $("gpsStatus").textContent =
    "GPS accuracy ±" +
    Math.round(coords.accuracy) +
    " m · " +
    trip.points.length +
    " points";
  drawPath($("trail"), trip.points);
  keepDraft();
  paintTrip();
}
function stopTracking() {
  if (watchId != null) nativeGPS.clearWatch(watchId);
  watchId = null;
  anchor = null;
  clearInterval(tickId);
  tickId = null;
}
function pauseTrip() {
  if (!trip?.since) return;
  trip.ms += Math.max(0, Date.now() - trip.since);
  trip.since = 0;
  liveTimer("pause");
  stopTracking();
  keepDraft();
  paintTrip();
}
function toggleTrip() {
  if (trip?.since) return pauseTrip();
  const now = Date.now();
  if (!trip)
    trip = {
      mode: sport,
      start: now,
      gps: $("gps").checked,
      ms: 0,
      m: 0,
      points: [],
    };
  trip.since = now;
  liveTimer("start");
  keepDraft();
  if (trip.gps) {
    $("gpsStatus").textContent = "Waiting for phone GPS…";
    const active = trip;
    const failGPS = () => {
      if (trip === active)
        $("gpsStatus").textContent =
          "GPS unavailable. Timer continues. Check location permission.";
    };
    try {
      watchId = nativeGPS.watchPosition(
        (p) => {
          if (trip === active) receivePosition(p);
        },
        failGPS,
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
    } catch {
      failGPS();
    }
  }
  tickId = setInterval(paintTrip, 1000);
  paintTrip();
}
function paintTrip() {
  const s = secondsActive();
  $("elapsed").textContent = elapsedText(s);
  $("sessionStatus").textContent = trip
    ? trip.since
      ? "Recording"
      : "Paused"
    : "Ready";
  $("startTrip").textContent = trip
    ? trip.since
      ? "Pause"
      : "Resume"
    : "Start " + sports[sport].toLowerCase();
  $("finishTrip").hidden = !trip;
  $("splitTrip").hidden=!trip?.since;
  $("splitTrip").disabled=s<=(trip?.laps?.at(-1)?.[0]||0)||(trip?.laps?.length||0)>=199;
  $("lapLog").textContent=trip?.laps?.length?lapText(trip.laps).slice(-3).join(" · "):"";
  $("gps").disabled = !!trip;
  $("tripLength").textContent = trip?.gps ? distanceText(trip.m) : "—";
  $("tripMetric").firstChild.nodeValue = sport === 2 ? "Speed" : "Pace";
  $("tripPace").textContent = rateText(sport, trip?.m, s);
  for (const b of document.querySelectorAll("[data-sport]")) {
    b.disabled = !!trip;
    b.setAttribute("aria-pressed", Number(b.dataset.sport) === sport);
  }
}
function finishTrip() {
  if (!trip) return;
  if (!confirm("Finish and save this session?")) return;
  pauseTrip();
  const start = new Date(trip.start),
    d = day(0, start),
    t = start.getHours() * 3600 + start.getMinutes() * 60 + start.getSeconds();
  const row = {
    kind: "trip",
    day: d,
    t,
    values: [sport, Math.max(1, secondsActive()), Math.round(trip.m)],
  };
  if(trip.laps?.length){
    row.laps=trip.laps.slice();
    if(row.laps.at(-1)[0]<row.values[1])row.laps.push([row.values[1],row.values[2]]);
  }
  liveTimer("end");
  const key = "trip-" + t;
  if (trip.points.length) {
    try {
      nativeStorage.setItem(
        "stride-route-" + d + "-" + t,
        JSON.stringify(trip.points),
      );
    } catch {
      exportRoute(d, trip.points);
      alert("Storage full. Route download requested. Check your downloads.");
    }
  }
  get(d).rows[key] = row;
  save();
  nativeStorage.removeItem(draftName);
  trip = null;
  drawPath($("trail"), []);
  $("gpsStatus").textContent = "Session saved · " + label(d);
  render();
}
function exportRoute(d, points) {
  const track = points
    .map(
      ([lat, lon, time, split], i) =>
        (split && i ? "</trkseg><trkseg>" : "") +
        '<trkpt lat="' +
        Number(lat) +
        '" lon="' +
        Number(lon) +
        '"><time>' +
        new Date(time).toISOString() +
        "</time></trkpt>",
    )
    .join("");
  const gpx =
    '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Stride" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>' +
    track +
    "</trkseg></trk></gpx>";
  const a = document.createElement("a");
  a.sourceBlob = new Blob([gpx], { type: "application/gpx+xml" });
  a.download = "stride-" + d + ".gpx";
  nativeShare(a);
}
function clearRoutes() {
  liveTimer("end");
  stopTracking();
  trip = null;
  nativeStorage.removeItem(draftName);
  drawPath($("trail"), []);
  for (const k of Object.keys(nativeStorage))
    if (k.startsWith("stride-route-")) nativeStorage.removeItem(k);
}
function renderTraining() {
  paintTrip();
  const list = $("trips");
  list.replaceChildren();
  const weights = [];
  let count = 0,
    seconds = 0,
    metres = 0;
  for (const date of Object.keys(db.days).sort().reverse()) {
    const weight = records(date, "weight")[0];
    if (weight) weights.push(weight);
    for (const r of records(date, "trip").reverse()) {
      const [mode, sec, m] = r.values;
      count++;
      seconds += sec;
      metres += m;
      const item = document.createElement("details"),
        heading = document.createElement("summary");
      heading.textContent =
        sports[mode] +
        " · " +
        date +
        " · " +
        elapsedText(sec) +
        (m ? " · " + distanceText(m) : "");
      item.append(heading);
      const info = document.createElement("p");
      info.textContent =
        clockText(r.t / 60) +
        " start" +
        (m ? " · " + rateText(mode, m, sec) : " · Timer only");
      item.append(info);
      if(r.laps?.length){
        for(const str of lapText(r.laps)){
          const line=document.createElement("div");line.textContent=str;item.append(line);
        }
      }
      const path = "stride-route-" + date + "-" + r.t;
      if (nativeStorage.getItem(path)) {
        const route = document.createElement("div"),
          btn = document.createElement("button");
        item.ontoggle = () => {
          if (item.open)
            drawPath(route, JSON.parse(nativeStorage.getItem(path) || "[]"));
        };
        btn.textContent = "Export GPX";
        btn.className = "light";
        btn.onclick = () =>
          exportRoute(date, JSON.parse(nativeStorage.getItem(path)));
        item.append(route, btn);
      }
      list.append(item);
    }
  }
  $("tripSummary").textContent = count
    ? count +
      " sessions · " +
      elapsedText(seconds) +
      " · " +
      distanceText(metres) +
      " tracked"
    : "Start a session to build your training log.";
  $("weightTrend").replaceChildren();
  if (weights.length) {
    const last = weights.slice(0, 14).reverse(),
      a = last.map((r) => r.values[0]);
    bars("weightTrend", a, label(last[0].day), label(last.at(-1).day));
    $("weightChange").textContent =
      a.at(-1) +
      " kg latest" +
      (a.length > 1 ? " · " + (a.at(-1) - a[0]).toFixed(1) + " kg change" : "");
  } else $("weightChange").textContent = "No entries yet.";
}
function liveTimer(action){
  if(!strideInitial.widgets || (action!=="end" && nativeStorage.getItem("stride-live")!=="true"))return;
  nativeCall("live",{action,title:sports[sport],elapsed:secondsActive()}).catch(console.error);
}
function lapText(laps){
  return laps.map(([s,m],i)=>{
    const [prev,dist]=laps[i-1]||[0,0];
    return "Lap "+(i+1)+" · "+elapsedText(s-prev)+(m>dist?" · "+distanceText(m-dist):"");
  });
}
function setupTraining() {
  liveTimer("end");
  $("splitTrip").onclick=()=>{
    if(!trip?.since||$("splitTrip").disabled)return;
    const laps=trip.laps??=[];
    const now=secondsActive();
    if(now<=(laps.at(-1)?.[0]||0))return;
    laps.push([now,Math.round(trip.m)]);keepDraft();paintTrip();
  };
  for (const b of document.querySelectorAll("[data-sport]"))
    b.onclick = () => {
      if (!trip) {
        sport = Number(b.dataset.sport);
        paintTrip();
      }
    };
  $("startTrip").onclick = toggleTrip;
  $("finishTrip").onclick = finishTrip;
  $("weightDay").value = $("weightDay").max = day();
  $("saveWeight").onclick = () => {
    const d = $("weightDay").value,
      v = $("weightValue");
    if (
      !d ||
      !$("weightDay").reportValidity() ||
      !v.value ||
      !v.reportValidity()
    )
      return;
    if (
      records(d, "weight").length &&
      !confirm("Replace the entry for " + d + "?")
    )
      return;
    get(d).rows["weight-0"] = {
      day: d,
      t: 0,
      kind: "weight",
      values: [Number(v.value)],
    };
    save();
    render();
    v.value = "";
  };
  if (nativeStorage.getItem(draftName)) {
    trip = JSON.parse(nativeStorage.getItem(draftName));
    trip.since = 0;
    sport = trip.mode;
    $("gps").checked = trip.gps;
    drawPath($("trail"), trip.points);
  }
  window.addEventListener("pagehide", pauseTrip);
  $("bringData").onclick = () => {
    show("trends");
    $("import").closest("details").open = true;
    $("trends").scrollIntoView();
  };
}
