(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.windowPolicyFor = api.windowPolicyFor;
})(typeof window !== "undefined" ? window : null, function () {
  function off() { return { active: false, onTop: false }; }
  // One final decision from a current authenticated student update. Cached
  // classroom views never justify restriction after release/loss.
  function windowPolicyFor({ result, joinInfo, hasJoinStatus, ended } = {}) {
    if (!result || !result.identity) return off();
    const current = result.classes && result.classes.at ? result.classes.at(-1) : null;
    if (!current || current.ended || ended) return off();
    if (hasJoinStatus && joinInfo?.phase !== "ready") return off();
    const policy = result.windowPolicy;
    if (!policy) return off();
    return { active: policy.active === true, onTop: policy.onTop === true };
  }
  return { windowPolicyFor };
});
