"use strict";
// Only this fixed private destination receives encrypted snapshots.
const vault = (() => {
  const api = "https://api.github.com/repos/akshaybk/stride-vault";
  const file = "/contents/stride.enc";
  const savedKey = "stride-vault-access-v1",
    lastKey = "stride-vault-last";
  let session = null,
    timer,
    writing = false,
    pending = false,
    opening = false,
    prior = "";
  const bytes = (s) => new TextEncoder().encode(s);
  const text = (b) => new TextDecoder().decode(b);
  function b64(data) {
    const a = new Uint8Array(data);
    let s = "";
    for (let i = 0; i < a.length; i += 16384)
      s += String.fromCharCode(...a.subarray(i, i + 16384));
    return btoa(s);
  }
  const raw = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  async function derive(password, salt) {
    const base = await crypto.subtle.importKey(
      "raw",
      bytes(password),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  async function seal(key, salt, plain, purpose) {
    const iv = random(12);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: bytes(purpose) },
      key,
      bytes(plain),
    );
    return JSON.stringify({
      version: 1,
      salt: b64(salt),
      iv: b64(iv),
      data: b64(ciphertext),
    });
  }
  async function unseal(key, env, purpose) {
    if (env.version !== 1) throw Error("Unknown backup version.");
    try {
      return text(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: raw(env.iv), additionalData: bytes(purpose) },
          key,
          raw(env.data),
        ),
      );
    } catch {
      throw Error("Passphrase incorrect or file damaged. No backup replaced.");
    }
  }
  async function request(token, path = "", body, format = "json") {
    const response = await fetch(api + path, {
      method: body ? "PUT" : "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github." + format,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      if (response.status === 404 && path === file && !body) return null;
      if ([409, 422].includes(response.status))
        throw Error(
          "Remote file changed. Lock and unlock to merge before retrying.",
        );
      throw Error(
        "GitHub " +
          response.status +
          ". Check token expiry and Contents access for stride-vault.",
      );
    }
    return response.json();
  }
  async function check(token) {
    const repo = await request(token);
    if (repo.private !== true || repo.full_name !== "akshaybk/stride-vault")
      throw Error(
        "Backup stopped. Expected a private stride-vault repository.",
      );
  }
  let imported=null, replacing=false;
  function accessState(){
    const has=!!nativeStorage.getItem(savedKey);
    $("tokenEntry").hidden=(has&&!replacing)||!!imported;
    $("vaultToken").disabled=$("tokenEntry").hidden;
    $("changeToken").hidden=!has||!!imported;
    $("changeToken").textContent=replacing?"Use saved token":"Replace token";
    $("cancelAccess").hidden=!imported;
    $("accessFile").disabled=opening||writing;
    $("changeToken").disabled=opening||writing;
    $("cancelAccess").disabled=opening||writing;
    $("vaultForget").hidden=!has;
    $("exportAccess").hidden=!has;
    $("accessStatus").textContent=imported?"Access file selected. Enter the original passphrase.":has?
      (strideInitial.keychain?"Encrypted token saved in iPhone Keychain.":"Encrypted token saved locally. Keychain unavailable. Save an access file."):"No saved token. Restore an access file or enter a token once.";
  }
  async function remember(value){
    const secured=await nativeCall("put",{key:savedKey,value});
    if(value===null)delete nativeStorage[savedKey];else nativeStorage[savedKey]=value;
    strideInitial.keychain=value!==null && secured===true;
    imported=null;replacing=false;$("accessFile").value="";
    accessState();
  }
  function announce(msg) {
    accessState();
    $("cloudStatus").textContent = msg;
    $("vaultBadge").textContent = writing
      ? "Saving…"
      : opening
        ? "Checking…"
        : session
          ? pending
            ? "Pending"
            : "Unlocked"
          : "Locked";
    document.body.dataset.cloud = $("vaultBadge").textContent;
    $("vaultOpen").disabled = opening || writing;
    $("vaultLock").disabled = writing;
    $("vaultForget").disabled = opening || writing;
    $("vaultForm").hidden = !!session;
    $("vaultActions").hidden = !session;
    $("vaultNow").disabled = writing;
    const last = nativeStorage.getItem(lastKey);
    $("vaultLast").textContent = last
      ? "Last upload · " + new Date(Number(last)).toLocaleString()
      : "No upload confirmed on this device";
  }
  function snapshot() {
    return JSON.stringify({
      format: "stride-3",
      days: db.days,
      corrections: db.corrections || {},
      goal: db.goal,
      units: db.units,
      sleepGoal: db.sleepGoal,
    });
  }
  function lock() {
    clearTimeout(timer);
    session = null;
    prior = "";
    pending = false;
    $("vaultPass").value = $("vaultToken").value = $("vaultRepeat").value = "";
    announce("Locked. Unlock to resume automatic backups.");
  }
  async function upload() {
    clearTimeout(timer);
    if (!session || writing) return;
    const current = session,
      plain = snapshot();
    pending = false;
    if (prior === plain) return announce("No unsaved changes.");
    if (!Object.keys(db.days).length)
      return announce("Waiting for your first saved reading or note.");
    writing = true;
    announce("Encrypting on this device…");
    let message;
    try {
      const encrypted = await seal(
        current.key,
        current.salt,
        plain,
        "stride-data",
      );
      await check(current.token);
      if (current !== session) return;
      const result = await request(current.token, file, {
        message: "Update encrypted snapshot",
        content: b64(bytes(encrypted)),
        ...(current.sha ? { sha: current.sha } : {}),
      });
      if (!result?.content?.sha)
        throw Error("No upload confirmation. Unlock again.");
      current.sha = result.content.sha;
      if (current !== session) return;
      prior = plain;
      nativeStorage.setItem(lastKey, String(Date.now()));
      message =
        "Encrypted backup saved. Leave this page unlocked for automatic updates.";
    } catch (e) {
      message = e.message || "Backup failed. Retry when online.";
    } finally {
      writing = false;
      if (current === session) {
        const again = pending;
        pending = again || prior !== plain;
        announce(message);
        if (again) changed();
      } else lock();
    }
  }
  function changed() {
    if (!session || (snapshot() === prior && !writing)) return;
    pending = true;
    clearTimeout(timer);
    if (!writing) {
      announce("Changes pending. Keep Stride open until saved.");
      timer = setTimeout(upload, 4000);
    }
  }
  async function open() {
    if (opening || session || writing) return;
    opening = true;
    announce("Checking private repository…");
    const password = $("vaultPass").value;
    let token = $("vaultToken").disabled ? "" : $("vaultToken").value.trim();
    try {
      if (!crypto.subtle)
        throw Error("This browser does not support local encryption.");
      if (password.length < 16)
        throw Error("Use a passphrase of at least 16 characters.");
      if(replacing && !token)throw Error("Enter the new token or choose Use saved token.");
      if (!token && (imported || nativeStorage.getItem(savedKey))) {
        const env = imported || JSON.parse(nativeStorage.getItem(savedKey));
        token = await unseal(
          await derive(password, raw(env.salt)),
          env,
          "stride-access",
        );
      }
      if (!token.startsWith("github_pat_"))
        throw Error("Enter a fine-grained GitHub token for stride-vault.");
      await check(token);
      const meta = await request(token, file, undefined, "object+json");
      let env = null;
      if (meta) {
        if (!meta.sha || meta.size > 20000000)
          throw Error("Unexpected backup file. Nothing overwritten.");
        env = meta.content
          ? JSON.parse(text(raw(meta.content)))
          : await request(token, file + "?ref=main", undefined, "raw+json");
        if (!env) throw Error("Backup unavailable. Retry before saving.");
      } else if (password !== $("vaultRepeat").value)
        throw Error("For the first backup, repeat the same passphrase.");
      const salt = env ? raw(env.salt) : random(16),
        key = await derive(password, salt);
      let remote = null;
      if (env) {
        remote = JSON.parse(await unseal(key, env, "stride-data"));
        if (remote.format !== "stride-3" || !remote.days)
          throw Error("Invalid backup. Nothing overwritten.");
      }
      const accessSalt = random(16);
      const wrapped = await seal(
        await derive(password, accessSalt),
        accessSalt,
        token,
        "stride-access",
      );
      if (remote) {
        const next = JSON.parse(JSON.stringify(db));
        const fresh = !Object.keys(next.days).length;
        mergeHistory(remote, next.days);
        if (fresh) {
          next.goal = remote.goal || 8000;
          next.units = remote.units === "mi" ? "mi" : "km";
          next.sleepGoal = remote.sleepGoal;
          next.corrections = remote.corrections || {};
        }
        nativeStorage.setItem("stride-v1", JSON.stringify(next));
        db = next;
        if (!$("note").value) $("note").value = db.days[selected]?.note || "";
        $("sleepGoal").value = db.sleepGoal || 8;
        $("target").value = db.goal;
        $("units").value = db.units;
        render();
      }
      await remember(wrapped);
      $("vaultPass").value =
        $("vaultRepeat").value =
        $("vaultToken").value =
          "";
      session = { token, key, salt, sha: meta?.sha };
      prior = remote ? JSON.stringify(remote) : "";
      opening = false;
      announce(
        remote ? "Backup decrypted and merged." : "Ready for the first backup.",
      );
      await upload();
    } catch (e) {
      opening = false;
      announce(e.message || "Unlock failed. Check your connection.");
    }
  }
  function setup() {
    $("vaultOpen").onclick = open;
    $("vaultNow").onclick = upload;
    $("vaultLock").onclick = lock;
    $("changeToken").onclick=()=>{
      replacing=!replacing;$("vaultToken").value="";accessState();
    };
    $("exportAccess").onclick=async()=>{
      try{
        const envelope=JSON.parse(nativeStorage.getItem(savedKey));
        await nativeCall("share",{name:"stride-access.json",text:JSON.stringify({format:"stride-access-1",envelope})});
      }catch(e){announce(e.message)}
    };
    $("cancelAccess").onclick=()=>{imported=null;$("accessFile").value="";accessState()};
    $("accessFile").onchange=async()=>{
      const file=$("accessFile").files[0];if(!file||opening||writing)return;
      imported=null;
      try{
        if(file.size>16384)throw Error();
        const obj=JSON.parse(await file.text()),env=obj.envelope;
        if(obj.format!=="stride-access-1"||env.version!==1||raw(env.iv).length!==12||raw(env.salt).length!==16||raw(env.data).length<16)throw Error();
        imported=env;replacing=false;$("vaultToken").value="";
        announce("Unlock to verify the access file.");
      }catch{$("accessFile").value="";announce("Choose a valid Stride access file.")}
    };
    $("vaultForget").onclick=async()=>{
      if(!confirm("Remove saved GitHub access from this iPhone and its Keychain?"))return;
      try{await remember(null);lock();announce("Saved token removed from this iPhone.")}
      catch(e){announce(e.message)}
    };
    addEventListener("online", () => {
      if (session && pending) upload();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && pending) upload();
    });
    announce(
      nativeStorage.getItem(savedKey)
        ? "Enter your passphrase to unlock this session."
        : "Set up encrypted backups or restore an existing one.",
    );
  }
  return { setup, changed, lock, upload, forget:()=>remember(null), working: () => opening || writing };
})();
