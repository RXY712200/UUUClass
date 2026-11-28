const { _electron: electron } = require("playwright");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "uuu-portable-"));
  let app;
  try {
    app = await electron.launch({
      executablePath: path.resolve("demo/UUUCLASS/runtime/electron.exe"),
      args: [`--user-data-dir=${data}`, "teacher"],
    });
    const page = await app.firstWindow();
    await page.waitForFunction(
      () => document.querySelector("#role")?.textContent === "教师端",
    );
    assert.equal(await page.evaluate(() => typeof classroom.act), "function");
    const ExcelJS = require("exceljs"),
      book = new ExcelJS.Workbook();
    book.addWorksheet("名单").addRow(["001", "示例学生"]);
    const bytes = Array.from(await book.xlsx.writeBuffer());
    const imported = await page.evaluate(async (bytes) => {
      await classroom.act("create", { title: "Portable Excel test" });
      return classroom.importRoster(new Uint8Array(bytes));
    }, bytes);
    assert.equal(imported.classes[0].students["001"].name, "示例学生");
    console.log(
      "PASS: portable Windows demo launches bundled Chinese teacher UI",
    );
  } finally {
    if (app) await app.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
