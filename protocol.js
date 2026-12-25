const word = (p, i) => p[i] * 256 + p[i + 1],
  long = (p, i) => word(p, i) * 65536 + word(p, i + 2);
function command(g, k, value, v = 4, header = 223) {
  const f = Uint8Array.of(header, 0, 6, 0, g, v, k, 0, 1, value);
  f[3] = f.reduce((a, b) => a + b, 0) & 255;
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
  if (g === 0 && k === 0 && p.length >= 42)
    result.features = {
      steps: !!(p[1] & 1),
      heart: p[2] === 1,
      sleepSettings: !!(p[1] & 128),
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
  const kind =
    g === 3
      ? { 0: "pulse", 2: "oxygen", 50: "hrv" }[k]
      : g === 4
        ? { 1: "hour", 2: "sleep" }[k]
        : null;
  if (!kind) return result;
  const n = word(p, 2),
    width = kind === "hour" ? 12 : kind === "sleep" ? 4 : 8;
  if (p.length !== 4 + n * width) throw Error("Unexpected history format");
  if (!n) return result;
  const packed = word(p, 0),
    y = 2000 + ((packed >> 9) & 63),
    m = (packed >> 5) & 15,
    d = packed & 31;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d)
    throw Error("Invalid band date");
  const day = date.toISOString().slice(0, 10);
  for (let j = 0; j < n; j++) {
    const i = 4 + j * width;
    if (kind === "hour") {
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
if (typeof module !== "undefined") module.exports = { command, unpack, stream };
