# UUUCLASS — local Phase A teaching implementation

Chinese teacher/student desktop interfaces, CodeMirror HTML/CSS editors, isolated preview, local authoritative classroom domain, attendance, exercises, drafts/submissions, rendered gallery and local history.

Run `npm ci`, `npm test`, then `npm run teacher` or `npm run student` on Windows with Node.js 24. The teacher can open local student windows. Run `node desktop-smoke.cjs` for automated desktop verification. This is a local demonstration; no cross-device communication is implemented.

See [A_CORRECTIONS.md](A_CORRECTIONS.md) for the current section 21.1 correction candidate, editing controls, 120-session evidence and limitations. [REPORT.md](REPORT.md) retains earlier validation. Current scope follows PROJECT_ROADMAP.md at `306d846973b521f423c55f8439feb61629bc66ee`; the historical PROJECT_HANDOFF.md is preserved. Independent acceptance is pending; source delivery does not include production installers.

Student preview is collapsed by default. Internal CSS uses the full HTML editor; an optional named CSS file appears only when selected, and the HTML must reference it. Teachers can lock the CSS method and select blank/built-in/custom starting code. Use the top Classroom menu for Excel import and the student-status dialog for roster/attendance/submission details.
