const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Classroom } = require("./domain.cjs"),
  { Gateway } = require("./gateway.cjs");
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-roster-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const domain = new Classroom(path.join(directory, "data.json"));
  domain.act("create", { title: "Synthetic roster" });
  return domain;
}
test("names and missing identities persist without inventing ordinal IDs", (t) => {
  let d = fixture(t);
  d.act("importRoster", {
    records: [
      { id: "0001", name: "示例甲" },
      { id: "0002", name: null },
      { id: null, name: "示例乙" },
    ],
  });
  const c = d.current();
  assert.deepEqual(c.roster.slice(0, 2), ["0001", "0002"]);
  assert.equal(c.students["0001"].name, "示例甲");
  assert.equal(c.students["0002"].name, null);
  const unknown = c.roster[2];
  assert.equal(c.students[unknown].studentId, null);
  assert.throws(() => d.act("join", { id: unknown, token: "x" }));
  const restored = new Classroom(d.file);
  assert.equal(restored.current().students[unknown].name, "示例乙");
});
test("duplicate imported IDs fail atomically and private names do not leak", (t) => {
  const d = fixture(t),
    g = new Gateway(d);
  d.act("importRoster", { records: [{ id: "001", name: "教师可见姓名" }, { id: "003", name: "其他学生姓名" }] });
  const before = structuredClone(d.s);
  assert.throws(() =>
    d.act("importRoster", {
      records: [
        { id: "002", name: "a" },
        { id: "002", name: "b" },
      ],
    }),
  );
  assert.deepEqual(d.s, before);
  const response = g.command("student", "window", "join", {
    id: "001",
    name: "教师可见姓名",
    token: "a",
  });
  assert.equal(response.identity.name, "教师可见姓名");
  assert.ok(!JSON.stringify(response).includes("其他学生姓名"));
  assert.ok(!JSON.stringify(response).includes("students"));
});
test("headerless XLSX reads row one, missing cells and formatted leading zeros", async () => {
  const ExcelJS = require("exceljs"),
    { parseRoster } = require("./roster-import.cjs");
  const workbook = new ExcelJS.Workbook(),
    sheet = workbook.addWorksheet("名单");
  sheet.addRow(["0001", "示例甲"]);
  sheet.addRow(["0002", null]);
  sheet.addRow([null, "示例乙"]);
  sheet.addRow([3, "示例丙"]);
  sheet.getCell("A4").numFmt = "0000";
  const rows = await parseRoster(await workbook.xlsx.writeBuffer());
  assert.deepEqual(rows, [
    { id: "0001", name: "示例甲" },
    { id: "0002", name: null },
    { id: null, name: "示例乙" },
    { id: "0003", name: "示例丙" },
  ]);
});
test("XLSX importer rejects imprecise numeric IDs and formula cells", async () => {
  const ExcelJS = require("exceljs"),
    { parseRoster } = require("./roster-import.cjs");
  const workbook = new ExcelJS.Workbook(),
    sheet = workbook.addWorksheet("名单");
  sheet.addRow([12345678901234567890, "示例"]);
  await assert.rejects(
    async () => parseRoster(await workbook.xlsx.writeBuffer()),
    /Unsafe numeric/,
  );
  sheet.getCell("A1").value = { formula: "1+1", result: 2 };
  await assert.rejects(
    async () => parseRoster(await workbook.xlsx.writeBuffer()),
    /formulas/,
  );
});

test("matched identities bind roster; mismatches and missing names receive independent unknown records", (t) => {
  const d = fixture(t),
    g = new Gateway(d);
  d.act("importRoster", {
    records: [
      { id: "001", name: "示例甲" },
      { id: "002", name: null },
    ],
  });
  const first = g.command("student", "wrong", "join", {
    id: "001",
    name: "示例乙",
    token: "a",
  });
  assert.equal(first.identity.label, "未知1号");
  const second = g.command("student", "missing", "join", {
    id: "002",
    name: "",
    token: "b",
  });
  assert.equal(second.identity.label, "未知2号");
  g.command("student", "right", "join", {
    id: "001",
    name: "示例甲",
    token: "c",
  });
  assert.equal(d.current().sessions["001"], "c");
  assert.notEqual(first.identity.id, "001");
  d.act("attendance");
  g.command("student", "wrong", "confirm", {
    id: first.identity.id,
    token: "a",
  });
  d.act("publish", { title: "Unknown work", minutes: 1, html: "", css: "" });
  const exercise = d.current().exercises[0].id;
  g.command("student", "wrong", "submit", {
    id: first.identity.id,
    token: "a",
    exercise,
    html: "unknown student answer",
    css: "",
  });
  assert.equal(
    d.current().exercises[0].submissions[first.identity.id].html,
    "unknown student answer",
  );
  assert.equal(d.current().exercises[0].submissions["001"], undefined);
  const restored = new Classroom(d.file);
  assert.equal(
    restored.current().unmatched[first.identity.id].claimedName,
    "示例乙",
  );
  assert.equal(
    restored.current().exercises[0].submissions[first.identity.id].html,
    "unknown student answer",
  );
});

test("unknown identity allocation does not bind another window through token collisions", (t) => {
  const d = fixture(t),
    g = new Gateway(d);
  const a = g.command("student", "a", "join", {
    id: "x",
    name: "a",
    token: "same",
  });
  const b = g.command("student", "b", "join", {
    id: "y",
    name: "b",
    token: "same",
  });
  assert.notEqual(a.identity.id, b.identity.id);
  assert.equal(d.current().unmatched[b.identity.id].claimedName, "b");
});

test("a later unmatched entrant never inherits prior unknown work based only on identical claims", (t) => {
  const d = fixture(t),
    g = new Gateway(d);
  const first = g.command("student", "first", "join", {
    id: "missing",
    name: "same claim",
    token: "a",
  });
  g.release("first");
  const next = g.command("student", "next", "join", {
    id: "missing",
    name: "same claim",
    token: "b",
  });
  assert.notEqual(first.identity.id, next.identity.id);
  assert.equal(next.identity.label, "未知2号");
  assert.ok(d.current().unmatched[first.identity.id]);
});

test("a matched roster identity is never converted into an unknown record by a held seat", (t) => {
  const d = fixture(t),
    g = new Gateway(d);
  d.act("importRoster", {
    records: [
      { id: "001", name: "示例甲" },
      { id: "002", name: "示例乙" },
    ],
  });
  const joined = g.command("student", "window-a", "join", {
    id: "001",
    name: "示例甲",
    token: "a",
  });
  assert.equal(joined.identity.id, "001");
  assert.throws(
    () =>
      g.command("student", "window-b", "join", {
        id: "001",
        name: "示例甲",
        token: "b",
      }),
    /ID already has a session/,
  );
  // The rejected duplicate creates neither a seat nor a second record.
  assert.equal(d.counts(d.current()).total, 1);
  assert.deepEqual(d.current().unmatched || {}, {});
  // A name mismatch is still admitted as an independent unknown record.
  const mismatch = g.command("student", "window-c", "join", {
    id: "002",
    name: "别人的姓名",
    token: "c",
  });
  assert.equal(mismatch.identity.label, "未知1号");
  // After the seat is released the matched student joins the roster identity.
  d.act("disconnect", { id: "001" });
  g.command("student", "window-b", "join", {
    id: "001",
    name: "示例甲",
    token: "b",
  });
  assert.equal(d.current().sessions["001"], "b");
  assert.equal(d.counts(d.current()).total, 2);
});
