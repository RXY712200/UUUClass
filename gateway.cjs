const allowed = new Set(["state", "join", "confirm", "draft", "submit"]);
class Gateway {
  constructor(domain) {
    this.domain = domain;
    this.bindings = new Map();
  }
  studentView(state, identity) {
    return {
      identity: identity
        ? {
            id: identity.id,
            label:
              state.classes.at(-1)?.unmatched?.[identity.id]?.label || null,
          }
        : null,
      classes: state.classes.slice(-1).map((c) => ({
        id: c.id,
        title: c.title,
        ended: c.ended,
        attendance: c.attendance.map((a) => ({
          id: a.id,
          started: a.started,
          closed: a.closed,
          confirmed: identity ? a.confirmations[identity.id] : undefined,
        })),
        exercises: c.exercises.map((e) => ({
          id: e.id,
          title: e.title,
          html: e.html,
          css: e.css,
          deadline: e.deadline,
          closed: e.closed,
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
  command(role, client, op, args = {}) {
    if (role !== "teacher" && role !== "student") throw Error("Unknown role");
    if (role === "teacher") {
      const result = this.domain.act(op, args);
      if (op === "create") this.bindings.clear();
      return result;
    }
    if (!allowed.has(op)) throw Error("Teacher operation");
    const identity = this.bindings.get(client);
    if (op === "join") {
      if (identity) {
        if (
          identity.token !== args.token ||
          identity.claimedId !== args.id ||
          identity.claimedName !== (args.name || "").trim()
        )
          throw Error("Leave current identity before switching");
      } else {
        const c = this.domain.current(),
          record = c.students?.[args.id],
          name = typeof args.name === "string" ? args.name.trim() : "";
        const matches =
          record?.name &&
          record.name === name &&
          (!c.sessions[args.id] || c.sessions[args.id] === args.token);
        let id = args.id;
        if (matches) this.domain.act("join", args);
        else {
          this.domain.act("joinUnknown", {
            token: args.token,
            claimedId: args.id,
            claimedName: name,
          });
          id = Object.keys(this.domain.current().sessions).find(
            (key) =>
              this.domain.current().sessions[key] === args.token &&
              key.startsWith("unmatched:"),
          );
        }
        this.bindings.set(client, {
          id,
          token: args.token,
          claimedId: args.id,
          claimedName: name,
        });
      }
    } else {
      if (
        op !== "state" &&
        (!identity || identity.id !== args.id || identity.token !== args.token)
      )
        throw Error("Session mismatch");
      this.domain.act(op, args);
    }
    return this.studentView(
      this.domain.act("state"),
      this.bindings.get(client),
    );
  }
  release(client) {
    const identity = this.bindings.get(client);
    if (identity) {
      try {
        this.domain.act("disconnect", identity);
      } catch {}
    }
    this.bindings.delete(client);
  }
}
module.exports = { Gateway };
