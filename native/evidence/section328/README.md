# Section 328.1 — completed private media deployment configuration

The previous SSH/identity blocker is resolved. The owner authorized a dedicated SSH identity and, after original media client/CA signing keys were unrecoverable, explicitly authorized a dedicated media client CA while preserving old trust and the server certificate.

Changes were confined to private deployment inputs and a small publisher-tool option for reusing an already signed runtime. No installed application code, installer, AtomGit attachment, public port, STCP route, scheduler, memory policy, AppId allocation or allowance ledger was replaced or redeployed. Existing 1.0.0 installations/releases were preserved.

The new CA signing key remains root-private on the VPS. Only the dedicated teacher client certificate/key and public trust bundle were transferred privately. The bundle places the client issuer first for the unchanged packaged formalReadiness implementation, then retains the complete original CA trust, including the existing server certificate issuer. The existing server certificate/key and business trust are unchanged. Only the media service was restarted after confirming no local teacher listener/installed role process, no connected media-control session, no native media workers/controller and a free native ingress port. Existing protected configuration backups are retained.

Basic verification passed:
- Actual teacher visitor/proxy authorization and target match the deployed native ingress; no example port or SSH forward was substituted.
- Client private key, issuing CA, validity and the preserved server identity/trust match.
- The production-signed portable configuration imports through the existing packaged 1.1.0 teacher provision-import operation and resolves embedded files.
- The restarted packaged core reports authenticated media-host readiness using the existing relay.
- A bounded TLS-only probe using the existing server certificate and updated ingress trust completed TLS 1.3 mutual authentication through the actual STCP route. The probe was not an RTC room or a native media/playback test; it closed afterwards, and the disposable teacher core/relay stopped normally.

Existing mechanisms were checked at deployment/readiness level, without load tests:

| Mechanism | Basic finding |
|---|---|
| Dynamic AppId scheduling | Existing deployed controller/scheduler and 15 configured operator slots retained; authenticated formal host ready. |
| Memory scaling | Existing deployed policy retained; historical real memory decision healthy, expansion permitted. |
| Workload migration | Existing migration/break-before-make scheduler remains deployed; no forced migration or paid workload was started. |
| Balanced allocation | Existing worker occupancy/normalized allowance allocation policy retained. |
| Usage accounting | Existing SQLite operations/provider observations/grants/broadcast records preserved; usage-sync timer active, last service result successful. |
| Allowance protection | Existing reservations, uncertain records and one protective AppId block retained; nothing reset or unblocked. |

These checks do not assert that every historical ledger row is settled: pre-existing uncertain records remain conservatively protected, and the latest historical controller receipt was not a clean successful stop. No new live session was started to investigate or alter those records. Actual broadcast, scaling/migration under load and ordinary classroom acceptance remain with the owner.

Delivery: `D:\UUUClass-Releases\1.1.0\Private-Deployment\owner.uuuconfig` and compatible `UUUCLASS-Deployment.zip`; a copy of the single importable configuration is on the owner's Desktop under `UUUCLASS-1.1.0\Private-Deployment`. Prior private inputs are in `Before-Section328`. Exact private artifact hashes and sanitized results are retained in the local release Evidence directory. No private material is committed.

The unchanged existing server certificate expires **29 December 2026, 06:54:45 (UTC+8)** and needs renewal before then. This task intentionally preserved it. No current configuration blocker remains; live playback and real automatic update were not claimed as verified. No publication, merge, full test suite, stress test or installer rebuild occurred.

Configuration-only regeneration can reuse the existing publisher-signed runtime through the builder's optional seventh CLI argument: `node packaging/windows/build-private-provisioning.cjs OWNER_SOURCE OPERATOR_SOURCE - PRIVATE_OUTPUT SIGNING_KEY EXISTING_RUNTIME_BUNDLE`. Signing/private inputs stay local; unchanged installers and public release archives are not rebuilt.

