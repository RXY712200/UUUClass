# AtomGit online installation and component release preparation

The online installer and native updater share `packaging/windows/components.cjs`, one signed manifest and one local transaction engine. Classroom/media policy and Section 305 highlighting are preserved.

## Production prerequisites

The anonymous latest API returned **400 `No latest release found`**. The proposed v1.0.0 component attachment returned **404**. There is no real remote installation acceptance yet. Section 313 configures the owner production Ed25519 public key in both roles and the bootstrap. The matching private key stays outside the repository and delivery. Publication and actual attachment/CDN acceptance remain separate owner gates. A test key is never silently trusted by production.

Discovery is fixed to `https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases/latest?type=latest`. Exact stable tags, including `V`/`v`/no prefix, are retained. Attachment URLs are constructed from that tag and a validated filename under `/releases/{tag}/attach_files/{filename}/download`; release notes and arbitrary asset URLs are ignored. No QUIVELD request or access token is needed.

Production redirects default to `api.atomgit.com`. The publisher must verify actual anonymous attachment redirect hosts after a release exists and put only positively authorized HTTPS hostnames in the packaged `allowedDownloadHosts`. No CDN could be confirmed while the release was absent, so no unverified host was enabled.

The owner separately authorizes publication and supplies the trusted public key. Keep the private signing key outside Git, application, archives, logs and the Desktop delivery. Normal users never configure a feed, key or token. Populate the public channel before publishing and pass the identical channel to both role/bootstrap builds. Signing a manifest does not authorize restricted SDK redistribution.

## Contract and preparation

`uuuclass.components/1` binds exact tag/version, role, x64 architecture, bootstrap protocol 1, test/private status, component dependencies, ZIP identity/length/SHA-512 and every normalized installed file path/length/SHA-512. Ed25519 signs the UTF-8 JSON manifest. Editable local inventory is never trusted by existence/version alone. Newer local signed versions cannot be downgraded.

There are three useful groups: role application/business code, compatible .NET/Node/dependency runtime, and matching media/notices/source. Runtime/media are shared only after their entire inventories and bytes match between roles. ZIP bytes are deterministic. Missing/corrupt content selects its whole component; unchanged components and verified cached archives avoid downloads.

Stable release attachments are:

- `UUUCLASS-Online-teacher-x64.exe`, `UUUCLASS-Online-student-x64.exe`.
- `UUUCLASS-<version>-teacher-x64.components.json`, `UUUCLASS-<version>-student-x64.components.json`.
- Every content-addressed ZIP named by those manifests, plus `release-inventory.json` as preparation evidence.

Do not mark a release latest until every required attachment exists. The bootstrap's protocol/version is distinct from the installed product version. The existing pinned Inno, official bundled standalone Node, VC++ prerequisite and WebView2 preflight are reused. First install requires neither preinstalled Node nor .NET. Existing role identity, shortcuts, uninstall registration and user-data location are retained in production; fixture identities/data are isolated.

```powershell
./native/installer/build-online.ps1 -Version 1.0.0 -ChannelFile <authorized-public-channel.json> -SigningKeyFile <external-private-key.pem> -OutputDirectory <local-output> -IsccPath <ISCC.exe> -DotnetPath <dotnet.exe>
```

For an explicitly isolated private local trial, add `-FixtureOnly -IncludePrivateReceiver -MediaRuntimeRoot <authorized-existing-runtime>`. Its channel must explicitly contain `fixtureOnly:true`, `privateTrial:true`, an isolated public test key and a loopback API base. Two real role versions (1.0.0 and 1.0.1) are prepared in one batch. Do not copy that channel into production source or publish its SDK archives. Public payloads exclude restricted components unless separately authorized and must not be represented as complete private classroom payloads. `build-components.cjs` also signs already-prepared clean publish trees without publishing anything.

## Application, recovery and updates

All components are staged and checked before active files change. Unsafe/duplicate ZIP paths, symlink/reparse escapes, unexpected members, role/schema mismatches and hash/size failures are rejected. A local application lock and per-role Inno mutex prevent parallel mutation. Active native classrooms hold a named fence checked before setup preparation and application; the updater additionally checks its actual classroom authority before preparation/handoff. Transfers are bounded, partial files removed, verified caches retained for retry.

A flushed journal and complete backups precede changes. Ordinary replacement failure rolls back. The next ordinary setup automatically recovers an interrupted transaction before planning again. A verified install retains the prior files in `<install-root>.uuuclass-previous`; user data and unrelated files are not selected for removal. With the app closed, the same maintenance engine can restore that backup using `--command recover --previous true`, the matching trusted channel and role. Admin installations require the authorized installer/elevated maintenance context for restoration. This is a recovery option, never a normal user prerequisite. The original full private offline installers remain an independent fallback.

Startup is bounded and fail-open on network/release/trust errors. A verified applicable update or repair defaults to installation without a normal startup skip button. Active classes are not interrupted. Failed-version loops are suppressed and manual retry remains. Unknown UAC handoff prevents a second installer; refusal is distinct. Success requires an actual restarted role/version acknowledgement after file verification, not only an installer exit or process handle. Failed relaunch is recorded and the previous backup retained. An old pre-307 client with empty trust settings is not claimed to migrate automatically.

## Owner acceptance

The private Desktop delivery includes both test-role bootstraps, exact archives/manifests for two real versions, a bundled Node loopback feed and launch scripts. Start the clearly labelled local feed (1.0.0 initially), install each test role normally, then close it and remove one test-install-owned application/media file. Rerun the same bootstrap to verify component repair. Change `selected-version.txt` to `1.0.1`, reopen each role and test the semi-mandatory upgrade, normal UAC and ordinary usage. Stop the feed afterward. Do not remove user data or change the preserved `D:\Teacher` or `D:\Student` installations.

Disposable directory fixtures and safe helper refusals are not actual elevated installation evidence. Owner interactive installation, file locks/UAC, upgrade, uninstall and real authorized AtomGit publication remain separate acceptance gates.

Installer maintenance is bounded to ten minutes (plus a 15-second hard-exit margin), separately from the native updater's 150-second network preparation. Full real-payload staging/backup involves thousands of files; a short RPC timeout is not used as the installer file-transaction deadline. The core does not redundantly hash the same staged tree at handoff: setup reconstructs and verifies its own payload before activation, and the bootstrap executable itself is independently verified/held.
