const ExcelJS = require("exceljs");
function text(cell, { identity = false } = {}) {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (identity && !Number.isSafeInteger(value))
      throw Error("Unsafe numeric student ID; store long IDs as text");
    const format = cell.numFmt || "";
    if (identity && /^0+$/.test(format) && Number.isInteger(value))
      return String(value).padStart(format.length, "0");
    return String(value);
  }
  if (typeof value === "string") return value.trim();
  if (value.richText)
    return value.richText
      .map((run) => run.text || "")
      .join("")
      .trim();
  if (value.text !== undefined) return String(value.text).trim();
  throw Error("Roster cells must contain text or numbers, not formulas");
}
async function parseRoster(bytes) {
  if (!bytes || bytes.length > 5 * 1024 * 1024)
    throw Error("Roster file exceeds 5 MB");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes));
  const sheet = workbook.worksheets[0];
  if (!sheet) throw Error("Excel workbook has no worksheet");
  const records = [];
  sheet.eachRow((row) => {
    const id = text(row.getCell(1), { identity: true }),
      name = text(row.getCell(2));
    if (!id && !name) return;
    records.push({ id: id || null, name: name || null });
  });
  if (records.length > 120) throw Error("Maximum 120");
  if (!records.length) throw Error("Roster file is empty");
  return records;
}
module.exports = { parseRoster };
