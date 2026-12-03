const allowed = new Set([
  "checkAck",
  "checkRespond",
  "thumbnailUpload",
  "state",
  "join",
  "confirm",
  "draft",
  "submit",
  "resume",
  "activity",
  "heartbeat",
  "present",
]);
class Gateway {
  constructor(domain) {
    this.domain = domain;
    this.bindings = new Map();
  }
  valid(identity) {
    const c = this.domain.s.classes.at(-1);
    return !!(
      identity &&
      c &&
      !c.ended &&
      identity.classroom === c.id &&
      c.sessions[identity.id] === identity.token
    );
  }
  teacherState(result) {
    if (result?.classes) {
      delete result.resourceBlobs;
      result.recoveryWarning = !!this.domain.recovered;
      for (const c of result.classes) {
        c.capacity = this.domain.counts(c);
        c.materials = (c.materials || []).map(({ data, ...meta }) => meta);
        delete c.thumbnails;
      }
    }
    return result;
  }
  studentView(state, identity, notice) {
    const current = state.classes.at(-1);
    const self = identity && (current?.students?.[identity.id] || current?.identityArchive?.[identity.id]);
    const unmatched = identity && current?.unmatched?.[identity.id];
    const check = identity && current
      ? (current.checks || [])
          .filter((item) => item.participants?.includes(identity.id) && item.until > Date.now() &&
            !item.confirmed[identity.id] && !item.declined[identity.id])
          .at(-1)
      : null;
    return {
      notice,
      check: check ? { id: check.id, until: check.until, trigger: check.trigger } : null,
      teacherVersion: current?.teacherVersion || "",
      windowPolicy: current && identity ? (() => {
        const policy = current.windowPolicy || { global: false, onTop: false, overrides: {} };
        const mode = policy.overrides?.[identity.id] || "follow";
        return {
          active: mode === "enable" || (mode === "follow" && policy.global === true),
          onTop: mode === "enable" || (mode === "follow" && policy.onTop === true),
          mode,
        };
      })() : { active: false, onTop: false, mode: "follow" },
      challenge: identity
        ? state.classes.at(-1)?.challenges?.[identity.id]?.id
        : null,
      identity: identity
        ? {
            id: identity.id,
            classroom: identity.classroom,
            label: unmatched?.label || null,
            studentId: self?.studentId || null,
            name: self?.name || null,
          }
        : null,
      classes: state.classes.slice(-1).map((c) => ({
        materials: (c.materials || []).map(({ data, ...meta }) => meta),
        id: c.id,
        title: c.title,
        ended: c.ended,
        attendance: c.attendance.map((a) => ({
          id: a.id,
          started: a.started,
          until: a.until,
          closed: a.closed,
          confirmed: identity ? a.confirmations[identity.id] : undefined,
        })),
        exercises: c.exercises.map((e) => ({
          id: e.id,
          title: e.title,
          html: e.html,
          css: e.css,
          cssPolicy: e.cssPolicy || "choice",
          cssFilename: e.cssFilename || "",
          resources: e.resources,
          deadline: e.deadline,
          closed: e.closed,
          collecting: e.collecting ?? null,
          collectDeadline: e.collectDeadline ?? null,
          drafts:
            identity && e.drafts[identity.id]
              ? { [identity.id]: e.drafts[identity.id] }
              : {},
          submissions:
            identity && e.submissions[identity.id]
              ? { [identity.id]: e.submissions[identity.id] }
              : {},
        })),
      })),
      library: [],
    };
  }
  // Admission decision shared by the local IPC windows and the transport
  // authority: one classroom authority, no second roster/identity engine.
  admit({ id, name, token }) {
    const c = this.domain.current();
    if (this.domain.isRetired(c, token)) token = crypto.randomUUID();
    const record = c.students?.[id],
      trimmed = typeof name === "string" ? name.trim() : "";
    // A successful roster match stays a roster identity even when the seat is
    // already held: the authority rejects the duplicate instead of creating a
    // second, unattached unknown record.
    // Existing rule: a roster entry must carry a non-empty name that matches the
    // claimed name exactly. A name-less roster entry therefore produces an unknown
    // identity; the teacher can correct/assign it through the audited records.
    const matches = !!record?.name && record.name === trimmed;
    let joined, identityId = id;
    if (matches) joined = this.domain.act("join", { id, token });
    else {
      joined = this.domain.act("joinUnknown", {
        token,
        claimedId: id,
        claimedName: trimmed,
      });
      identityId = joined.identityId;
    }
    if (joined?.admissionPending)
      throw Error("Attendance confirmation pending");
    return {
      identityId,
      token,
      resumeCredential: joined?.resumeCredential,
    };
  }
  command(role, client, op, args = {}) {
    if (role !== "teacher" && role !== "student") throw Error("Unknown role");
    if (["resourceMissing","resourcePut","resourceGet"].includes(op)) {
      if(role!=="teacher"&&!this.valid(this.bindings.get(client)))throw Error("Invalid session");
      return this.domain.resourceCommand(op,args,role==="student"?this.bindings.get(client):null);
    }
    if (role === "teacher") {
      if (String(op).startsWith("admin"))
        throw Error("Maintenance operations require the owner-authorized boundary");
      const result = this.domain.act(op, args);
      if (op === "create") this.bindings.clear();
      return this.teacherState(result);
    }
    if (!allowed.has(op) && op !== "getMaterial") throw Error("Teacher operation");
    let identity = this.bindings.get(client),
      notice;
    if (identity && !this.valid(identity)) {
      this.bindings.delete(client);
      identity = null;
      notice = "会话已释放或课堂已结束；原有记录仍保留，请重新加入。";
      if (op !== "state") throw Error("Invalid session");
    }
    let resumeCredential;
    if (op === "join" || op === "resume") {
      if (identity) {
        if (
          identity.token !== args.token ||
          (op === "join" &&
            (identity.claimedId !== args.id ||
              identity.claimedName !== (args.name || "").trim()))
        )
          throw Error("Leave current identity before switching");
      } else {
        if (
          [...this.bindings.values()].some(
            (binding) => this.valid(binding) && binding.token === args.token,
          )
        ) {
          if (op === "resume") throw Error("Identity already active");
          args = { ...args, token: crypto.randomUUID() };
        }
        const c = this.domain.current();
        if (this.domain.isRetired(c, args.token))
          args = { ...args, token: crypto.randomUUID() };
        let id = args.id,
          joined;
        if (op === "resume") {
          joined = this.domain.act("resume", args);
          id = joined.identityId;
        } else {
          const admitted = this.admit(args);
          joined = {
            ...admitted,
            resumeCredential: admitted.resumeCredential,
          };
          id = admitted.identityId;
          args = { ...args, token: admitted.token };
        }
        if (joined?.admissionPending)
          throw Error("Attendance confirmation pending");
        resumeCredential = joined?.resumeCredential;
        identity = {
          id,
          token: args.token,
          classroom: c.id,
          claimedId: args.id,
          claimedName: (args.name || "").trim(),
        };
        this.bindings.set(client, identity);
        this.domain.markCheckPresence(identity.id, "join");
      }
    } else {
      if (op === "getMaterial") {
        if (!identity) throw Error("Invalid session");
        const material = this.domain.act("getMaterial", { ...args, id: identity.id, token: identity.token });
        return { ok: true, material };
      }
      if (
        op !== "state" &&
        (!identity || identity.id !== args.id || identity.token !== args.token)
      )
        throw Error("Session mismatch");
      if (op === "getMaterial") {
        const material = this.domain.act("getMaterial", { ...args, id: identity.id, token: identity.token });
        return { ok: true, material };
      }
      if (identity && op === "state") {
        if (typeof args.appVersion === "string" && args.appVersion.trim())
          this.domain.act("setVersion", { studentId: identity.id, version: args.appVersion });
        this.domain.act("heartbeat", identity);
      }
      else {
        if ((op === "draft" || op === "submit") && args.cssMode === undefined) {
          const exercise = this.domain
            .current()
            .exercises.find((item) => item.id === args.exercise);
          args = {
            ...args,
            cssMode:
              exercise?.cssPolicy === "external" || args.css
                ? "external"
                : "internal",
          };
        }
        this.domain.act(op, args);
      }
    }
    const view = this.studentView(
      this.domain.act("state"),
      this.valid(identity) ? identity : null,
      notice,
    );
    if (resumeCredential) view.resumeCredential = resumeCredential;
    if (identity) view.sessionToken = identity.token;
    return view;
  }

  release(client) {
    const identity = this.bindings.get(client);
    if (this.valid(identity)) {
      try {
        this.domain.act("disconnect", {
          ...identity,
          revoke: false,
          reason: "window-closed",
        });
      } catch {}
    }
    this.bindings.delete(client);
  }
}
module.exports = { Gateway };
