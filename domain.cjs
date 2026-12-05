const imageResources = require("./image-resources.cjs");
const fs = require("node:fs");
const { randomBytes, createHash, createHmac } = require("node:crypto");
const { validateCSSPolicy, validateCSSFilename } = require("./css-policy.cjs");
const MAX_STUDENTS = 120;
const { BUILTIN_HTML } = require("./preview.js");
const digest = (value) => createHash("sha256").update(value).digest("hex");
function rasterSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
    return { type: "png", width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) return null;
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2 || offset + 2 + length > buffer.length) return null;
      if (marker >= 0xc0 && marker <= 0xc3) {
        return { type: "jpeg", height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
    return null;
  }
  return null;
}
class Classroom {
  constructor(file, clock = Date.now, options = {}) {
    this.inactiveMs = options.inactiveMs ?? 300000;
    this.confirmMs = options.confirmMs ?? 15000;
    this.maxReceipts = options.maxReceipts ?? 6000;
    this.maxReceiptsPerIdentity = options.maxReceiptsPerIdentity ?? 64;
    this.draftReceiptWindow = options.draftReceiptWindow ?? 16;
    this.receiptRetentionMs = options.receiptRetentionMs ?? 30 * 60 * 1000;
    this.file = file;
    this.clock = clock;
    this.listeners = new Set();
    this.pendingRemovals = [];
    this.receiptContext = null;
    this.replayed = false;
    try {
      this.s = fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file))
        : { classes: [], library: [] };
    } catch (error) {
      if (!fs.existsSync(file + ".bak")) throw error;
      this.s = JSON.parse(fs.readFileSync(file + ".bak"));
      this.recovered = true;
      fs.copyFileSync(file, file + ".corrupt");
      fs.copyFileSync(file + ".bak", file);
    }
    this.s.revision ||= 0;
    this.s.receipts ||= {};
    this.s.joinCapabilities ||= {};
    // Stable, teacher-side opaque identity reference used to scope durable
    // pending work across sessions/restarts without exposing the record key.
    this.s.identitySalt ||= randomBytes(32).toString("hex");
    for (const c of this.s.classes) {
      // Legacy saves default to the ordinary 10s countdown.
      if (!Number.isSafeInteger(c.checkDurationSeconds) || c.checkDurationSeconds < 1)
        c.checkDurationSeconds = 10;
      c.retiredSessions ||= {};
      for (const token of Object.values(c.sessions || {}))
        c.retiredSessions[digest(token)] = true;
      c.sessions = {};
      c.presence = {};
      c.challenges = {};
      for (const id of Object.keys(c.students || {}))
        if (
          c.exercises.some(
            (e) =>
              Object.hasOwn(e.drafts, id) || Object.hasOwn(e.submissions, id),
          ) ||
          c.attendance.some((a) => Object.hasOwn(a.confirmations, id))
        )
          this.identitySnapshot(c, id);
    }
    this.tick();
  }
  recordFirstJoin(c, id) {
    c.firstJoinOrder ||= {};
    for(const [identity] of Object.entries(c.presence || {}).sort((a,b)=>a[1].joined-b[1].joined))
      if(!c.firstJoinOrder[identity])c.firstJoinOrder[identity]=Object.keys(c.firstJoinOrder).length+1;
    if(!c.firstJoinOrder[id])c.firstJoinOrder[id]=Object.keys(c.firstJoinOrder).length+1;
  }
  identitySnapshot(c, id) {
    c.identityArchive ||= {};
    for (const round of [
      ...c.exercises.filter((e) => !e.closed),
      ...c.attendance.filter((a) => !a.closed),
    ]) {
      round.participants ||= [...c.roster];
      if (!round.participants.includes(id)) round.participants.push(id);
    }
    c.identityArchive[id] ||= structuredClone(
      c.students?.[id] || c.unmatched?.[id] || { studentId: id, name: null },
    );
  }
  isRetired(c, token) {
    return typeof token === "string" && !!c.retiredSessions?.[digest(token)];
  }
  thumbnailFor(classroom, exercise, student) {
    const c = this.s.classes.find((item) => item.id === classroom);
    const e = c?.exercises.find((item) => item.id === exercise);
    const answer = e?.submissions?.[student];
    const image = c?.thumbnails?.[exercise]?.[student];
    return image && answer && image.version === answer.version ? image : null;
  }
  counts(c) {
    const keys = Object.keys(c.sessions);
    const unknown = keys.filter((id) => !!c.unmatched?.[id]).length;
    return {
      roster: c.roster.length,
      historicalUnknown: Object.keys(c.unmatched || {}).length,
      activeKnown: keys.length - unknown,
      activeUnknown: unknown,
      total: keys.length,
      remaining: MAX_STUDENTS - keys.length,
      limit: MAX_STUDENTS,
    };
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(event) {
    for (const listener of this.listeners)
      try {
        listener(event);
      } catch {}
  }
  recordRemoval(c, id, reason, revoke = true) {
    if (!Object.hasOwn(c.sessions, id)) return false;
    const token = c.sessions[id],
      participantId = c.presence?.[id]?.participantId || crypto.randomUUID();
    c.retiredSessions ||= {};
    c.retiredSessions[digest(token)] = true;
    delete c.sessions[id];
    delete c.presence?.[id];
    delete c.challenges?.[id];
    if (revoke)
      for (const record of Object.values(c.resume || {}))
        if (record.id === id) record.revoked = true;
    c.events ||= [];
    const event = {
      id: crypto.randomUUID(),
      type: "participant-removal",
      classroomId: c.id,
      participantId,
      recordId: id,
      sessionGeneration: digest(token),
      reason,
      at: this.clock(),
    };
    c.events.push(event);
    this.pendingRemovals.push({ kind: "removal", ...event });
    return true;
  }
  admit(c, token) {
    if (Object.keys(c.sessions).length < MAX_STUDENTS) return;
    const now = this.clock();
    c.presence ||= {};
    c.challenges ||= {};
    const candidates = Object.keys(c.sessions)
      .filter((id) => c.unmatched?.[id])
      .map((id) => ({ id, ...c.presence[id] }))
      .filter(
        (p) =>
          (!(p.pendingSave || p.submitting) || now >= (p.activityGuardUntil || 0)) &&
          now - (p.lastActivity ?? p.joined ?? now) >= this.inactiveMs,
      );
    candidates.sort((a, b) => {
      const rank = (p) =>
        now - (p.lastSeen ?? p.joined ?? now) >= this.inactiveMs
          ? 0
          : !p.meaningful
            ? 1
            : 2;
      return (
        rank(a) - rank(b) ||
        (a.lastActivity ?? a.joined) - (b.lastActivity ?? b.joined)
      );
    });
    for (const p of candidates) {
      const challenge = c.challenges[p.id];
      const disconnected =
        now - (p.lastSeen ?? p.joined ?? now) >= this.inactiveMs;
      if (
        !disconnected &&
        (!challenge || challenge.token !== c.sessions[p.id])
      ) {
        c.challenges[p.id] = {
          token: c.sessions[p.id],
          until: now + this.confirmMs,
          id: crypto.randomUUID(),
        };
        return "Attendance confirmation pending";
      }
      if (!disconnected && now < challenge.until)
        return "Attendance confirmation pending";
      // Rechecked synchronously in the same authority transaction as admission.
      this.recordRemoval(c, p.id, "inactive-unknown");
      return;
    }
    throw Error("Classroom full");
  }
  issueResume(c, id) {
    const credential = randomBytes(32).toString("hex");
    c.resume ||= {};
    c.resume[digest(credential)] = { id, revoked: false };
    return credential;
  }
  validateSource(source) {
    if (source === undefined || source === null) return;
    const c = this.s.classes.find((c) => c.id === source.classroom);
    const e = c?.exercises.find((e) => e.id === source.exercise);
    if (
      !e ||
      typeof source.student !== "string" ||
      !Object.hasOwn(e.submissions, source.student)
    )
      throw Error("Invalid correction source");
  }
  receiptFor(key) {
    return this.s.receipts?.[key] || null;
  }
  identityRef(id) {
    return createHmac("sha256", this.s.identitySalt)
      .update(String(id))
      .digest("hex")
      .slice(0, 32);
  }
  // Receipt retention is operation-aware:
  // - A draft retry is safe only while it is still newer than the current
  //   draft; the draft version guard fences older drafts, so the newest
  //   `draftReceiptWindow` receipts per identity are enough for lost ACKs.
  // - Submit/confirm/present receipts are retained for the full retry horizon;
  //   their operations are immutable or idempotent, so compacting beyond the
  //   per-identity cap cannot duplicate work.
  // - The global bound never evicts an unexpired receipt to make room: it
  //   fails closed and the caller reports COMMIT_UNCONFIRMED.
  pruneReceipts(identityKey, now) {
    const receipts = this.s.receipts || {};
    for (const [key, entry] of Object.entries(receipts)) {
      if (!entry || now - (entry.at || 0) > this.receiptRetentionMs)
        delete receipts[key];
    }
    if (identityKey) {
      const ordered = Object.entries(receipts);
      const newestFirst = (left, right) =>
        (right[1].at || 0) - (left[1].at || 0) ||
        (right[2] || 0) - (left[2] || 0);
      const drafts = ordered
        .map((entry, index) => [...entry, index])
        .filter(
          ([, entry]) =>
            entry.identityKey === identityKey && entry.operation === "draft",
        )
        .sort(newestFirst);
      for (const [key] of drafts.slice(this.draftReceiptWindow))
        delete receipts[key];
      const others = ordered
        .map((entry, index) => [...entry, index])
        .filter(
          ([, entry]) =>
            entry.identityKey === identityKey && entry.operation !== "draft",
        )
        .sort(newestFirst);
      for (const [key] of others.slice(this.maxReceiptsPerIdentity))
        delete receipts[key];
    }
    const remaining = Object.keys(receipts).length;
    if (remaining >= this.maxReceipts) {
      const error = Error("Receipt retention exhausted");
      error.retention = true;
      throw error;
    }
  }
  issueJoinCapability({ classroomId, route = "", expiresAt, maxActive = 4 }) {
    const current = this.s.classes.at(-1);
    if (!current || current.ended || current.id !== classroomId)
      throw Error("No active classroom");
    if (!Number.isFinite(expiresAt) || expiresAt <= this.clock())
      throw Error("Invalid join capability expiry");
    const token = randomBytes(32).toString("hex");
    const before = structuredClone(this.s);
    try {
      this.s.joinCapabilities ||= {};
      const now = this.clock();
      for (const [key, capability] of Object.entries(this.s.joinCapabilities))
        if (
          capability.classroomId !== classroomId ||
          capability.revoked ||
          now > capability.expiresAt
        )
          delete this.s.joinCapabilities[key];
      const active = Object.entries(this.s.joinCapabilities)
        .filter(([, capability]) => capability.classroomId === classroomId)
        .sort((left, right) => (left[1].createdAt || 0) - (right[1].createdAt || 0));
      for (const [key] of active.slice(
        0,
        Math.max(0, active.length - maxActive + 1),
      ))
        delete this.s.joinCapabilities[key];
      this.s.joinCapabilities[digest(token)] = {
        classroomId,
        route: typeof route === "string" ? route.slice(0, 128) : "",
        createdAt: now,
        expiresAt,
      };
      this.save();
      return token;
    } catch (error) {
      this.s = before;
      throw error;
    }
  }
  joinCapability(token, { classroomId, route } = {}) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
    const capability = this.s.joinCapabilities?.[digest(token)];
    if (!capability || capability.revoked || this.clock() > capability.expiresAt)
      return null;
    if (classroomId && capability.classroomId !== classroomId) return null;
    if (route !== undefined && capability.route !== route) return null;
    return capability;
  }
  revokeJoinCapabilities(classroomId) {
    let changed = false;
    for (const capability of Object.values(this.s.joinCapabilities || {}))
      if (!classroomId || capability.classroomId === classroomId)
        if (!capability.revoked) {
          capability.revoked = true;
          changed = true;
        }
    if (changed) this.save();
    return changed;
  }
  stateSnapshot() {
    const snapshot = structuredClone(this.s);
    delete snapshot.resourceBlobs;
    for (const classroom of snapshot.classes || []) delete classroom.thumbnails;
    return snapshot;
  }
  save() {
    const receipt = this.receiptContext;
    if (receipt && !receipt.applied) {
      this.s.receipts ||= {};
      this.s.receipts[receipt.key] = {
        digest: receipt.digest,
        operation: receipt.operation,
        at: this.clock(),
        revision: (this.s.revision || 0) + 1,
        classroomId: receipt.classroomId || "",
        identityKey: receipt.identityKey || "",
        ...(receipt.operation.startsWith("admin") ? { audit: structuredClone(this.current().maintenanceAudit.at(-1)) } : {}),
      };
      receipt.applied = true;
      try {
        // Prune after inserting so each identity keeps exactly its window.
        this.pruneReceipts(receipt.identityKey, this.clock());
      } catch (error) {
        delete this.s.receipts[receipt.key];
        throw error;
      }
    }
    this.s.revision = (this.s.revision || 0) + 1;
    let data;
    try {
      data = JSON.stringify(this.s);
      const fd = fs.openSync(this.file + ".tmp", "w");
      try {
        fs.writeFileSync(fd, data);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (fs.existsSync(this.file))
        fs.copyFileSync(this.file, this.file + ".bak");
      fs.renameSync(this.file + ".tmp", this.file);
    } catch (error) {
      error.persistence = true;
      throw error;
    }
    const revision = this.s.revision,
      removals = this.pendingRemovals;
    this.pendingRemovals = [];
    this.emit({
      kind: "change",
      classroomId: this.s.classes.at(-1)?.id,
      revision,
    });
    for (const removal of removals)
      this.emit({ ...removal, revision });
  }
  resourcePermission(c,id,hash) {
    return c.exercises.some(e=>[e.drafts?.[id],e.submissions?.[id]].some(d=>(d?.resources?.entries||[]).some(r=>r.sha256===hash))) || (c.resourcePermissions?.[id]||[]).includes(hash) || (c.materials||[]).some(m=>m.sha256===hash) || c.exercises.some(e=>(e.resources?.entries||[]).some(r=>r.sha256===hash));
  }
  resourceCommand(op,a,identity) {
    const c=identity?this.current():(this.s.classes.at(-1)||{exercises:[]}),id=identity?.id||"teacher";
    if(identity && c.sessions[id]!==identity.token)throw Error("Invalid session");
    const blobs=this.s.resourceBlobs||={}; c.resourcePermissions||={};
    const permitted=h=>id==="teacher"?!!blobs[h]:this.resourcePermission(c,id,h);
    if(op==="resourceMissing") {
      if(!Array.isArray(a.hashes)||a.hashes.length>30||a.hashes.some(h=>!/^[a-f\d]{64}$/.test(h)))throw Error("Invalid resource hashes");
      if(!a.resources)return {missing:a.hashes.filter(h=>!permitted(h))};
      const items=a.resources,states={};
      if(!Array.isArray(items)||items.length>30)throw Error("Invalid resource metadata");
      this.resourceClaims||=new Map();c.resourceEligibility||={};
      for(const meta of items){
        const h=meta.sha256;if(!a.hashes.includes(h)||!Number.isSafeInteger(meta.length)||meta.length<1||meta.length>imageResources.MAX||!["image/png","image/jpeg","image/gif","image/webp"].includes(meta.mime))throw Error("Invalid resource metadata");
        const key=c.id+":"+h,b=blobs[h];
        const sameClass=Object.values(c.resourcePermissions).some(list=>list.includes(h))||Object.values(c.resourceEligibility).some(list=>list.includes(h))||(c.materials||[]).some(m=>m.sha256===h)||c.exercises.some(e=>(e.resources?.entries||[]).some(r=>r.sha256===h));
        if(b&&(sameClass||id==="teacher")&&meta.length===b.length&&meta.mime===b.mime){const eligible=c.resourceEligibility[id]||=[];if(!eligible.includes(h))eligible.push(h);states[h]='existing';continue;}
        let claim=this.resourceClaims.get(key);
        if(claim&&(this.clock()-claim.at>15000||(claim.owner!=='teacher'&&c.sessions[claim.owner]!==claim.token))){this.resourceClaims.delete(key);this.resourceUploads?.delete(key);claim=null;}
        if(!claim){claim={owner:id,token:identity?.token,at:this.clock()};this.resourceClaims.set(key,claim);}
        states[h]=claim.owner===id?'needed':'pending';
      }
      this.save();return {states,missing:Object.keys(states).filter(h=>states[h]==='needed')};
    }
    if(op==="resourcePut") {
      if(typeof a.data!=="string"||a.data.length>940000)throw Error("Image too large");
      const chunk=Buffer.from(a.data,"base64");
      if(chunk.length>131072||!Number.isInteger(a.total)||a.total<1||a.total>imageResources.MAX||!Number.isInteger(a.offset)||a.offset<0||a.offset+chunk.length>a.total||!/^[a-f\d]{64}$/.test(a.sha256))throw Error("Invalid image chunk");
      if(blobs[a.sha256]&&(permitted(a.sha256)||(c.resourceEligibility?.[id]||[]).includes(a.sha256)))return {complete:true,...blobs[a.sha256],data:undefined};
      this.resourceUploads||=new Map();const key=c.id+":"+a.sha256,now=this.clock();
      const claim=this.resourceClaims?.get(key);if(claim&&claim.owner!==id)return {complete:false,pending:true};
      if(claim)claim.at=now;
      for(const [k,v] of this.resourceUploads)if(now-v.at>120000)this.resourceUploads.delete(k);
      let pending=this.resourceUploads.get(key);
      if(a.offset===0&&!pending){if(this.resourceUploads.size>=120)throw Error("Image upload busy");pending={at:now,total:a.total,parts:[],length:0};this.resourceUploads.set(key,pending);}
      if(!pending||pending.total!==a.total)throw Error("Image upload expired; retry");
      if(a.offset<pending.length)return {complete:false,offset:pending.length};
      if(a.offset!==pending.length)throw Error("Image chunk out of order");
      pending.parts.push(chunk);pending.length+=chunk.length;pending.at=now;
      if(pending.length<a.total)return {complete:false,offset:pending.length};
      this.resourceUploads.delete(key);
      const bytes=Buffer.concat(pending.parts),meta=imageResources.image(bytes);
      if(meta.sha256!==a.sha256)throw Error("Image hash mismatch");
      if(!blobs[meta.sha256]&&[...new Set(Object.values(c.resourcePermissions).flat())].reduce((n,h)=>n+(blobs[h]?.length||0),0)+bytes.length>64*1024*1024)throw Error("本课堂图片资源超过 64 MB，请使用较小图片");
      blobs[meta.sha256]||={...meta,data:bytes.toString("base64")};
      const access=c.resourcePermissions[id]||=[];if(!access.includes(meta.sha256))access.push(meta.sha256);
      this.resourceClaims?.delete(key);
      this.save();return {complete:true,...meta};
    }
    if(op==="resourceGet") {
      if(!permitted(a.sha256))throw Error("Resource not authorized");
      const blob=blobs[a.sha256];
      if(blob)return structuredClone(blob);
      const material=(c.materials||[]).find(m=>m.sha256===a.sha256);
      if(!material)throw Error("Resource unavailable");return {...imageResources.image(Buffer.from(material.data,"base64")),data:material.data};
    }
    throw Error("Unknown resource operation");
  }
  snapshotResources(a,c,id,allowMissing=false) {
    const map=imageResources.checkMap(a.resources);
    let refs;try{refs=imageResources.references(a);}catch(error){if(!allowMissing)throw error;return {...map,missing:[error.message]};}
    const entries=a.collect===true?map.entries:map.entries.filter(e=>refs.includes(e.ref));
    const missing=refs.filter(ref=>!entries.some(e=>e.ref===ref));
    for(const e of entries){let b=this.s.resourceBlobs?.[e.sha256];if(!b&&c){const m=(c.materials||[]).find(m=>m.sha256===e.sha256);if(m?.data){this.s.resourceBlobs||={};b=this.s.resourceBlobs[e.sha256]={...imageResources.image(Buffer.from(m.data,"base64")),data:m.data};}}if(!b || b.length!==e.length || b.mime!==e.mime || (id && !this.resourcePermission(c,id,e.sha256)&&!(c.resourceEligibility?.[id]||[]).includes(e.sha256)))missing.push(e.ref);}
    if(missing.length&&!allowMissing)throw Error("缺少图片："+[...new Set(missing)].join("、"));
    return {version:1,entries,missing:[...new Set(missing)]};
  }
  validateDefinition(a) {
    if (a.css && Object.hasOwn(a, "cssFilename"))
      validateCSSFilename(a.cssFilename);
    if (
      typeof a.title !== "string" ||
      !a.title.trim() ||
      a.title.length > 10000
    )
      throw Error("Exercise instructions required");
    if (!(Number.isFinite(a.minutes) && a.minutes > 0 && a.minutes <= 240))
      throw Error("Invalid duration");
    if (
      typeof a.html !== "string" ||
      typeof a.css !== "string" ||
      a.html.length + a.css.length > 200000
    )
      throw Error("Invalid template");
  }
  current() {
    const c = this.s.classes.at(-1);
    if (!c || c.ended) throw Error("No active classroom");
    return c;
  }
  // Imports a validated classroom archive as a finished historical record. The
  // current classroom always stays last so `classes.at(-1)` remains the live one,
  // and an archive can never replace an existing classroom identity.
  importHistory(record) {
    if (!record || typeof record !== "object" || Array.isArray(record))
      throw Error("Invalid classroom archive");
    if (typeof record.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(record.id))
      throw Error("Invalid classroom id");
    if (typeof record.title !== "string" || !record.title.trim())
      throw Error("Classroom title required");
    if (!record.ended) throw Error("Only ended classrooms can be imported");
    const classes = (this.s.classes ||= []);
    if (classes.some((item) => item.id === record.id))
      throw Error("Classroom already exists");
    if (classes.length >= 200) throw Error("Too many classrooms");
    const clone = structuredClone(record);
    this.s.resourceBlobs||={};
    for(const [hash,blob] of Object.entries(clone.resourceBlobs||{})){
      const meta=imageResources.image(Buffer.from(blob.data||"","base64"));
      if(meta.sha256!==hash||meta.mime!==blob.mime||meta.length!==blob.length)throw Error("Archive image hash mismatch");
      this.s.resourceBlobs[hash]||=blob;
    }
    delete clone.resourceBlobs;
    clone.importedAt = this.clock();
    const last = classes.at(-1);
    if (last && !last.ended) classes.splice(classes.length - 1, 0, clone);
    else classes.push(clone);
    this.save();
    return this.stateSnapshot();
  }
  noteCheckPresence(c, id, event) {
    for (const check of c.checks || []) {
      if (!check.participants?.includes(id)) continue;
      if (event === "leave") check.lastDisconnectAt ||= {};
      else check.lastJoinAt ||= {};
      check[event === "leave" ? "lastDisconnectAt" : "lastJoinAt"][id] = this.clock();
    }
  }
  markCheckPresence(id, event) {
    const c = this.s.classes.at(-1);
    if (!c || c.ended || !id) return;
    this.finalizeChecks(c);
    this.noteCheckPresence(c, id, event === "leave" ? "leave" : "join");
    this.save();
  }
  finalizeChecks(c) {
    let changed = false;
    for (const check of c.checks || []) {
      if (check.finalized || this.clock() < check.until) continue;
      check.outcomes = {};
      for (const id of check.participants) {
        if (check.confirmed[id]) check.outcomes[id] = "confirmed";
        else if (check.declined[id]) check.outcomes[id] = "declined";
        else {
          const lastJoin = check.lastJoinAt?.[id] || 0;
          const lastLeave = check.lastDisconnectAt?.[id] || 0;
          const disconnectedAtDeadline = lastLeave > 0 && lastLeave <= check.until &&
            !(lastJoin > lastLeave && lastJoin <= check.until);
          if (check.delivered[id] && !disconnectedAtDeadline) check.outcomes[id] = "missed";
          else check.outcomes[id] = "unknown";
        }
      }
      check.finalized = this.clock();
      check.outcomeAt=Object.fromEntries(check.participants.map(id=>[id,check.confirmed[id]||check.declined[id]||check.until]));
      changed = true;
    }
    return changed;
  }
  tick() {
    let checksChanged = false;
    for (const c of this.s.classes) {
      if (this.finalizeChecks(c)) checksChanged = true;
      for (const round of c.attendance || []) {
        if (!round.closed && Number.isSafeInteger(round.until) && this.clock() >= round.until) {
          round.closed = round.until;
          checksChanged = true;
        }
      }
    }
    if (checksChanged) this.save();
    if (
      !this.s.classes.some((c) =>
        c.exercises.some(
          (e) =>
            !e.closed &&
            (this.clock() >= e.deadline ||
              (e.collecting && this.clock() >= e.collectDeadline)),
        ),
      )
    )
      return;
    const before = structuredClone(this.s);
    let changed = false;
    for (const c of this.s.classes)
      for (const e of c.exercises) {
        if (e.closed) continue;
        if (!e.collecting && this.clock() >= e.deadline) {
          this.beginCollect(e, e.deadline);
          changed = true;
        }
        if (e.collecting && this.clock() >= e.collectDeadline) {
          this.close(e);
          changed = true;
        }
      }
    if (changed) {
      try {
        this.save();
      } catch (error) {
        this.s = before;
        throw error;
      }
    }
  }
  // Freeze the answer window and give online students a short, bounded transport
  // window to push the editor content they already typed. This never extends the
  // answer time: the exercise deadline/early stop still governs the content.
  beginCollect(e, start = this.clock()) {
    if (e.closed || e.collecting) return;
    e.collecting = start;
    e.collectDeadline = start + 5000;
  }
  close(e) {
    for (const [id, d] of Object.entries(e.drafts))
      if (!e.submissions[id])
        e.submissions[id] = { ...d, at: this.clock(), automatic: true };
    e.closed = true;
  }
  act(op, a = {}, options = {}) {
    this.tick();
    this.replayed = false;
    // Outcome classification for the transport layer: a repeated submit of an
    // immutable snapshot is confirmed but not a new durable mutation.
    this.lastOutcome = null;
    if (op === "state") return this.stateSnapshot();
    const key = options.receiptKey;
    if (key) {
      const prior = this.s.receipts?.[key];
      if (prior) {
        if (options.digest && prior.digest !== options.digest)
          throw Error("Operation conflict");
        this.replayed = true;
        return this.stateSnapshot();
      }
    }
    const before = structuredClone(this.s);
    this.receiptContext = key
      ? {
          key,
          digest: options.digest || "",
          operation: op,
          identityKey: options.identityKey || "",
          classroomId: options.classroomId || "",
          applied: false,
        }
      : null;
    try {
      return this.perform(op, a);
    } catch (error) {
      this.s = before;
      throw error;
    } finally {
      this.receiptContext = null;
      this.pendingRemovals = [];
    }
  }
  perform(op, a = {}) {
    if (!a || typeof a !== "object" || Array.isArray(a))
      throw Error("Invalid arguments");
    const operations = [
      "state",
      "create",
      "prepare",
      "roster",
      "importRoster",
      "join",
      "joinUnknown",
      "resume",
      "activity",
      "present",
      "heartbeat",
      "disconnect",
      "attendance",
      "setCheckDuration",
      "closeAttendance",
      "confirm",
      "check",
      "checkAck",
      "checkRespond",
      "thumbnailUpload",
      "addMaterial",
      "getMaterial",
      "windowPolicy",
      "setVersion",
      "adminConnection",
      "adminAttendance",
      "adminCheck",
      "adminWindow",
      "adminSubmission",
      "publish",
      "end",
      "stop",
      "draft",
      "submit",
      "deleteDefinition",
    ];
    if (!operations.includes(op)) throw Error("Unknown operation");
    this.tick();
    if (op === "state") return this.stateSnapshot();
    if (
      (op === "prepare" || op === "publish") &&
      a.cssPolicy !== undefined &&
      !["choice", "internal", "external"].includes(a.cssPolicy)
    )
      throw Error("Invalid CSS policy");
    if ((op === "publish" || op === "prepare") && a.startMode !== undefined) {
      if (!["blank", "builtin", "custom"].includes(a.startMode))
        throw Error("Invalid template");
      if (a.startMode === "blank") a = { ...a, html: "", css: "" };
      if (a.startMode === "builtin") a = { ...a, html: BUILTIN_HTML, css: "" };
    }
    if (op === "create") {
      if (
        typeof a.title !== "string" ||
        !a.title.trim() ||
        a.title.length > 10000
      )
        throw Error("Classroom title required");
      if (this.s.classes.at(-1) && !this.s.classes.at(-1).ended)
        throw Error("End current classroom first");
      this.s.classes.push({
        id: crypto.randomUUID(),
        title: a.title,
        roster: [],
        sessions: {},
        attendance: [],
        checks: [],
        materials: [],
        windowPolicy: { global: true, onTop: true, overrides: {} },
        checkDurationSeconds: 10,
        teacherVersion: typeof a.teacherVersion === "string" ? a.teacherVersion.slice(0, 40) : "",
        studentVersions: {},
        maintenanceAudit: [],
        adminConnection: {},
        adminWindow: {},
        exercises: [],
      });
    } else if (op === "prepare") {
      this.validateDefinition(a);
      this.validateSource(a.source);
      this.s.library.push({ ...a, resources:this.snapshotResources(a,null,null), id: crypto.randomUUID() });
    } else if (op === "deleteDefinition") {
      this.s.library = this.s.library.filter((x) => x.id !== a.definition);
    } else {
      const c = this.current();
      if (a.classroom && a.classroom !== c.id) throw Error("Invalid session");
      if (op === "importRoster") {
        if (!Array.isArray(a.records) || a.records.length > MAX_STUDENTS)
          throw Error("Invalid roster records");
        const ids = new Set(),
          students = {},
          keys = [];
        for (const record of a.records) {
          const id = record.id == null || record.id === "" ? null : record.id;
          const name =
            record.name == null || record.name === "" ? null : record.name;
          if (id !== null && (typeof id !== "string" || !/^\d{1,32}$/.test(id)))
            throw Error("Invalid or duplicate student IDs");
          if (name !== null && (typeof name !== "string" || name.length > 200))
            throw Error("Invalid student name");
          if (id !== null && ids.has(id))
            throw Error("Invalid or duplicate student IDs");
          if (id !== null) ids.add(id);
          const key = id || "unknown:" + crypto.randomUUID();
          keys.push(key);
          students[key] = { studentId: id, name };
        }
        c.roster = keys;
        c.students = students;
      } else if (op === "roster") {
        if (typeof a.text !== "string") throw Error("Roster must be text");
        const ids = a.text.split(/[\s,;]+/).filter(Boolean);
        if (
          ids.some((x) => !/^\d{1,32}$/.test(x)) ||
          new Set(ids).size !== ids.length
        )
          throw Error("Invalid or duplicate student IDs");
        if (ids.length > MAX_STUDENTS) throw Error("Maximum 120");
        c.roster = ids;
        c.students = Object.fromEntries(
          ids.map((id) => [id, { studentId: id, name: null }]),
        );
      } else if (op === "joinUnknown") {
        if (typeof a.token !== "string" || !a.token || a.token.length > 256)
          throw Error("Invalid session token");
        const claimedId =
            typeof a.claimedId === "string"
              ? a.claimedId.trim().slice(0, 200)
              : "",
          claimedName =
            typeof a.claimedName === "string"
              ? a.claimedName.trim().slice(0, 200)
              : "";
        if (this.isRetired(c, a.token)) throw Error("Invalid session");
        const existing = Object.keys(c.sessions).find(
          (id) => c.sessions[id] === a.token,
        );
        if (existing) return { identityId: existing };
        const pending = this.admit(c, a.token);
        if (pending) {
          this.save();
          return { admissionPending: true };
        }
        c.unmatched ||= {};
        const key = "unmatched:" + crypto.randomUUID();
        const number = Object.keys(c.unmatched).length + 1;
        c.unmatched[key] = {
          label: "未知" + number + "号",
          claimedId,
          claimedName,
          created: this.clock(),
        };
        c.sessions[key] = a.token;
        c.presence ||= {};
        c.presence[key] = {
          participantId: crypto.randomUUID(),
          joined: this.clock(),
          lastActivity: this.clock(),
          lastSeen: this.clock(),
        };
        this.recordFirstJoin(c, key);
        this.identitySnapshot(c, key);
        const resumeCredential = this.issueResume(c, key);
        this.save();
        return { identityId: key, resumeCredential };
      } else if (op === "join") {
        if (typeof a.token !== "string" || !a.token || a.token.length > 256)
          throw Error("Invalid session token");
        if (!/^\d{1,32}$/.test(a.id) || !c.roster.includes(a.id))
          throw Error("ID is not on roster");
        if (c.sessions[a.id] && c.sessions[a.id] !== a.token)
          throw Error("ID already has a session");
        if (!c.sessions[a.id]) {
          const pending = this.admit(c, a.token);
          if (pending) {
            this.save();
            return { admissionPending: true };
          }
          c.presence ||= {};
          c.presence[a.id] = {
            participantId: crypto.randomUUID(),
            joined: this.clock(),
            lastActivity: this.clock(),
            lastSeen: this.clock(),
            meaningful: true,
          };
        }
        if (this.isRetired(c, a.token)) throw Error("Invalid session");
        c.sessions[a.id] = a.token;
        this.recordFirstJoin(c, a.id);
        this.identitySnapshot(c, a.id);
      } else if (op === "resume") {
        if (
          typeof a.credential !== "string" ||
          !/^[a-f0-9]{64}$/.test(a.credential) ||
          a.classroom !== c.id ||
          typeof a.token !== "string" ||
          !a.token ||
          a.token.length > 256
        )
          throw Error("Invalid resume credential");
        if (this.isRetired(c, a.token)) throw Error("Invalid session");
        const record = c.resume?.[digest(a.credential)];
        if (!record || record.revoked) throw Error("Invalid resume credential");
        if (c.sessions[record.id] && c.sessions[record.id] !== a.token)
          throw Error("Identity already active");
        if (!c.sessions[record.id]) {
          const pending = this.admit(c, a.token);
          if (pending) {
            this.save();
            return { admissionPending: true };
          }
          c.sessions[record.id] = a.token;
          c.presence ||= {};
          c.presence[record.id] = {
            participantId: crypto.randomUUID(),
            joined: this.clock(),
            lastSeen: this.clock(),
            lastActivity: this.clock(),
          };
        }
        this.recordFirstJoin(c, record.id);
        this.save();
        return { identityId: record.id };
      } else if (["activity", "heartbeat", "present"].includes(op)) {
        if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
        c.presence ||= {};
        const p = (c.presence[a.id] ||= {
          joined: this.clock(),
          lastActivity: this.clock(),
        });
        p.lastSeen = this.clock();
        if (
          op === "present" &&
          (typeof a.challenge !== "string" ||
            a.challenge !== c.challenges?.[a.id]?.id)
        )
          throw Error("Invalid presence challenge");
        if (op !== "heartbeat") {
          p.lastActivity = this.clock();
          p.meaningful = true;
          delete c.challenges?.[a.id];
        }
        if (op === "activity" || op === "heartbeat" && typeof a.pendingSave === "boolean") {
          const pendingSave = a.pendingSave === true;
          const submitting = a.submitting === true;
          if (pendingSave && !p.pendingSave || submitting && !p.submitting)
            p.activityGuardUntil = this.clock() + this.confirmMs;
          if (!pendingSave && !submitting) delete p.activityGuardUntil;
          p.pendingSave = pendingSave;
          p.submitting = submitting;
        }
        // A presence response clears a seat challenge; keep that decision
        // durable so a crash cannot resurrect a resolved challenge.
        if (op === "present") this.save();
        return;
      } else if (op === "disconnect") {
        if (a.token && c.sessions[a.id] !== a.token)
          throw Error("Session mismatch");
        this.recordRemoval(c, a.id, a.reason || "released", a.revoke !== false);
      } else if (op === "setCheckDuration") {
        const seconds = a.seconds;
        if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 86400 ||
            !Number.isSafeInteger(this.clock() + seconds * 1000))
          throw Error("Invalid check duration");
        c.checkDurationSeconds = seconds;
      } else if (op === "attendance") {
        const started = this.clock();
        for (const check of c.attendance)
          if (!check.closed) check.closed = started;
        c.attendance.push({
          id: crypto.randomUUID(),
          started,
          until: started + c.checkDurationSeconds * 1000,
          confirmations: {},
          participants: [...new Set([...c.roster, ...Object.keys(c.sessions)])],
        });
      } else if (op === "closeAttendance") {
        const check = c.attendance.find((x) => x.id === a.check);
        if (!check) throw Error("Unknown attendance check");
        check.closed = this.clock();
      } else if (op === "confirm") {
        if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
        const check = a.check
          ? c.attendance.find((x) => x.id === a.check)
          : c.attendance.at(-1);
        if (!check || check.closed) throw Error("No open attendance check");
        if (Number.isSafeInteger(check.until) && this.clock() >= check.until)
          throw Error("Attendance check expired");
        c.presence[a.id].lastActivity = this.clock();
        c.presence[a.id].meaningful = true;
        delete c.challenges?.[a.id];
        if (!Object.hasOwn(check.confirmations, a.id))
          check.confirmations[a.id] = this.clock();
      } else if (op === "thumbnailUpload") {
        const exercise = c.exercises.find((item) => item.id === a.exercise);
        if (!exercise || !exercise.submissions[a.id]) throw Error("Submission unavailable");
        if (exercise.submissions[a.id].version !== a.version) throw Error("Thumbnail submission version mismatch");
        if (typeof a.image !== "string" || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(a.image))
          throw Error("Invalid thumbnail image");
        // Complete encoded data URL bound, matching native upload and WPF output.
        if (Buffer.byteLength(a.image, "utf8") > 180 * 1024) throw Error("Thumbnail image exceeds bound");
        const encoded = a.image.split(",")[1] || "";
        const bytes = Buffer.from(encoded, "base64");
        if (!bytes.length || bytes.length > 180 * 1024) throw Error("Thumbnail image exceeds bound");
        const raster = rasterSize(bytes);
        const declared = a.image.startsWith("data:image/png;") ? "png" : a.image.startsWith("data:image/jpeg;") ? "jpeg" : "";
        if (!raster || raster.type !== declared) throw Error("Invalid thumbnail raster");
        if (raster.width !== a.width || raster.height !== a.height) throw Error("Thumbnail raster dimensions mismatch");
        if (!((a.width === 1280 && a.height === 720) || (a.width === 960 && a.height === 540))) throw Error("Invalid thumbnail dimensions");
        c.thumbnails ||= {};
        c.thumbnails[exercise.id] ||= {};
        const prior = c.thumbnails[exercise.id][a.id];
        if (prior && prior.version === a.version) return;
        c.thumbnails[exercise.id][a.id] = {version:a.version,image:a.image,width:a.width,height:a.height,at:this.clock()};
        c.thumbnailRevision = (c.thumbnailRevision || 0) + 1;
      } else if (op.startsWith("admin")) {
        const reason = typeof a.reason === "string" ? a.reason.trim().slice(0, 300) : "";
        if (!reason) throw Error("Maintenance reason required");
        if (!a.studentId) throw Error("Maintenance student required");
        const knownStudent = c.roster.includes(a.studentId) ||
          c.students?.[a.studentId] ||
          c.identityArchive?.[a.studentId] ||
          c.unmatched?.[a.studentId] ||
          c.sessions?.[a.studentId];
        if (!knownStudent) throw Error("Maintenance target is not a current classroom identity");
        c.maintenanceAudit ||= [];
        c.adminConnection ||= {};
        c.adminWindow ||= {};
        let before, after;
        if (op === "adminConnection") {
          if (!["connected", "disconnected", "clear"].includes(a.status))
            throw Error("Invalid connection status correction");
          before = c.adminConnection[a.studentId] || null;
          if (a.status === "clear") delete c.adminConnection[a.studentId];
          else c.adminConnection[a.studentId] = { status: a.status, at: this.clock() };
          after = c.adminConnection[a.studentId] || null;
        } else if (op === "adminAttendance") {
          const check = c.attendance.find((item) => item.id === a.check);
          if (!check) throw Error("Unknown attendance check");
          if (!check.participants?.includes(a.studentId))
            throw Error("Maintenance target is not part of this attendance round");
          before = !!check.confirmations[a.studentId];
          if (a.value === true) check.confirmations[a.studentId] = this.clock();
          else delete check.confirmations[a.studentId];
          after = !!check.confirmations[a.studentId];
        } else if (op === "adminCheck") {
          const check = c.checks?.find((item) => item.id === a.check);
          if (!check) throw Error("Unknown classroom check");
          if (!check.participants?.includes(a.studentId))
            throw Error("Maintenance target is not part of this classroom check");
          if (!check.finalized && check.until > this.clock())
            throw Error("Only historical classroom-check outcomes can be corrected");
          before = check.outcomes?.[a.studentId] || null;
          if (!["confirmed", "declined", "missed", "unknown"].includes(a.outcome))
            throw Error("Invalid check outcome correction");
          check.outcomes ||= {};
          check.outcomes[a.studentId] = a.outcome;
          if (a.outcome === "confirmed") check.confirmed[a.studentId] = this.clock();
          else delete check.confirmed[a.studentId];
          if (a.outcome === "declined") check.declined[a.studentId] = this.clock();
          else delete check.declined[a.studentId];
          after = a.outcome;
        } else if (op === "adminWindow") {
          if (!["follow", "enable", "exempt"].includes(a.mode))
            throw Error("Invalid window exemption");
          before = c.windowPolicy?.overrides?.[a.studentId] || "follow";
          c.windowPolicy ||= { global: false, onTop: false, overrides: {} };
          c.windowPolicy.overrides ||= {};
          if (a.mode === "follow") delete c.windowPolicy.overrides[a.studentId];
          else c.windowPolicy.overrides[a.studentId] = a.mode;
          after = c.windowPolicy.overrides[a.studentId] || "follow";
          c.adminWindow[a.studentId] = { mode: after, at: this.clock() };
        } else if (op === "adminSubmission") {
          // A teacher-local correction of the submission *record* only. The
          // immutable submitted source and its thumbnail are never touched, so the
          // real evidence stays available next to the correction.
          const exercise = c.exercises?.find((item) => item.id === a.exercise);
          if (!exercise) throw Error("Unknown exercise");
          if (!exercise.participants?.includes(a.studentId))
            throw Error("Maintenance target is not part of this exercise");
          exercise.submissionCorrections ||= {};
          before = exercise.submissionCorrections[a.studentId]?.status ||
            (exercise.submissions?.[a.studentId] ? "submitted" : "none");
          if (a.status === "clear") delete exercise.submissionCorrections[a.studentId];
          else if (a.status === "submitted" || a.status === "none")
            exercise.submissionCorrections[a.studentId] = {
              status: a.status,
              at: this.clock(),
              reason,
              actual: exercise.submissions?.[a.studentId] ? "submitted" : "none",
            };
          else throw Error("Invalid submission correction");
          after = exercise.submissionCorrections[a.studentId]?.status ||
            (exercise.submissions?.[a.studentId] ? "submitted" : "none");
        }
        c.maintenanceAudit.push({ at: this.clock(), action: op, studentId: a.studentId, before, after, reason });
        c.maintenanceAudit = c.maintenanceAudit.slice(-200);
      } else if (op === "setVersion") {
        const version = typeof a.version === "string" ? a.version.trim().slice(0, 40) : "";
        if (!version) return;
        if (a.studentId && c.studentVersions?.[a.studentId] === version) return this.stateSnapshot();
        if (!a.studentId && c.teacherVersion === version) return this.stateSnapshot();
        c.teacherVersion ||= "";
        c.studentVersions ||= {};
        if (a.studentId) c.studentVersions[a.studentId] = version;
        else c.teacherVersion = version;
      } else if (op === "windowPolicy") {
        c.windowPolicy ||= { global: false, onTop: false, overrides: {} };
        if (a.studentId) {
          if (a.mode === "follow") delete c.windowPolicy.overrides[a.studentId];
          else if (a.mode === "enable" || a.mode === "exempt") c.windowPolicy.overrides[a.studentId] = a.mode;
          else throw Error("Invalid window policy override");
        } else {
          if (a.global !== undefined) c.windowPolicy.global = a.global === true;
          if (a.onTop !== undefined) c.windowPolicy.onTop = a.onTop === true;
        }
      } else if (op === "addMaterial") {
        const types = ["image/png", "image/jpeg", "image/webp", "image/bmp", "image/gif"];
        if (!types.includes(a.type)) throw Error("Unsupported image type");
        if (typeof a.data !== "string" || !a.data || a.data.length > 900000)
          throw Error("Image is empty or too large");
        c.materials ||= [];
        const bytes=Buffer.from(a.data,"base64");
        let imageMeta;try{imageMeta=imageResources.image(bytes);}catch(error){if(a.type!=="image/bmp")throw error;}
        if(imageMeta){this.s.resourceBlobs||={};this.s.resourceBlobs[imageMeta.sha256]||={...imageMeta,data:a.data};}
        const material = {
          id: crypto.randomUUID(),
          name: String(a.name || "课堂图片").slice(0, 120),
          type: a.type,
          size: Number.isSafeInteger(a.size) ? a.size : 0,
          created: this.clock(),
          ...(imageMeta?{}:{data:a.data}),
          sha256: digest(Buffer.from(a.data, "base64")),
        };
        c.materials.push(material);
        c.materials = c.materials.slice(-30);
      } else if (op === "getMaterial") {
        const material = (c.materials || []).find((item) => item.id === a.material);
        if (!material) throw Error("Unknown classroom image");
        return structuredClone({...material,data:material.data||this.s.resourceBlobs?.[material.sha256]?.data});
      } else if (op === "check") {
        const now = this.clock();
        c.checks ||= [];
        if ((c.checks || []).some((item) => !item.finalized && item.until > now))
          throw Error("Classroom check already active");
        const trigger = a.trigger === "automatic" ? "automatic" : "manual";
        const current = trigger === "automatic"
          ? [...Object.keys(c.sessions)]
          : [...new Set([...c.roster, ...Object.keys(c.sessions)])];
        if (trigger === "automatic" && !Array.isArray(a.participants))
          throw Error("Automatic classroom check requires explicit targets");
        const participants = Array.isArray(a.participants)
          ? current.filter((id) => a.participants.includes(id))
          : current;
        if (!participants.length) throw Error("Classroom check has no current targets");
        const record = {
          id: crypto.randomUUID(),
          started: now,
          until: now + c.checkDurationSeconds * 1000,
          trigger,
          reason: trigger==='automatic'&&['periodic','admission-recovery','resource-pressure'].includes(a.reason)?a.reason:trigger,
          mediaBindings:trigger==='automatic'&&a.mediaBindings?structuredClone(a.mediaBindings):undefined,
          participants,
          delivered: {},
          confirmed: {},
          declined: {},
          lastJoinAt: Object.fromEntries(Object.keys(c.sessions).map((id) => [id, now])),
          lastDisconnectAt: {},
        };
        c.checks.push(record);
      } else if (op === "checkAck" || op === "checkRespond") {
        if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
        c.checks ||= [];
        const check = a.check
          ? c.checks.find((x) => x.id === a.check)
          : c.checks.filter((x) => x.until > this.clock()).at(-1);
        if (!check || check.until <= this.clock()) throw Error("Classroom check expired");
        if (!check.participants.includes(a.id)) throw Error("Classroom check not addressed");
        check.delivered[a.id] ||= this.clock();
        if (op === "checkRespond" && !check.confirmed[a.id] && !check.declined[a.id]) {
          if (a.decision === "confirm") check.confirmed[a.id] = this.clock();
          else if (a.decision === "decline") check.declined[a.id] = this.clock();
          else throw Error("Invalid classroom-check decision");
        }
      } else if (op === "publish") {
        this.validateDefinition(a);
        this.validateSource(a.source);
        if (c.exercises.some((e) => !e.closed))
          throw Error("End active exercise first");
        if (!(a.minutes > 0 && a.minutes <= 240))
          throw Error("Duration must be 0–240 minutes");
        c.exercises.push({
          id: crypto.randomUUID(),
          title: a.title,
          html: a.html || "",
          css: a.css || "",
          source: a.source,
          startMode: a.startMode || "custom",
          cssPolicy: a.cssPolicy || "choice",
          cssFilename: a.cssFilename || "",
          resources: this.snapshotResources(a,c,null),
          deadline: this.clock() + a.minutes * 60000,
          drafts: {},
          participants: [...new Set([...c.roster, ...Object.keys(c.sessions)])],
          submissions: {},
          closed: false,
        });
      } else if (op === "end") {
        for (const e of c.exercises) if (!e.closed) this.close(e);
        for (const check of c.attendance)
          if (!check.closed) check.closed = this.clock();
        for (const id of Object.keys(c.sessions))
          this.recordRemoval(c, id, "classroom-ended");
        c.windowPolicy = { global: false, onTop: false, overrides: {} };
        // Ending a classroom revokes its teacher-issued join capabilities.
        for (const capability of Object.values(this.s.joinCapabilities || {}))
          if (capability.classroomId === c.id) capability.revoked = true;
        c.ended = this.clock();
      } else {
        const e = c.exercises.find((x) => x.id === a.exercise);
        if (!e) throw Error("Exercise unavailable");
        if (op === "stop") this.beginCollect(e);
        else {
          if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
          if (e.submissions[a.id]) {
            this.lastOutcome = "immutable-submission";
            return structuredClone(e.submissions[a.id]);
          }
          if (e.closed)
            throw Error("Exercise closed; no saved content available");
          const collecting = !!e.collecting;
          if (collecting && (op !== "submit" || a.collect !== true))
            throw Error("Exercise collection is in progress");
          if (a.collect === true && !collecting)
            throw Error("Exercise collection is not open");
          if (
            typeof a.html !== "string" ||
            typeof a.css !== "string" ||
            a.html.length + a.css.length > 200000
          )
            throw Error("Invalid or oversized answer");
          e.participants ||= [];
          if (!e.participants.includes(a.id)) e.participants.push(a.id);
          const p = c.presence[a.id];
          if (p) {
            p.lastActivity = this.clock();
            p.meaningful = true;
            delete c.challenges?.[a.id];
          }
          // Collection preserves unfinished work exactly as it was in the editor.
          // Routine drafts and manual submissions still enforce the set CSS policy.
          const cssMode = collecting
            ? (a.cssMode === "external" ? "external" : "internal")
            : validateCSSPolicy(e.cssPolicy, a.html, a.css, a.cssMode);
          let cssFilename = "";
          if (cssMode === "external")
            cssFilename = collecting
              ? String(a.cssFilename ?? "").slice(0, 100)
              : validateCSSFilename(a.cssFilename ?? (a.cssMode === undefined ? "style.css" : ""));
          const previous = e.drafts[a.id];
          if (
            a.version !== undefined &&
            (!Number.isSafeInteger(a.version) ||
              a.version < 1 ||
              a.version <= (previous?.version || 0))
          )
            throw Error("Stale draft version");
          const resources=this.snapshotResources(a,c,a.id,collecting||op==="draft");
          e.drafts[a.id] = {
            resources,
            html: a.html,
            css: a.css,
            cssMode,
            cssFilename,
            saved: this.clock(),
            version: a.version ?? (previous?.version || 0) + 1,
          };
          if (op === "submit")
            e.submissions[a.id] = {
              ...e.drafts[a.id],
              at: this.clock(),
              automatic: collecting,
            };
          else if (op !== "draft") throw Error("Unknown operation");
        }
      }
    }
    this.save();
    return this.stateSnapshot();
  }
}
module.exports = { Classroom };
