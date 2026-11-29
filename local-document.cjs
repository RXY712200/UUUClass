// Pure local-document state shared by the renderer (via a plain script tag) and
// the Node tests. No filesystem access here.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LocalDocument = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function snapshot(document) {
    return {
      html: String(document?.html ?? ""),
      css: String(document?.css ?? ""),
      mode: document?.mode === "external" ? "external" : "internal",
      name: String(document?.name ?? ""),
    };
  }

  // Ordinary editor dirty state: compare the current buffers (and the CSS mode/
  // file name) with the last genuinely loaded/saved document. With no baseline
  // yet, any non-empty content counts as unsaved.
  function createLocalDocument() {
    let saved = null;
    let filePath = "";
    return {
      get path() {
        return filePath;
      },
      load(document) {
        saved = snapshot(document);
        filePath = typeof document?.path === "string" ? document.path : "";
      },
      isDirty(document) {
        const current = snapshot(document);
        if (!saved)
          return (
            current.html !== "" ||
            current.css !== "" ||
            (current.mode === "external" && current.name !== "")
          );
        return (
          current.html !== saved.html ||
          current.css !== saved.css ||
          current.mode !== saved.mode ||
          current.name !== saved.name
        );
      },
      markSaved(document) {
        saved = snapshot(document);
        if (typeof document?.path === "string" && document.path)
          filePath = document.path;
      },
      reset() {
        saved = null;
        filePath = "";
      },
    };
  }

  // Convert the document state into the main-process save contract
  // (writeSourceFile expects cssMode/cssFilename, not mode/name).
  function localSavePayload(document) {
    return {
      html: String(document?.html ?? ""),
      css: String(document?.css ?? ""),
      cssMode: document?.mode === "external" ? "external" : "internal",
      cssFilename: String(document?.name ?? ""),
    };
  }

  // After class end (or an authority revoke) the local buffer stays editable.
  // A student's own submission stays immutable, but the automatic final
  // collection must not turn the local copy read-only: it is the server's
  // snapshot, not the student's manual submission.
  function editorLocked({
    hasExercise = false,
    submitted = false,
    submissionAutomatic = false,
    exerciseClosed = false,
  } = {}) {
    if (!hasExercise) return true;
    if (submitted !== true) return false;
    if (submissionAutomatic === true && exerciseClosed === true) return false;
    return true;
  }

  // Network draft/submit are available only for the current active exercise and
  // a live identity; every state update recomputes this, so a later legitimate
  // exercise re-enables them.
  function networkActionsEnabled({
    classroomEnded = false,
    hasExercise = false,
    exerciseClosed = false,
    identity = "",
    submitted = false,
  } = {}) {
    return (
      !classroomEnded &&
      hasExercise &&
      !exerciseClosed &&
      typeof identity === "string" &&
      identity !== "" &&
      submitted !== true
    );
  }

  return {
    createLocalDocument,
    localSavePayload,
    editorLocked,
    networkActionsEnabled,
  };
});
