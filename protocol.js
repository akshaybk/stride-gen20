const word = (p, i) => p[i] * 256 + p[i + 1],
  long = (p, i) => word(p, i) * 65536 + word(p, i + 2);
function command(g, k, value, v = 4, header = 223) {
  const f = Uint8Array.of(header, 0, 6, 0, g, v, k, 0, 1, value);
  f[3] = f.reduce((a, b) => a + b, 0) & 255;
  return f;
}
// Podsfine sendSystemTime uses local calendar fields (6/4/5/5/6/6 bits).
function clockCommand(now) {
  const y = now.getFullYear() - 2000,
    m = now.getMonth() + 1,
    h = now.getHours(),
    min = now.getMinutes();
  if (!Number.isInteger(y) || y < 0 || y > 63)
    throw Error("Check the phone date first.");
  const f = Uint8Array.of(
    223,
    0,
    9,
    0,
    2,
    4,
    8,
    0,
    4,
    (y << 2) | (m >> 2),
    ((m & 3) << 6) | (now.getDate() << 1) | (h >> 4),
    ((h & 15) << 4) | (min >> 2),
    ((min & 3) << 6) | now.getSeconds(),
  );
  f[3] = f.reduce((sum, x) => sum + x, 0) & 255;
  return f;
}
function unpack(f) {
  if (
    ![223, 253].includes(f[0]) ||
    f.length < 9 ||
    word(f, 1) + 4 !== f.length ||
    word(f, 7) + 9 !== f.length ||
    ((f.reduce((a, b) => a + b, 0) - f[3]) & 255) !== f[3]
  )
    throw Error("Damaged packet. Please sync again.");
  const [g, v, k] = f.slice(4, 7),
    p = f.slice(9);
  const result = { g, v, k, ack: f[0] === 253, rows: [] };
  if (result.ack) {
    result.status = p[0];
    return result;
  }
  if (g === 6 && k === 8) {
    const max = p[0] >> 4,
      count = p[0] & 15;
    if (max && count <= max && p.length === 2 + 5 * count) {
      result.alarms = {
        max,
        rings: p[1],
        slots: Array.from({ length: count }, (_, i) =>
          Array.from(p.slice(2 + i * 5, 7 + i * 5)),
        ),
      };
    }
  }
  if (g === 0 && k === 0 && p.length >= 42)
    result.features = {
      steps: !!(p[1] & 1),
      heart: p[2] === 1,
      sleepSettings: !!(p[1] & 128),
      oxygen: [3, 4].includes(p[3]),
      pressure: [2, 4].includes(p[3]),
      stress: !!(p[25] & 128),
      hrv: !!(p[41] & 64),
      alarms: !!(p[7] & 2),
      moveAlert: !!(p[6] & 128),
      waterAlert: !!(p[16] & 16),
      goalWrite: !!(p[1] & 64),
      locate: !!(p[21] & 2 || p[28] & 8),
      interval: !!(p[36] & 128),
      sleepAuto: !!(p[39] & 2),
    };
  if (g === 4 && k === 0 && p.length >= 12) {
    const a = [long(p, 0), long(p, 4), long(p, 8)];
    if (a.every((x, i) => x <= [2400000, 1920000, 44640000][i]))
      result.total = a;
  }
  if (
    g === 3 &&
    k === 42 &&
    p.length >= 2 &&
    p[0] === 1 &&
    p[1] >= 30 &&
    p[1] < 255
  )
    result.live = p[1];
  if (g === 3 && k === 42 && p[0] === 2 && p[1] > 0 && p[1] <= 100)
    result.liveOxygen = p[1];
  const kind =
    g === 3
      ? {
          0: "pulse",
          1: "bp",
          2: "oxygen",
          3: "temperature",
          7: "stress",
          50: "hrv",
        }[k]
      : g === 4
        ? { 1: "hour", 2: "sleep", 4: "night", 11: "workout", 16: "stage" }[k]
        : null;
  if (!kind) return result;
  const n =
    kind === "stage" ? p[2] + p[3] : kind === "workout" ? 1 : word(p, 2);
  const width = { hour: 12, sleep: 4, night: 10, stress: 3 }[kind] || 8;
  const expected = kind === "stage" ? 4 + 5 * p[2] + 4 * p[3] : 4 + n * width;
  if (kind === "workout" ? p.length < 29 : p.length !== expected) {
    result.skipped = true;
    return result;
  }
  if (!n) return result;
  const packed = word(p, 0),
    y = 2000 + ((packed >> 9) & 63),
    m = (packed >> 5) & 15,
    d = packed & 31;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    return { ...result, skipped: true };
  const day = date.toISOString().slice(0, 10);
  if (kind === "workout") {
    const t = long(p, 2),
      duration = long(p, 6);
    if (duration > 0)
      result.rows.push({
        day,
        kind,
        t,
        values: [duration, p[10], long(p, 25), long(p, 21), long(p, 17)],
      });
    return result;
  }
  let offset = 4;
  for (let j = 0; j < n; j++) {
    const i = 4 + j * width;
    if (kind === "stage") {
      const start = word(p, offset),
        end = word(p, offset + 2),
        mode = j < p[2] ? p[offset + 4] : 10000;
      offset += j < p[2] ? 5 : 4;
      if (start < 1440 && end < 1440 && start !== end)
        result.rows.push({ day, kind, t: start, values: [end, mode] });
    } else if (kind === "night") {
      const values = [2, 4, 6, 8].map((x) => word(p, i + x));
      if (values[1] + values[2] + values[3] <= 1440)
        result.rows.push({ day, kind, t: word(p, i), values });
    } else if (kind === "stress") {
      const t = word(p, i) * 60;
      if (t < 86400 && p[i + 2] < 255)
        result.rows.push({ day, kind, t, values: [p[i + 2]] });
    } else if (kind === "hour") {
      const values = [long(p, i), long(p, i + 4), long(p, i + 8)];
      if (j < 24 && values.every((x, t) => x <= [240000, 192000, 4464000][t]))
        result.rows.push({ day, kind, t: j * 3600, values });
    } else if (kind === "sleep")
      result.rows.push({
        day,
        kind,
        t: j,
        values: [word(p, i), p[i + 2], p[i + 3]],
      });
    else {
      const t = long(p, i),
        value = p[i + 7];
      if (kind === "bp") {
        if (
          t < 86400 &&
          p[i + 6] >= 50 &&
          p[i + 6] < 255 &&
          value >= 30 &&
          value <= 200
        )
          result.rows.push({ day, kind, t, values: [p[i + 6], value] });
        continue;
      }
      if (kind === "temperature") {
        if (t < 86400 && p[i + 6] > 0 && p[i + 6] < 128 && value < 100)
          result.rows.push({
            day,
            kind,
            t,
            values: [Number(p[i + 6] + "." + value)],
          });
        continue;
      }
      if (
        t < 86400 &&
        value > 0 &&
        value < 255 &&
        !(kind === "pulse" && value < 30) &&
        !(kind === "oxygen" && value > 100)
      )
        result.rows.push({ day, kind, t, values: [value] });
    }
  }
  return result;
}
function stream(receive) {
  let buf = new Uint8Array();
  return (chunk) => {
    const merged = new Uint8Array(buf.length + chunk.length);
    merged.set(buf);
    merged.set(chunk, buf.length);
    buf = merged;
    while (buf.length >= 3) {
      const size = word(buf, 1) + 4;
      if (![223, 253].includes(buf[0]) || size < 9) {
        buf = new Uint8Array();
        throw Error("Lost packet boundary. Reconnect.");
      }
      if (buf.length < size) return;
      const f = buf.slice(0, size);
      buf = buf.slice(size);
      receive(unpack(f));
    }
  };
}
if (typeof module !== "undefined")
  module.exports = { command, unpack, stream, clockCommand };

function schedulePacket(key, enabled, start = 0, end = 1439, period = 30) {
  if (![7, 11, 76].includes(key) || typeof enabled !== "boolean")
    throw Error("Unknown schedule");
  if (
    ![start, end].every((x) => Number.isInteger(x) && x >= 0 && x < 1440) ||
    start === end
  )
    throw Error("Choose two different times.");
  if (key === 11 && ![10, 20, 30, 40, 50, 60].includes(period))
    throw Error("Invalid interval");
  const payload = [Number(enabled)];
  if (key === 11) payload.push(0, period >> 8, period & 255);
  if (key !== 76) payload.push(start >> 8, start & 255, end >> 8, end & 255);
  const f = Uint8Array.of(
    223,
    0,
    5 + payload.length,
    0,
    2,
    4,
    key,
    0,
    payload.length,
    ...payload,
  );
  f[3] = f.reduce((a, b) => a + b, 0) & 255;
  return f;
}
if (typeof module !== "undefined")
  module.exports.schedulePacket = schedulePacket;

function devicePacket(key, value) {
  let payload;
  if (key === 5 && Number.isInteger(value) && value >= 100 && value <= 100000)
    payload = [value >>> 24, value >>> 16, value >>> 8, value];
  else if (key === 12 && [0, 45, 60, 90].includes(value))
    payload = [0, Number(value > 0), 0, 15, value || 45, 8, 22, 254];
  else if (key === 33 && [0, 30, 60, 90, 120].includes(value))
    payload = [0, Number(value > 0), (value || 60) / 15, 8, 22, 127];
  else throw Error("Unsupported device setting.");
  const f = Uint8Array.of(
    223,
    0,
    payload.length + 5,
    0,
    2,
    4,
    key,
    0,
    payload.length,
    ...payload,
  );
  f[3] = f.reduce((a, b) => a + b, 0) & 255;
  return f;
}
if (typeof module !== "undefined") module.exports.devicePacket = devicePacket;

function alarmPacket(state) {
  const { max, rings, slots } = state;
  if (
    !max ||
    slots.length > max ||
    slots.some(
      (a, i) =>
        a.length !== 5 ||
        a[0] > 23 ||
        a[1] > 59 ||
        (a[4] & 15) !== i ||
        a[4] >> 6 > 1,
    )
  )
    throw Error("Unsupported alarm layout. No changes sent.");
  const data = [(max << 4) | slots.length, rings, ...slots.flat()];
  const f = Uint8Array.of(
    223,
    0,
    data.length + 5,
    0,
    2,
    4,
    16,
    0,
    data.length,
    ...data,
  );
  f[3] = f.reduce((a, b) => a + b, 0) & 255;
  return f;
}
if (typeof module !== "undefined") module.exports.alarmPacket = alarmPacket;
