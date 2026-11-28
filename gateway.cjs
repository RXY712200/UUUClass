const allowed = new Set(["state", "join", "confirm", "draft", "submit"]);
class Gateway {
  constructor(domain) {
    this.domain = domain;
    this.bindings = new Map();
  }
  studentView(state, identity) {
    return {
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
      if (
        identity &&
        (identity.id !== args.id || identity.token !== args.token)
      )
        throw Error("Leave current identity before switching");
    } else if (
      op !== "state" &&
      (!identity || identity.id !== args.id || identity.token !== args.token)
    )
      throw Error("Session mismatch");
    this.domain.act(op, args);
    if (op === "join")
      this.bindings.set(client, { id: args.id, token: args.token });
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
