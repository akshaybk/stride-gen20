"use strict";
let scheduleRequest = null;
const controls = {
  5: ["pushGoal", "goalState"],
  12: ["applyMove", "moveState"],
  33: ["applyWater", "waterState"],
  7: ["applySleep", "windowState"],
  11: ["applyPulse", "pulseState"],
  76: ["applyAnalysis", "analysisState"],
};
function finishSchedule(message, ok = false) {
  const request = scheduleRequest;
  if (!request) return;
  clearTimeout(timeout);
  if (ok) {
    db.schedules ??= {};
    db.schedules[request.key] = { label: request.label, when: Date.now() };
    save();
  }
  scheduleRequest = null;
  request.done?.(ok);
  busy = false;
  $("autoNotice").textContent = message;
  statusMsg(message);
  render();
}
function scheduleStatus() {
  const features = db.features || {};
  const can = ready && !busy && !measuring;
  $("alarms").hidden = !features.alarms;
  $("readAlarms").disabled = !can;
  for (const b of $("alarmList").querySelectorAll("button")) b.disabled = !can;

  for (const [id, flag] of [
    ["findBand", "locate"],
    ["applyWater", "waterAlert"],
    ["applyMove", "moveAlert"],
    ["pushGoal", "goalWrite"],
  ]) {
    $(id).disabled = !can || !features[flag];
    $(id).hidden = !!ready && !features[flag];
  }
  $("moveEvery").closest("label").hidden = $("applyMove").hidden;
  $("waterEvery").closest("label").hidden = $("applyWater").hidden;
  $("applyPulse").disabled = !can || !features.heart;
  $("applySleep").disabled = !can || !features.sleepSettings;
  $("applyAnalysis").disabled = !can || !features.sleepAuto;
  $("applyTogether").disabled = !can || ![11,7,76].some(k=>!$(controls[k][0]).disabled);
  const pulses=records(day(),"pulse");
  const gaps=pulses.slice(1).map((x,i)=>x.t-pulses[i].t).filter(t=>t>=60);
  $("cadence").textContent = pulses.length+" pulse samples today"+(gaps.length>=3
    ? " · Median gap "+Math.round(midpoint(gaps)/60)+" min · Longest "+Math.round(Math.max(...gaps)/60)+" min. Includes manual readings."
    : " · More samples needed to check spacing.");
  $("syncStamp").textContent=db.last?"Last completed sync · "+new Date(db.last).toLocaleString():"No completed sync yet.";
  $("autoHint").textContent = !ready
    ? "Connect your GEN 20 to check support."
    : (features.interval
        ? "Interval control advertised."
        : "Custom heart intervals are unconfirmed on this firmware. Check the spacing of synced readings.") +
      " Shorter intervals may drain the battery faster.";
  for (const [k, [button, state]] of Object.entries(controls)) {
    const record = db.schedules?.[k];
    $(state).textContent = record
      ? "Acknowledged · " +
        record.label +
        " · " +
        new Date(record.when).toLocaleString()
      : "No acknowledgment saved.";
  }
}
function planStep(key) {
  if (!ready || busy || measuring || $(controls[key][0]).disabled) return;
  let packet, label;
  try {
    if (key === 5) {
      packet = devicePacket(key, db.goal);
      label = "Daily goal of " + db.goal + " steps";
    } else if (key === 12 || key === 33) {
      const minutes = Number($(key === 12 ? "moveEvery" : "waterEvery").value);
      label =
        (key === 12 ? "Move reminder" : "Water reminder") +
        (minutes
          ? " every " + minutes + " minutes, 08:00–22:00 daily"
          : " off");
      packet = devicePacket(key, minutes);
    } else if (key === 11) {
      const n = Number($("period").value);
      label = n
        ? "Heart rate every " + n + " minutes, all day"
        : "Automatic heart rate off";
      packet = schedulePacket(key, n !== 0, 0, 1439, n || 30);
    } else if (key === 7) {
      const a = $("fromSleep"),
        b = $("toSleep"),
        enabled = $("sleepMode").value === "1";
      const minutes = (el) =>
        el.value
          ? Number(el.value.slice(0, 2)) * 60 + Number(el.value.slice(3, 5))
          : NaN;
      label = enabled
        ? "Sleep monitoring " + a.value + " – " + b.value
        : "Sleep monitoring off";
      packet = schedulePacket(key, enabled, minutes(a), minutes(b));
    } else {
      const enabled = $("analysisMode").value === "1";
      label = "Automatic sleep analysis " + (enabled ? "on" : "off");
      packet = schedulePacket(key, enabled);
    }
  } catch (e) {
    $("autoNotice").textContent = e.message;
    return;
  }
  return {key,label,packet};
}
async function applySchedule(key) {
  const plan=(key?[key]:[11,7,76]).filter(k=>!$(controls[k][0]).disabled).map(planStep);
  if(!plan.length || plan.some(x=>!x))return;
  const label=plan.map(x=>x.label).join(" · ");
  if (
    !confirm(
      "Apply to the connected GEN 20? " +
        label +
        ". This replaces the corresponding band setting.",
    )
  )
    return;
  const session=generation;
  for(const step of plan){
    if(session!==generation || busy || measuring || !ready)return;
    const ok=await new Promise(done=>sendPlanStep(step,done));
    if(!ok)return;
  }
  $("autoNotice").textContent="Band acknowledged "+plan.length+" setting(s). Check the next sync for readings.";
}
async function sendPlanStep({key,label,packet},done){
  const request = { key, label, done };
  scheduleRequest = request;
  busy = true;
  render();
  $("autoNotice").textContent = "Waiting for the band…";
  timeout = setTimeout(
    () => finishSchedule("No acknowledgment. Check your band before retrying."),
    10000,
  );
  try {
    await write(packet);
  } catch {
    if (scheduleRequest === request)
      finishSchedule("Write failed. Reconnect before retrying.");
  }
}
function renderGoals() {
  const nights = sleepData($("nightDate").value || selected);
  const target = (db.sleepGoal || 8) * 60;
  $("sleepProgress").textContent = nights.total
    ? Math.round((nights.total * 100) / target) +
      "% of " +
      durationText(target) +
      " · " +
      (nights.total >= target
        ? "Goal met"
        : durationText(target - nights.total) + " below target")
    : "No sleep total on this date.";
  const days = Array.from({ length: 7 }, (_, i) => day(i - 6, at(selected)));
  const steps = days.map((d) => totals(d)?.[0]).filter(Number.isFinite);
  const nightsMet = days.map((d) => sleepData(d).total).filter(Number.isFinite);
  let streak = 0;
  while (
    streak < 3660 &&
    (totals(day(-streak, at(selected)))?.[0] ?? -1) >= db.goal
  )
    streak++;
  const items = [
    [
      "Steps",
      steps.length ? steps.reduce((a, b) => a + b, 0).toLocaleString() : "—",
    ],
    [
      "Step goals",
      steps.length
        ? steps.filter((v) => v >= db.goal).length + " / " + steps.length
        : "—",
    ],
    [
      "Sleep goals",
      nightsMet.length
        ? nightsMet.filter((x) => x >= target).length + " / " + nightsMet.length
        : "—",
    ],
    ["Step streak", steps.length ? streak + " d" : "—"],
  ];
  $("weekly").replaceChildren();
  for (const [label, value] of items) {
    const cell = document.createElement("div"),
      b = document.createElement("b");
    b.textContent = value;
    cell.append(b, label);
    $("weekly").append(cell);
  }
}
function setupMonitoring() {
  $("applyTogether").onclick=()=>applySchedule();
  $("readAlarms").onclick = () => requestAlarms();
  $("findBand").onclick = async () => {
    if (!ready || busy || measuring || !db.features?.locate) return;
    $("findBand").disabled = true;
    try {
      await write(command(6, 0, 1));
      $("autoNotice").textContent = "Find request sent. Check for a vibration.";
    } catch {
      $("autoNotice").textContent = "Could not send find request.";
    } finally {
      setTimeout(scheduleStatus, 3000);
    }
  };
  for (const [key, [button]] of Object.entries(controls))
    $(button).onclick = () => applySchedule(Number(key));
  for (const [button, panel] of [
    ["openAuto", "autoPanel"],
    ["openVault", "vaultPanel"],
  ]) {
    $(button).onclick = () => {
      show("settings");
      $(panel).scrollIntoView({ block: "start" });
    };
  }
  $("sleepGoal").value = db.sleepGoal || 8;
  $("saveSleepGoal").onclick = () => {
    const input = $("sleepGoal");
    if (!input.value || !input.reportValidity()) return;
    db.sleepGoal = Number(input.value);
    save();
    renderGoals();
  };
}

let alarmTask = null;
function endAlarms(msg) {
  clearTimeout(timeout);
  alarmTask = null;
  busy = false;
  $("alarmStatus").textContent = msg;
  render();
}
async function requestAlarms(state) {
  if (!ready || busy || measuring || !db.features?.alarms) return;
  let bytes;
  try {
    bytes = state ? alarmPacket(state) : command(6, 8, 1);
  } catch (e) {
    $("alarmStatus").textContent = e.message;
    return;
  }
  if (
    state &&
    !confirm(
      "Apply the edited alarm list to your GEN 20? The band will receive all " +
        state.slots.length +
        " alarms.",
    )
  )
    return;
  const task = { writing: !!state };
  alarmTask = task;
  busy = true;
  render();
  $("alarmList").replaceChildren();
  $("alarmStatus").textContent = "Waiting for GEN 20…";
  timeout = setTimeout(
    () => endAlarms("No reply. Reload to check the alarm list."),
    10000,
  );
  try {
    for (let i = 0; i < bytes.length; i += 20) {
      if (task !== alarmTask) return;
      await write(bytes.slice(i, i + 20));
      if (i + 20 < bytes.length) await sleep(30);
    }
  } catch {
    if (task === alarmTask)
      endAlarms("Unable to send. Reload to check alarms.");
  }
}
function drawAlarms(state) {
  if (!alarmTask || alarmTask.writing) return;
  if (!state) return endAlarms("Unknown alarm format. No changes sent.");
  endAlarms(
    state.slots.length +
      " of " +
      state.max +
      " alarms. Reload after applying changes to verify.",
  );
  const list = $("alarmList");
  list.replaceChildren();
  const rows = state.slots.slice();
  if (rows.length < state.max) rows.push([7, 0, 127, 0, 80 + rows.length]);
  for (const [i, row] of rows.entries()) {
    const add = i === state.slots.length,
      box = document.createElement("div");
    box.className = "setting";
    box.innerHTML =
      "<label>" +
      (add ? "New alarm" : "Alarm " + (i + 1)) +
      '<input type="time"></label><label>Repeat<select><option value="0">Once</option><option value="127">Daily</option></select></label><label>Enabled<input type="checkbox"></label><button>' +
      (add ? "Add alarm" : "Update alarm") +
      "</button>";
    const [time, on] = box.querySelectorAll("input"),
      repeat = box.querySelector("select");
    time.value = pad(row[0]) + ":" + pad(row[1]);
    on.checked = !!(row[4] & 64);
    if (![0, 127].includes(row[2]))
      repeat.add(new Option("Keep custom days", String(row[2])));
    repeat.value = String(row[2]);
    box.querySelector("button").onclick = () => {
      if (!time.value) return;
      const slots = state.slots.slice();
      slots[i] = [
        ...time.value.split(":").slice(0, 2).map(Number),
        Number(repeat.value),
        row[3],
        (row[4] & 63) | (on.checked ? 64 : 0),
      ];
      requestAlarms({ ...state, slots });
    };
    list.append(box);
  }
}
