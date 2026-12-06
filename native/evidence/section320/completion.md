# Section 320 completion

Source: 3550ce5bc8062a0f0ba84d4b8a464e8f2b877d60. Version remains 1.0.0.

Fixed ordinary progress page plus separate unknown-total marquee; no marquee-page SetProgress calls. Known totals use real bytes. Preparation is shown before prerequisites/extraction; bootstrap-only files are dontcopy/noencryption, grouped explicitly, online compression is non-solid normal LZMA2. Offline compression is unchanged. Existing worker, trust, volume-root fix, transactional rollback and owner data are preserved. Silent operations do not create progress dialogs; duplicate operations are fenced and UI exceptions wait for child cleanup.

Actual GUI exposed and corrected two additional direct causes: unset external payload path caused drive-root enumeration before wizard/preparation; it now resolves to a confined pending path. Windows INI readers blocked telemetry-file rename; progress now uses bounded reader-compatible writes with completion last. Payload/journal atomicity and cryptographic verification are unchanged.

Actual final-source interactive TestMode installs completed for BOTH roles from Desktop copies, through the real Inno wizard, preparation, apply, file ownership/registration, commit, normal finish and actual native role launch. HKCU test identities, direct D-drive child targets and isolated user data protected the owner's installation. Preparation cancellation was exercised in the same wizard implementation. Known byte progress and unknown-phase visuals were observed; final runs had no runtime errors. No unrelated tests or CI were run.

Teacher/student: 312/367 responsiveness probes, zero unresponsive results, maximum 172/152 ms. InitializeSetup to InitializeWizard: 0.237/0.224 s. Install click to extraction: 0.046/0.042 s. Bootstrap extraction: 3.292/3.222 s. Owner also confirmed immediate entry to progress. These are actual non-elevated TestMode observations; production UAC-to-window timing remains owner-only, not claimed fixed by elevated testing.

Delivery: D:\UUUClass-Releases\1.0.0\Section320-Usability. Raw GUI logs/screenshots and failed-run evidence are retained there. finalization.json records all names, sizes and SHA-256, signed-manifest/bootstrap/archive binding checks and obsolete names. Existing signing key and shared archives reused; no native dependencies rebuilt or private kit regenerated.

Owner replacement only after separate authorization: pause installation/update use; upload new application ZIPs teacher f4ec0d9f5f3a09cb and student 084b06daafde1ab1 first; replace both online EXEs, both role manifests and release-inventory.json; retain shared runtime/media ZIPs. After all references are present and verified, remove old application ZIPs teacher 67e3ca73d69b55eb and student 45ab0a81ff49df8b. Never upload private kits/keys. Matching offline EXEs are in Offline-Backup. Production elevation/install acceptance follows owner authorization; do not confuse TestMode executables with delivery installers.

No AtomGit mutation, tag, merge, Stable claim or 1.1.0 work.
