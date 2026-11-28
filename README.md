# UUUCLASS — local Phase A teaching implementation

Chinese teacher/student desktop interfaces, CodeMirror HTML/CSS editors, isolated preview, local authoritative classroom domain, attendance, exercises, drafts/submissions, rendered gallery and local history.

Run `npm ci`, `npm test`, then `npm run teacher` or `npm run student` on Windows with Node.js 24. The teacher can open local student windows. Run `node desktop-smoke.cjs` for automated desktop verification. This is a local demonstration; no cross-device communication is implemented.

See [REPORT.md](REPORT.md) for actual validation, architectural choices, coverage and limitations. Original requirements remain unchanged in PROJECT_HANDOFF.md. Independent acceptance is pending; source delivery does not include production installers.
