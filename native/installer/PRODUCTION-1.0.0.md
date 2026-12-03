# Section 313: production preparation, not publication

The production Ed25519 public key is packaged in `core/update-defaults.json` and the online bootstrap. Keep its matching private key only in the owner's release-key directory. Ed25519 payload signing does not provide Windows Authenticode publisher reputation; ordinary SmartScreen/UAC protections remain enabled.

Build once from a committed PR43 revision:

```powershell
./native/installer/build-production.ps1
node packaging/windows/build-private-provisioning.cjs <existing-owner-config> <existing-operator-config> <existing-runtime-root> D:/UUUClass-Releases/1.0.0/Private-Deployment <external-production-private-key>
```

`build-production.ps1` publishes each role once. Its exact trees supply both signed online components and offline installers; offline copies also carry the signed installed inventory. No restricted SDK, receiver or deployment configuration is part of those public trees. Node, self-contained .NET, the VC++ prerequisite and the approved LGPL capture runtime/source/notices are included. WebView2 remains a Microsoft-managed prerequisite: install it from Microsoft first if it is absent; the existing setup preflight provides guidance. Offline recovery does not need AtomGit once this prerequisite is present.

## Private provisioning

Use **设置 → 导入配置／运行组件…**. The teacher's existing configuration import also uses this entry.

- `.uuuconfig`: merges teacher client profiles and resolves embedded client certificates, CA, relay configuration and publisher-signed frpc into teacher User Data. Existing plain profiles remain supported. `ownerOperations` is owner-only archival data, never persisted by the client or sent to the server/student. Import does not deploy the VPS.
- `.uuuruntime`: verifies the production signature, receiver protocol, exact pinned SDK version, Windows x64 identity, member inventory and bytes before activating a new directory. Invalid replacements leave the active pointer unchanged. Receiver/SDK files are loaded only through the trusted inventory.
- Combined ZIP: exactly `owner.uuuconfig` plus `volcengine-windows-x64.uuuruntime`. Teachers import both; students read only the runtime member and do not extract or store the configuration member. Give students the standalone runtime, not the private combined kit.

Restart after import. Configuration stays in the existing role's User Data. Compatible runtime is shared under `%APPDATA%\UUUCLASS\runtimes`, outside both installation directories. Installer repair/update/uninstall owns application files, not these imports. Normal reinstall reuses them. Explicitly preserve this directory when transferring/backing up user data. Runtime validity is checked again at startup; missing/damaged files prompt reimport. No AtomGit runtime download is needed.

The local SDK DLL reports version 3.60.107.2100. Its exact file inventory and receiver hash are signed. Existing notices are retained. This is a private owner kit made from existing materials; public SDK/receiver redistribution rights have **not** been established.

## Owner publication gate

1. Keep `Private-Deployment` local and restricted. Never upload it, signing keys, owner profiles or SDK/receiver files. `Offline-Backup` is the owner's recovery set.
2. Upload **every file in `AtomGit-Upload` only** to the owner's authorized `v1.0.0` AtomGit release. Do not mark latest before every referenced attachment is available. This assignment does not authorize that upload or create a tag.
3. Before marking latest, anonymously request the exact manifest and bootstrap attachment download routes under `https://api.atomgit.com/api/v5/repos/Phoenix3084/UUUClass/releases/v1.0.0/attach_files/<filename>/download`, recording each HTTPS Location without credentials. Validate ownership/authorization of any CDN hostname. The current channel permits only `api.atomgit.com`; it deliberately rejects unknown redirects.
4. If AtomGit redirects to another legitimate host, add only that verified hostname to production `allowedDownloadHosts`, rebuild both online bootstraps and role application payloads from one new committed revision, regenerate their signed manifests, and replace the preparation set **before** finalizing the first release. Do not merely edit an already signed manifest or disable redirect checks. This conditional finalization cannot be completed before actual attachments exist.
5. Verify anonymous attachment bytes against the delivered SHA-256 inventory and signed manifest before setting latest. Then perform actual ordinary Windows installation and later the authorized real 1.0.0 → 1.1.0 update. No synthetic second product version is created here.

Interactive installation/UAC, actual AtomGit downloads and a live classroom broadcast remain owner acceptance, not inferred from source/build checks. No release, merge, deployment or paid signing action is performed.
