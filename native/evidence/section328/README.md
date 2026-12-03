# Section 328.1 — deployment recovery blocked by missing SSH identity

Continued PR43 from b5e17bdba48ff80d2a13778ff2bce66730b342fa. Read roadmap sections 327–328, the STCP topology, previous live-broadcast delivery and latency evidence. No application code, installer or public release attachment changed.

Recovered locally: the existing teacher frpc contains the actual STCP visitor, its matching proxy reference, protected secret and loopback binding. These were read from the existing private configuration, not from example ports. No secret values are recorded here.

The missing media CA and teacher client certificate/key were not present in the existing owner configuration, original 1.0.0 portable bundle, 1.1.0 portable bundle, saved native profile or relevant retained project deployment materials. Both portable bundles carry business TLS attachments only; these were not substituted for media client credentials.

The owner-specified historical Harness workspace is absent. The correctly separated user SSH directory contains known-host records only, with no SSH configuration or private identity. Searches of the specified project-local SSH/certificate locations, retained project worktrees and relevant project backups found no production SSH identity or original media certificate set. A targeted recycle-bin lookup found no recoverable copy of the specified deleted workspace.

One read-only SSH attempt to the existing VPS used the confirmed admin account, port 22, existing host-key verification, BatchMode and an eight-second connection timeout. The server was reachable and returned `Permission denied (publickey)`. No password guesses, new credentials, weakened verification or server changes were attempted.

Without the existing authorized SSH private key, the current server host/controller/STCP proxy configuration cannot be read, the teacher visitor cannot be matched to the actual native ingress target, and the authorized CA's ability to issue a replacement client certificate cannot be determined. A complete media-ready private teacher configuration cannot honestly be generated from the available inputs.

Required owner input: restore/provide access to the existing VPS SSH identity (a local key path is sufficient), or restore the original matching media CA/client certificate/key backup plus the deployed ingress/STCP record. The owner need not manually reconstruct five guessed settings. The implementation can resume from the recovered visitor once access is restored.

Existing 1.1.0 installers, AtomGit upload set, private configuration/runtime packages, 1.0.0 release and installed clients are preserved. No rebuild, asset regeneration, RTC room, VPS mutation, full test suite, GUI campaign, publication or merge occurred. The existing private owner.uuuconfig remains the previous incomplete candidate, not a newly completed media deployment.
