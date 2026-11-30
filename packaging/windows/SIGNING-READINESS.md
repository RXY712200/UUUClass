# Signing readiness — not a public distribution approval

The current role applications, inner NSIS installers and outer bootstrap installers are unsigned. No approved public signing identity was supplied; local CurrentUser/My and LocalMachine/My enumeration returned no code-signing certificate. No certificate was created, purchased, installed or used, and no binary was submitted externally.

The required order is:

1. With a separately approved trusted identity, sign installed role executables and applicable package-owned executables before packaging. Preserve existing vendor signatures; do not re-sign unrelated runtime files without rights.
2. Build/sign the inner NSIS installer, including its generated uninstaller, using the supported electron-builder signing configuration. `signAndEditExecutable: false` currently prevents relying on the existing build as proof that installed application binaries are signed; final signing configuration must explicitly cover them.
3. Wrap the inner installer, then sign the final outer EXE. The bootstrap parser now locates its overlay before the PE security directory, allowing Authenticode's appended certificate and alignment bytes. It never treats parsing that table as verification of trust.
4. Verify the actual outer EXE, embedded NSIS payload and installed binaries with Windows Authenticode verification. Generate the signed update feed and final artifact hashes only after all wrapping/signing/timestamping. Keep the existing AtomGit distribution and Quiveld pointer; no distribution migration is required by this repair.
5. Perform ordinary default-security install, Finish/startup, update and uninstall verification using the real signed candidate. These gates are outstanding; format fixtures are not signed-artifact validation.

The focused `bootstrap-footer.test.cjs` uses synthetic certificate-table bytes to exercise unsigned files, all eight alignment positions and an invalid range. It does not generate a certificate or claim publisher trust.

Microsoft distinguishes publisher identity from file/publisher reputation: even a newly signed legitimate file can initially warn. Self-signing is not public trust, and neither a valid certificate nor any source change warrants a universal zero-warning promise. See [SmartScreen reputation](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation) and [code-signing options](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options). The on-disk certificate table offset follows [Microsoft PE format](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format).

No security exclusion, policy change, removal of download trust metadata, sandbox-disable flag or forged publisher identity is an acceptable substitute. An actual verified false positive can later be submitted through [Microsoft's official submission route](https://www.microsoft.com/en-us/wdsi/filesubmission), only with owner approval. No actual malware detection for this product was established from the available protection history. Signing also has not been proved to resolve the current native Windows sandbox initialization denial.
