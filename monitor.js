"use strict";
let scheduleRequest = null;
const controls = {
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
  busy = false;
  $("autoNotice").textContent = message;
  statusMsg(message);
  render();
}
function scheduleStatus() {
  const features = db.features || {};
  const can = ready && !busy && !measuring;
  $("applyPulse").disabled = !can || !features.heart;
  $("applySleep").disabled = !can || !features.sleepSettings;
  $("applyAnalysis").disabled = !can || !features.sleepAuto;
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
async function applySchedule(key) {
  if (!ready || busy || measuring || $(controls[key][0]).disabled) return;
  let packet, label;
  try {
    if (key === 11) {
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
  if (
    !confirm(
      "Apply to the connected GEN 20? " +
        label +
        ". This replaces the corresponding band setting.",
    )
  )
    return;
  const request = { key, label };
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
