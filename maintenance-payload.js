(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.maintenancePayload = api.maintenancePayload;
})(typeof window !== "undefined" ? window : null, function () {
  function maintenancePayload(action, input = {}) {
    const payload = {
      studentId: String(input.studentId || "").trim(),
      reason: String(input.reason || "").trim(),
    };
    if (action === "window") payload.mode = String(input.value || "").trim();
    else if (action === "connection") payload.status = String(input.value || "").trim();
    else if (action === "attendance") {
      payload.check = String(input.value || "").trim();
      payload.value = input.decision !== "undo";
    } else if (action === "check") {
      const [check, outcome] = String(input.value || "").split(":");
      payload.check = String(check || "").trim();
      payload.outcome = String(outcome || "").trim();
    } else throw Error("Unsupported maintenance action");
    return payload;
  }
  return { maintenancePayload };
});
