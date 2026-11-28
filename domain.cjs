const fs = require("node:fs");
class Classroom {
  constructor(file, clock = Date.now) {
    this.file = file;
    this.clock = clock;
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
    for (const c of this.s.classes) c.sessions = {};
    this.tick();
  }
  save() {
    const data = JSON.stringify(this.s);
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
  }
  validateDefinition(a) {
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
  tick() {
    if (
      !this.s.classes.some((c) =>
        c.exercises.some((e) => !e.closed && this.clock() >= e.deadline),
      )
    )
      return;
    const before = structuredClone(this.s);
    let changed = false;
    for (const c of this.s.classes)
      for (const e of c.exercises)
        if (!e.closed && this.clock() >= e.deadline) {
          this.close(e);
          changed = true;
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
  close(e) {
    for (const [id, d] of Object.entries(e.drafts))
      if (!e.submissions[id])
        e.submissions[id] = { ...d, at: this.clock(), automatic: true };
    e.closed = true;
  }
  act(op, a = {}) {
    this.tick();
    if (op === "state") return structuredClone(this.s);
    const before = structuredClone(this.s);
    try {
      return this.perform(op, a);
    } catch (error) {
      this.s = before;
      throw error;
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
      "disconnect",
      "attendance",
      "closeAttendance",
      "confirm",
      "publish",
      "end",
      "stop",
      "draft",
      "submit",
      "deleteDefinition",
    ];
    if (!operations.includes(op)) throw Error("Unknown operation");
    this.tick();
    if (op === "state") return structuredClone(this.s);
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
        exercises: [],
      });
    } else if (op === "prepare") {
      this.validateDefinition(a);
      this.s.library.push({ ...a, id: crypto.randomUUID() });
    } else if (op === "deleteDefinition") {
      this.s.library = this.s.library.filter((x) => x.id !== a.definition);
    } else {
      const c = this.current();
      if (op === "importRoster") {
        if (!Array.isArray(a.records) || a.records.length > 106)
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
        if (
          c.roster.some(
            (id) =>
              !keys.includes(id) &&
              (c.sessions[id] ||
                c.exercises.some((e) => e.drafts[id] || e.submissions[id]) ||
                c.attendance.some((check) =>
                  Object.hasOwn(check.confirmations, id),
                )),
          )
        )
          throw Error("Cannot remove IDs with participation records");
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
        if (ids.length > 106) throw Error("Maximum 106");
        if (
          c.roster.some(
            (id) =>
              !ids.includes(id) &&
              (c.sessions[id] ||
                c.exercises.some((e) => e.drafts[id] || e.submissions[id]) ||
                c.attendance.some((check) =>
                  Object.hasOwn(check.confirmations, id),
                )),
          )
        )
          throw Error("Cannot remove IDs with participation records");
        c.roster = ids;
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
        c.unmatched ||= {};
        const matches = Object.entries(c.unmatched).filter(
          ([key, record]) =>
            record.claimedId === claimedId &&
            record.claimedName === claimedName &&
            !c.sessions[key],
        );
        let key = matches.length === 1 ? matches[0][0] : null;
        if (!key) {
          key = "unmatched:" + crypto.randomUUID();
          const number = Object.keys(c.unmatched).length + 1;
          c.unmatched[key] = {
            label: "未知" + number + "号",
            claimedId,
            claimedName,
            created: this.clock(),
          };
        }
        c.sessions[key] = a.token;
        this.save();
        return { identityId: key };
      } else if (op === "join") {
        if (typeof a.token !== "string" || !a.token || a.token.length > 256)
          throw Error("Invalid session token");
        if (!/^\d{1,32}$/.test(a.id) || !c.roster.includes(a.id))
          throw Error("ID is not on roster");
        if (c.sessions[a.id] && c.sessions[a.id] !== a.token)
          throw Error("ID already has a session");
        c.sessions[a.id] = a.token;
      } else if (op === "disconnect") {
        if (a.token && c.sessions[a.id] !== a.token)
          throw Error("Session mismatch");
        delete c.sessions[a.id];
      } else if (op === "attendance") {
        for (const check of c.attendance)
          if (!check.closed) check.closed = this.clock();
        c.attendance.push({
          id: crypto.randomUUID(),
          started: this.clock(),
          confirmations: {},
        });
      } else if (op === "closeAttendance") {
        const check = c.attendance.find((x) => x.id === a.check);
        if (!check) throw Error("Unknown attendance check");
        check.closed = this.clock();
      } else if (op === "confirm") {
        if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
        const check = c.attendance.at(-1);
        if (!check || check.closed) throw Error("No open attendance check");
        if (!Object.hasOwn(check.confirmations, a.id))
          check.confirmations[a.id] = this.clock();
      } else if (op === "publish") {
        this.validateDefinition(a);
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
          deadline: this.clock() + a.minutes * 60000,
          drafts: {},
          submissions: {},
          closed: false,
        });
      } else if (op === "end") {
        for (const e of c.exercises) if (!e.closed) this.close(e);
        for (const check of c.attendance)
          if (!check.closed) check.closed = this.clock();
        c.ended = this.clock();
      } else {
        const e = c.exercises.find((x) => x.id === a.exercise);
        if (!e) throw Error("Exercise unavailable");
        if (op === "stop") this.close(e);
        else {
          if (c.sessions[a.id] !== a.token) throw Error("Invalid session");
          if (e.submissions[a.id]) return structuredClone(e.submissions[a.id]);
          if (e.closed)
            throw Error("Exercise closed; no saved content available");
          if (
            typeof a.html !== "string" ||
            typeof a.css !== "string" ||
            a.html.length + a.css.length > 200000
          )
            throw Error("Invalid or oversized answer");
          const previous = e.drafts[a.id];
          if (
            a.version !== undefined &&
            (!Number.isSafeInteger(a.version) ||
              a.version < 1 ||
              a.version <= (previous?.version || 0))
          )
            throw Error("Stale draft version");
          e.drafts[a.id] = {
            html: a.html,
            css: a.css,
            saved: this.clock(),
            version: a.version ?? (previous?.version || 0) + 1,
          };
          if (op === "submit")
            e.submissions[a.id] = {
              ...e.drafts[a.id],
              at: this.clock(),
              automatic: false,
            };
          else if (op !== "draft") throw Error("Unknown operation");
        }
      }
    }
    this.save();
    return structuredClone(this.s);
  }
}
module.exports = { Classroom };
