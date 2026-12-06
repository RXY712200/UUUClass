const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Classroom } = require("./domain.cjs"),
  { Gateway } = require("./gateway.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-a-close-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  let now = 1000;
  const file = path.join(dir, "data.json"),
    d = new Classroom(file, () => now, { inactiveMs: 300000, confirmMs: 100 });
  d.act("create", { title: "Synthetic" });
  return { d, g: new Gateway(d), file, advance: (n) => (now += n) };
}
function unknown(d, n) {
  return d.act("joinUnknown", {
    claimedId: "same",
    claimedName: "same",
    token: "session-" + n,
  });
}
test("120 known, unknown and mixed seats; 121st rejected; idempotent join; replacement preserves history", (t) => {
  for (const known of [0, 60, 120]) {
    const { d } = fixture(t);
    d.act("roster", {
      text: Array.from({ length: known }, (_, i) =>
        String(i + 1).padStart(4, "0"),
      ).join(","),
    });
    for (const id of d.current().roster)
      d.act("join", { id, token: "known-" + id });
    for (let i = known; i < 120; i++) unknown(d, i);
    assert.equal(d.counts(d.current()).total, 120);
    assert.throws(() => unknown(d, 121), /Classroom full/);
    const id = Object.keys(d.current().sessions)[0],
      token = d.current().sessions[id];
    if (known) d.act("join", { id, token });
    else assert.equal(unknown(d, 0).identityId, id);
    assert.equal(d.counts(d.current()).total, 120);
    d.act("disconnect", { id });
    unknown(d, 122);
    assert.equal(d.counts(d.current()).total, 120);
    if (!known) assert.ok(d.current().unmatched[id]);
  }
});
test("full room presence opportunity, response protection, dirty/submitting protection and automatic removal", (t) => {
  const { d, g, advance } = fixture(t);
  const first = unknown(d, 0);
  for (let i = 1; i < 120; i++) unknown(d, i);
  d.act("heartbeat", {
    id: first.identityId, token: "session-0", pendingSave: true,
  });
  advance(300001);
  // Repeated poll hints cannot renew an unchanged save guard or count as activity.
  for (const id of Object.keys(d.current().sessions))
    d.act("heartbeat", { id, token: d.current().sessions[id], pendingSave: id === first.identityId });
  assert.equal(unknown(d, 121).admissionPending, true);
  const c = d.current(),
    challenge = c.challenges[first.identityId].id;
  d.act("present", { id: first.identityId, token: "session-0", challenge });
  assert.ok(!c.challenges[first.identityId]);
  assert.equal(unknown(d, 121).admissionPending, true);
  const candidate = Object.keys(c.challenges)[0];
  d.act("activity", {
    id: candidate,
    token: c.sessions[candidate],
    pendingSave: true,
    submitting: true,
  });
  advance(101);
  assert.equal(unknown(d, 121).admissionPending, true);
  const next = Object.keys(c.challenges)[0];
  advance(101);
  const joined = unknown(d, 121);
  assert.ok(joined.identityId);
  assert.ok(c.sessions[first.identityId]);
  assert.ok(c.sessions[candidate]);
  assert.ok(!c.sessions[next]);
  assert.equal(Object.keys(c.sessions).length, 120);
  assert.ok(c.unmatched[next]);
  const event = c.events.at(-1);
  assert.equal(event.reason, "inactive-unknown");
  assert.notEqual(event.participantId, next);
  assert.throws(
    () =>
      d.act("resume", {
        credential: first.resumeCredential,
        classroom: c.id,
        token: "other",
      }),
    /already active/,
  );
});
test("concurrent admissions never overfill or reuse a reclaimed seat twice", async (t) => {
  const { d, advance } = fixture(t);
  for (let i = 0; i < 120; i++) unknown(d, i);
  advance(300001);
  const result = await Promise.allSettled(
    Array.from({ length: 15 }, (_, i) =>
      Promise.resolve().then(() => unknown(d, 200 + i)),
    ),
  );
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 15);
  assert.equal(Object.keys(d.current().sessions).length, 120);
  assert.equal(
    new Set(d.current().events.map((e) => e.sessionGeneration)).size,
    15,
  );
});
test("only opaque credential resumes unknown work across restart; copied claims cannot inherit; revocation and full room enforced", (t) => {
  const { d, g, file } = fixture(t);
  const joined = g.command("student", "old", "join", {
    id: "missing",
    name: "same",
    token: "old",
  });
  const id = joined.identity.id;
  d.act("publish", { title: "Task", minutes: 1, html: "", css: "" });
  const exercise = d.current().exercises[0].id;
  g.command("student", "old", "draft", {
    id,
    token: "old",
    exercise,
    html: "private",
    css: "",
  });
  g.release("old");
  const d2 = new Classroom(file),
    g2 = new Gateway(d2);
  const resumed = g2.command("student", "new", "resume", {
    classroom: d2.current().id,
    credential: joined.resumeCredential,
    token: "new",
  });
  assert.equal(resumed.identity.id, id);
  assert.throws(
    () =>
      g2.command("student", "same-token-duplicate", "resume", {
        classroom: d2.current().id,
        credential: joined.resumeCredential,
        token: resumed.sessionToken,
      }),
    /already active/,
  );
  assert.equal(resumed.classes[0].exercises[0].drafts[id].html, "private");
  assert.throws(
    () =>
      g2.command("student", "duplicate", "resume", {
        classroom: d2.current().id,
        credential: joined.resumeCredential,
        token: "dup",
      }),
    /already active/,
  );
  const another = g2.command("student", "claims", "join", {
    id: "missing",
    name: "same",
    token: "claims",
  });
  assert.notEqual(another.identity.id, id);
  g2.command("teacher", "t", "disconnect", { id });
  assert.throws(
    () =>
      g2.command("student", "again", "resume", {
        classroom: d2.current().id,
        credential: joined.resumeCredential,
        token: "again",
      }),
    /Invalid resume/,
  );
  assert.throws(
    () =>
      g2.command("student", "bad", "resume", {
        classroom: d2.current().id,
        credential: "a".repeat(64),
        token: "bad",
      }),
    /Invalid resume/,
  );
  assert.ok(!fs.readFileSync(file, "utf8").includes(joined.resumeCredential));
  // A disconnected legitimate identity cannot bypass 120 active seats.
  const extra = unknown(d2, 300);
  d2.act("disconnect", { id: extra.identityId, revoke: false });
  while (Object.keys(d2.current().sessions).length < 120)
    unknown(d2, 400 + Object.keys(d2.current().sessions).length);
  assert.throws(
    () =>
      d2.act("resume", {
        classroom: d2.current().id,
        credential: extra.resumeCredential,
        token: "full",
      }),
    /Classroom full/,
  );
});
test("stale windows cannot read replacement drafts or release a replacement session", (t) => {
  const { d, g } = fixture(t);
  d.act("importRoster", { records: [{ id: "001", name: "A" }] });
  g.command("student", "old", "join", { id: "001", name: "A", token: "old" });
  g.command("teacher", "t", "disconnect", { id: "001" });
  g.command("student", "new", "join", { id: "001", name: "A", token: "new" });
  d.act("publish", { title: "T", minutes: 1, html: "", css: "" });
  const exercise = d.current().exercises[0].id;
  g.command("student", "new", "draft", {
    id: "001",
    token: "new",
    exercise,
    html: "replacement-private",
    css: "",
  });
  const stale = g.command("student", "old", "state");
  assert.equal(stale.identity, null);
  assert.ok(!JSON.stringify(stale).includes("replacement-private"));
  assert.throws(() =>
    g.command("student", "old", "draft", {
      id: "001",
      token: "old",
      exercise,
      html: "steal",
      css: "",
    }),
  );
  g.release("old");
  assert.equal(d.current().sessions["001"], "new");
});
test("roster replacement clears name map while immutable historical identity and correction source survive", (t) => {
  const { d } = fixture(t);
  d.act("importRoster", {
    records: [{ id: "000000000000000000000001", name: "Original" }],
  });
  const id = d.current().roster[0];
  d.act("join", { id, token: "a" });
  d.act("publish", { title: "T", minutes: 1, html: "", css: "" });
  const e = d.current().exercises[0];
  d.act("submit", {
    id,
    token: "a",
    exercise: e.id,
    html: "immutable",
    css: "",
  });
  d.act("roster", { text: "002" });
  assert.deepEqual(Object.keys(d.current().students), ["002"]);
  assert.equal(d.current().identityArchive[id].name, "Original");
  assert.throws(
    () =>
      d.act("prepare", {
        title: "Bad",
        minutes: 1,
        html: "",
        css: "",
        source: {
          classroom: d.current().id,
          exercise: e.id,
          student: "toString",
        },
      }),
    /Invalid correction/,
  );
  d.act("prepare", {
    title: "Correction",
    minutes: 1,
    html: "copy",
    css: "",
    source: { classroom: d.current().id, exercise: e.id, student: id },
  });
  assert.equal(e.submissions[id].html, "immutable");
});
test("attendance rounds remain distinct and collection freezes the current answer", (t) => {
  const { d, advance } = fixture(t),
    j = unknown(d, 0),
    id = j.identityId;
  d.act("attendance");
  const old = d.current().attendance[0].id;
  d.act("attendance");
  assert.throws(
    () => d.act("confirm", { id, token: "session-0", check: old }),
    /No open/,
  );
  d.act("publish", { title: "T", minutes: 1, html: "", css: "" });
  const e = d.current().exercises[0];
  d.act("draft", {
    id,
    token: "session-0",
    exercise: e.id,
    html: "saved",
    css: "",
    version: 1,
  });
  advance(60001);
  const snapshot = {
    id,
    token: "session-0",
    exercise: e.id,
    html: "<html><body>未完成",
    css: "p {",
    cssMode: "external",
    cssFilename: "",
    version: 2,
  };
  assert.throws(() => d.act("draft", snapshot), /collection is in progress/);
  assert.throws(() => d.act("submit", snapshot), /collection is in progress/);
  d.act("submit", { ...snapshot, collect: true });
  const submission = d.current().exercises[0].submissions[id];
  assert.equal(submission.automatic, true);
  assert.equal(submission.html, snapshot.html);
  assert.equal(submission.css, snapshot.css);
  d.act("submit", { ...snapshot, html: "change", version: 3, collect: true });
  assert.equal(d.current().exercises[0].submissions[id].html, snapshot.html);
  d.act("end");
  assert.equal(Object.keys(d.s.classes[0].sessions).length, 0);
  assert.ok(d.s.classes[0].unmatched[id]);
});

test("released session token is rotated before a same-window rejoin; delayed old writes cannot mutate replacement", (t) => {
  const { d, g } = fixture(t);
  d.act("importRoster", { records: [{ id: "001", name: "A" }] });
  g.command("student", "w", "join", { id: "001", name: "A", token: "reused" });
  g.command("teacher", "t", "disconnect", { id: "001" });
  g.command("student", "w", "state");
  const next = g.command("student", "w", "join", {
    id: "001",
    name: "A",
    token: "reused",
  });
  assert.notEqual(next.sessionToken, "reused");
  d.act("publish", { title: "T", minutes: 1, html: "", css: "" });
  assert.throws(
    () =>
      g.command("student", "w", "draft", {
        id: "001",
        token: "reused",
        exercise: d.current().exercises[0].id,
        html: "late",
        css: "",
      }),
    /Session mismatch/,
  );
});

test("crash restart fences previous active token while allowing legitimate credential recovery", (t) => {
  const { d, file } = fixture(t),
    joined = unknown(d, 99);
  const restored = new Classroom(file),
    g = new Gateway(restored);
  assert.equal(restored.isRetired(restored.current(), "session-99"), true);
  const result = g.command("student", "resumed", "resume", {
    classroom: restored.current().id,
    credential: joined.resumeCredential,
    token: "session-99",
  });
  assert.equal(result.identity.id, joined.identityId);
  assert.notEqual(result.sessionToken, "session-99");
});

test("teacher initial content choices preserve full authored documents and custom library templates", (t) => {
  const { d, advance } = fixture(t),
    { BUILTIN_HTML } = require("./preview.js");
  d.act("publish", {
    title: "Blank",
    minutes: 1,
    startMode: "blank",
    html: "ignored",
    css: "ignored",
  });
  assert.equal(d.current().exercises.at(-1).html, "");
  d.act("stop", { exercise: d.current().exercises.at(-1).id });
  advance(5001);
  d.tick();
  d.act("publish", {
    title: "Builtin",
    minutes: 1,
    startMode: "builtin",
    html: "ignored",
    css: "",
  });
  assert.equal(d.current().exercises.at(-1).html, BUILTIN_HTML);
  d.act("stop", { exercise: d.current().exercises.at(-1).id });
  const full =
    '<!doctype html><html><head><meta charset="utf-8"><title>Authored</title><style>h1{color:red}</style></head><body><h1>Own</h1></body></html>';
  d.act("prepare", {
    title: "Custom",
    minutes: 1,
    startMode: "custom",
    html: full,
    css: "",
    cssPolicy: "internal",
  });
  assert.equal(d.s.library.at(-1).html, full);
});
test("CSS teacher policy is authoritative and parsed with parse5, not only hidden controls", (t) => {
  const { validateCSSPolicy } = require("./css-policy.cjs");
  assert.equal(
    validateCSSPolicy(
      "choice",
      "<style>h1{color:red}</style>",
      "h1{color:blue}",
      "external",
    ),
    "external",
  );
  assert.equal(
    validateCSSPolicy(
      "internal",
      "<STYLE>h1{color:red}</STYLE>",
      "",
      "internal",
    ),
    "internal",
  );
  assert.throws(
    () =>
      validateCSSPolicy(
        "internal",
        '<link rel="StyleSheet" href="style.css">',
        "",
        "internal",
      ),
    /required by teacher/,
  );
  assert.throws(
    () => validateCSSPolicy("internal", "", "h1{}", "external"),
    /required by teacher/,
  );
  assert.throws(
    () =>
      validateCSSPolicy(
        "external",
        "<sTyLe>h1{color:red}</sTyLe>",
        "",
        "external",
      ),
    /required by teacher/,
  );
  assert.throws(
    () =>
      validateCSSPolicy(
        "external",
        '<p STYLE="color:red">x</p>',
        "",
        "external",
      ),
    /required by teacher/,
  );
  assert.equal(
    validateCSSPolicy(
      "external",
      '<link rel="stylesheet" href="style.css"><h1>x</h1>',
      "h1{color:red}",
      "external",
    ),
    "external",
  );
  const { d } = fixture(t),
    j = unknown(d, 0);
  d.act("publish", {
    title: "Internal",
    minutes: 1,
    html: "",
    css: "",
    cssPolicy: "internal",
  });
  const args = {
    id: j.identityId,
    token: "session-0",
    exercise: d.current().exercises[0].id,
    html: "<h1>x</h1>",
    css: "",
    cssMode: "internal",
  };
  d.act("draft", args);
  assert.throws(
    () => d.act("submit", { ...args, css: "body{}", cssMode: "external" }),
    /required by teacher/,
  );
  assert.equal(Object.keys(d.current().exercises[0].submissions).length, 0);
});

test("independent CSS needs an explicit safe virtual filename; raw HTML references remain authored", (t) => {
  const { validateCSSFilename } = require("./css-policy.cjs");
  assert.equal(validateCSSFilename("lesson.css"), "lesson.css");
  assert.equal(validateCSSFilename("练习.css"), "练习.css");
  for (const name of ["", "../lesson.css", "a/b.css", "bad name.css", "a.js"])
    assert.throws(() => validateCSSFilename(name));
  const { d } = fixture(t),
    j = unknown(d, 0);
  d.act("publish", {
    title: "T",
    minutes: 1,
    html: "",
    css: "",
    cssPolicy: "choice",
  });
  const args = {
    id: j.identityId,
    token: "session-0",
    exercise: d.current().exercises[0].id,
    html: "<!doctype html><html><head></head><body>no reference</body></html>",
    css: "body{color:red}",
    cssMode: "external",
  };
  assert.throws(() => d.act("draft", args), /CSS filename required/);
  d.act("draft", { ...args, cssFilename: "lesson.css" });
  assert.equal(d.current().exercises[0].drafts[j.identityId].html, args.html);
  assert.equal(
    d.current().exercises[0].drafts[j.identityId].cssFilename,
    "lesson.css",
  );
});

test("failed admission persistence rolls back both eviction and the replacement atomically", (t) => {
  const { d, advance } = fixture(t);
  for (let i = 0; i < 120; i++) unknown(d, i);
  advance(300001);
  const before = structuredClone(d.s);
  d.save = () => {
    throw Error("Disk unavailable");
  };
  assert.throws(() => unknown(d, 999), /Disk unavailable/);
  assert.deepEqual(d.s, before);
});

test("an ID-only roster keeps the documented unknown-identity rule; a named roster needs the exact trimmed name", (t) => {
  const { d, g } = fixture(t);
  d.act("roster", { text: "001\n002" });
  const joined = g.command("student", "s", "join", { id: "001", name: "", token: "t" });
  assert.notEqual(joined.identity.id, "001"); // missing roster name -> unknown identity
  const unknown = g.command("student", "u", "join", { id: "003", name: "X", token: "t" });
  assert.notEqual(unknown.identity.id, "003");
  const named = fixture(t);
  named.d.act("importRoster", { records: [{ id: "010", name: "Alice" }] });
  const wrong = named.g.command("student", "w", "join", { id: "010", name: "Bob", token: "t" });
  assert.notEqual(wrong.identity.id, "010");
  const right = named.g.command("student", "v", "join", { id: "010", name: "Alice", token: "t" });
  assert.equal(right.identity.id, "010");
});
