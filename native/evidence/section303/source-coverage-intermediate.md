# Section 303 source coverage checkpoint

The entries below were read in full, with subsequent diffs rechecked where applicable. This is a partial source-review record. The list does not represent the independent review of the whole tree or the final post-fix pass. All files absent from this list have no full-read result recorded here.

Revision: `41cdfeb2238dc184870b9bccd6bc346244b79dfe`.

| Path | Reviewed Git blob |
|---|---|
| `gateway.cjs` | `f0f20e25676d5d8433105d1adc4b181e80ec6aa4` |
| `integration/media/embedded-surface.mjs` | `16997e7a221870dc9f209a9c96c6a99c3b035955` |
| `integration/media/formal-client-runtime.mjs` | `54205dd762dfaa7d03b4a8a3ac2e7780aa187d0c` |
| `integration/media/formal-contract.mjs` | `f1dc77ee0259f01946ad9193aa73500953a4d0aa` |
| `integration/media/linux-agent.mjs` | `de777d6836e01b2f8687409e99f25dce6eda4af0` |
| `integration/media/live-receiver.mjs` | `2b5add24bc56e89aceea38c0edc31d3660c92065` |
| `integration/media/server-link.mjs` | `68ae63688ed22b7030c65c56b1d15703b8173506` |
| `integration/media/server_agent.py` | `1422ec302ad9fd7f66734a958010b078d982e56a` |
| `integration/media/windows-host.mjs` | `2ff629546fc01016598d3527f33ab580d8b84049` |
| `local-source.cjs` | `000139a021cc89c37cb48294f9c49452cddd14b5` |
| `material-cache.cjs` | `a8c40d314421e8f5d379bdb2bbd1f51917e9ca27` |
| `native/core/frame-bridge.cjs` | `ee9895e288a8bfe63064627f287bea051e33d20f` |
| `native/core/host.cjs` | `467d10d7100fc97a8d4f1e7430fa706ed90f9912` |
| `native/core/main.cjs` | `ef30a51d7e608a6fa93679b521f9150973aed1f8` |
| `native/core/preview-ops.cjs` | `02d9ef34383b546528d3fc63863eeff7b551ba42` |
| `native/core/student.cjs` | `5f282a21a9bcdf730d0da46edf9e3d3fd40553ad` |
| `native/core/update-ops.cjs` | `fb27c13eb22f0bc1faabfc7f9bf45abe69f88618` |
| `native/installer/UpdateHandoff.cs` | `e7002ca55237878672c4baa6020a072cf20ba35d` |
| `native/UUUClass.Native/App.xaml` | `57b30c6668a4e3f50d24bf2672a614710c8fa813` |
| `native/UUUClass.Native/App.xaml.cs` | `6ab8da21a9b982b797a6d0f7fb917cc2c4edf371` |
| `native/UUUClass.Native/ChoicePicker.cs` | `7820aa0c66ce4014a8b3890ef975599bf85fbf5a` |
| `native/UUUClass.Native/Core/CoreClient.cs` | `4c04ee73e9b80b63ddbf91bde76cd905fbd5cee9` |
| `native/UUUClass.Native/Core/Json.cs` | `2d96b329499cb9d31fd2db8fbbb545553f9765f3` |
| `native/UUUClass.Native/Core/UiBridge.cs` | `2da66de08844df83a8bb15500bc560820a993d5d` |
| `native/UUUClass.Native/Drops.cs` | `fde0d22eb401dd3cee57832b3654e0387b8e9f78` |
| `native/UUUClass.Native/MainWindow.Editor.cs` | `2af471cf21bdab99f30a13c779d2a5a3ddd580d2` |
| `native/UUUClass.Native/MainWindow.xaml.cs` | `76d67a00fddc12c22e9a59ca3c23161eb4b3b171` |
| `native/UUUClass.Native/ToggleSwitch.cs` | `ed01ad48f8fb39602ee50c2489a16dad94ddfcbd` |
| `native/UUUClass.Native/UpdateWindow.cs` | `25788fb9add9342ec5b1b28516590fdce524d9c9` |
| `native/UUUClass.Native/UUUClass.Native.csproj` | `fdd64ffbb5a6cbeb3d9f73d73e3cf809854ecf2c` |
| `server-profile-ipc.cjs` | `4bced6917bff63d960b731570cd78a17438d78f1` |
| `server-profiles.cjs` | `3be59895557b8d84ba14a34efd8959f14995eab9` |
| `student-maintenance-ipc.cjs` | `7148d0b73bba3ad274f68696a5eb23a285142c26` |

Project-owned historical paths, tests and deployment sources remain in the inventory unless an explicit exclusion has been reviewed. No exclusions are claimed from the checkpoint list.

## Additional reviewed files

These project-owned files were read in full, with changes reviewed against the listed blobs. This is an incremental record. The whole-source review and post-fix pass remain open.

| Path | Reviewed Git blob |
|---|---|
| `.github/workflows/formal-server-runtime.yml` | `1f7d8454431c6d2372e0dd306bd26c2bb66e4789` |
| `.github/workflows/windows.yml` | `8e4cea7b900bfe0342d27cc06e44c62a2a72e8bd` |
| `css-policy.cjs` | `a7786f250b7c8374882b889dc1d93f24b316be2d` |
| `desktop-smoke.cjs` | `9f3152d96a1bb2ed0d6ddbfcebed80a7afa04cd3` |
| `local-document.cjs` | `e476445a2d03c6e776d87dcc33f821f1113c1695` |
| `local-source.cjs` | `135b6fa5c47cefb8c5344b0d9490b6edabd985ce` |
| `local-source.test.cjs` | `48ce57ee995ced4c8c9ced5aada1326702715f42` |
| `native/UUUClass.Native/EvidenceTools.cs` | `8a07cd1a902ca0df4bf41f93f3c183e0bf5d758c` |
| `native/UUUClass.Native/UpdateWindow.cs` | `7ff819bf237123b987b39865e498e8f4102dd707` |
| `native/core/update-ops.cjs` | `fb27c13eb22f0bc1faabfc7f9bf45abe69f88618` |
| `native/installer/UpdateHandoff.cs` | `bf733a11c485303220297edc5ae54f07b446456b` |
| `native/installer/inno/uuuclass-setup.iss` | `d562f95da5105e2d7b65dca10a5a012cf43df741` |
| `native/stage-core.mjs` | `787bf71b7b00d000552e9c6d5089072e5dbef27f` |
| `packaging/windows/cleanup.test.cjs` | `ee1c061e5f29f966b1ea2acfe8e3adfbdfce8992` |
| `roster-import.cjs` | `f354c0b0013e058dd056a2e8060923c73f9d21af` |

## Continued full-file review

Reviewed current file bodies and their directly relevant caller contracts. The private installer verifier change requires its final artifact run. Remaining files still require review.

| Path | Reviewed Git blob |
|---|---|
| `native/core/media-teacher.cjs` | `076ec4b72cda5a31fae82ac7fcf839df3e5c993f` |
| `native/core/media-student.cjs` | `d7cd221265301c30d8243b04ac05e09c4ea6769d` |
| `native/core/media-runtime.cjs` | `900602fe4b86faa01812737b49350a5e587523a3` |
| `native/UUUClass.Native/MainWindow.Media.cs` | `058c6a865703d93ba2767fdb6c5f2c4a87f772a5` |
| `native/UUUClass.Native/Theme.xaml` | `52463f0e35377055ee4980b33988bf3615174e84` |
| `native/installer/harvest.mjs` | `80f9abd7abe03ecfdfa2ca979769648b950acc1d` |
| `native/installer/build-msi.ps1` | `758c43ab1935e05853851283a2ea0024a6f2832e` |
| `modules/local-screen-media/src/process.mjs` | `92c48200caed84069cc7924f3569333946aaf7e8` |
| `modules/local-screen-media/src/receiver.mjs` | `8ad66ba055de5fc0b67efec7ed26334142b65d23` |
| `modules/local-screen-media/src/player.mjs` | `53e4bd7fe18dca28daf236d8bbcf1e1d0cea6fb5` |
| `modules/local-screen-media/src/runtime.mjs` | `e843b7c84d077c97614608a1b8f7d54f9f284c2b` |
| `modules/local-screen-media/src/settings.mjs` | `9cbceb92022596dfaa0f3fbe1a0743f7832cc7cc` |

## Media source, helper, wire and runtime recipes

Read full file bodies, including callback memory ownership, stream generation changes, bounded queues, source selection, TLS and shutdown paths. The source download recipe correction is recorded separately in Git.

| Path | Reviewed Git blob |
|---|---|
| `modules/local-screen-media/src/rtc-ipc.mjs` | `2c7d3964c7e28b002c2a31e86dfc3d75b8c2214b` |
| `modules/local-screen-media/src/rtc-bridge.mjs` | `ffe9f64a67151adae3868b1ccd5ac4f1c75983a7` |
| `modules/local-screen-media/src/electron-adapter.mjs` | `367c622cff9b52544a1b41d4fcf8e5ac83800d13` |
| `modules/local-screen-media/src/protocol.mjs` | `a1a56b4d7d4cf15b4a58384780b34a497cd7bf6f` |
| `modules/local-screen-media/src/source.mjs` | `d1dda1c5575135efadfb134d982a4b57e5e46441` |
| `modules/local-screen-media/src/s3-adapter.mjs` | `9e5681eed2fd9adddd8b413dc6036f11836707d7` |
| `modules/local-screen-media/src/media.mjs` | `34c9dc37362d582fb4fee8b0d0e92e4cf89b0aba` |
| `modules/local-screen-media/src/cli.mjs` | `39f9d6afa971293d415adc5aa63e09893ea92b0b` |
| `modules/local-screen-media/tests/rtc-ipc.test.mjs` | `d4ff60a7c902c12b872111facddab611743b6ad3` |
| `modules/local-screen-media/tests/protocol.test.mjs` | `bd50ff575ecbe4a5383ba1925db41fbe4f537358` |
| `modules/local-screen-media/tests/adapter.test.mjs` | `7fc23bf80c6d5d586bec872de5096dd2530db26f` |
| `modules/local-screen-media/tests/presentation-generation.mjs` | `6ebe1d1387d0342063dbca6510bc9e21e5e6ade4` |
| `modules/local-screen-media/scripts/package-runtime.ps1` | `152b7ae457598050c5c9c4148e7026abeb2e8078` |
| `modules/local-screen-media/scripts/build-receiver.ps1` | `a724a61f57fc86d995d2711426102b58a66b749a` |
| `modules/local-screen-media/scripts/build-runtime.sh` | `bb9386c34d29ea454a9a4b254320f180f5201b72` |
| `modules/local-screen-media/build.ps1` | `bd6be4ea29bc200ede7563b451f73e2ee84b783c` |

## Classroom archives, review and deployment

Read full bodies and checked the relevant current domain fields, media payload contracts and runtime entry paths. Corrected end-time export and the installed server Node path. Existing statistics/archive regressions passed with a direct numeric-ended timestamp assertion.

| Path | Reviewed Git blob |
|---|---|
| `review.cjs` | `6e92f33ebccbfab1713aa7fcee96d78d7afa3df5` |
| `thumbnails.cjs` | `17a8c0417bd4967d4b56e9a29034fabf0b1282ec` |
| `update-hooks.cjs` | `5db81559946522c95cd83128be07ca1996ef6c09` |
| `window-policy-client.js` | `a3ab6c89afafb546147b9c0c09d11d9dc7ac395c` |
| `maintenance-ipc.cjs` | `1d4e05eceed67f5ce0fc0045d6bd91ae6d8f31b2` |
| `maintenance-payload.js` | `7d913e559bf9e8d67894cf92fe46707044667e1d` |
| `maintenance.cjs` | `8e87c14321c04cb7802f1c79e04f40207130e918` |
| `deployment/business-relay/frp-lifecycle.cjs` | `485cf244666a102ac1de3c1744374e369d64b58b` |
| `deployment/server/generate-controller-config.mjs` | `0092c143077b637ca762683f04d00e842deb12b7` |
| `deployment/server/sync-usage.mjs` | `49681b1d5a1f3113d2fa2ad1265bd976ba61ff04` |
| `deployment/server/install-server.sh` | `083f0dff16f9753288d1015a4aaeda57b67eadb3` |
| `deployment/server/stop-server.sh` | `bb649d1943c3d7c4087435f03d1764f1a6d2c4e8` |
| `deployment/server/install-token-tool.sh` | `2b9499965762fd3343ca0fe6032b693d314966a7` |
| `deployment/server/build-token-tool.sh` | `274de2cab7d12dc4c3ecc47b637be886e02e08ae` |
| `deployment/business-relay/scripts/start-frpc.ps1` | `b3d5600c5eb504be37bccfc8c360fb7110add6ec` |
| `deployment/business-relay/scripts/start-frps.sh` | `9b7b55db95d08bdcdf917b351ede8c82a6a9442c` |
| `integration/teacher-host.mjs` | `92b5ee346ee81936ba94bd08ef0cb66a5b843b00` |
| `integration/join-bundle.mjs` | `f077098618351166494b153d4cb668276af44a1f` |
| `native/UUUClass.Native/Dialogs.cs` | `907371125a7cb5376682c3569bf6d092bebfaefe` |

## Student workflow and corrected source rechecks

Read complete student workflow and shared XAML. Rechecked the corrected archive/statistics fields, installed server entry, private verifier and source download recipe. Statistics and archive regressions passed 21 checks. The server script passed bash syntax checking.

| Path | Reviewed Git blob |
|---|---|
| `native/UUUClass.Native/MainWindow.Student.cs` | `14243ff0d7d5b55d5acff95af1ef9a953e28a688` |
| `native/UUUClass.Native/MainWindow.xaml` | `62e0020f68907fd0e82216dc2404b2b5fe8a9d50` |
| `native/core/tests/frame-bridge.mjs` | `f86bf255d73c7be329336051c58172615f199410` |
| `native/core/tests/preview-document.mjs` | `cd3258752d164782264b1c248784ef4600bd10da` |
| `statistics.cjs` | `c6ef3d9e2ec21d114bfdb29ecd077416b8e78d0d` |
| `classroom-zip.cjs` | `223a14225e3546b0cd168ad3eaf305d3a5a95e1b` |
| `deployment/server/start-server.sh` | `562babc687ba433e5204df451e0592a0bc964ab4` |
| `native/installer/verify-setup.ps1` | `fb8bb71024e34704ec178da0bdfe971a4f6b9a1e` |
| `modules/local-screen-media/scripts/prepare-runtime.ps1` | `aa86031a04e0c8025246b50e53794661308832f8` |

## S5 controller and scheduler review

Read complete controller, scheduler and ledger bodies. Found and corrected old presence-record cleanup removing the current prompt index. A directed two-prompt sequence and the existing S5 runtime suite passed. Complete teacher dialog review found stale protected edit buffers and uncaught text-roster read errors, both corrected with a successful teacher build. Modified file revisions are recorded by their correction commit.

| Path | Reviewed Git blob |
|---|---|
| `modules/server-media/src/s5_controller.py` | `86a1672bfb68fbbe98fd8a93bf5c47a574350fe4` |
| `modules/server-media/src/s5_usage_sync.py` | `7dd334f7255000c2a67494320052df31959e6e62` |
| `modules/server-media/src/s5_scheduler.py` | `02e87ea90b805d3c79ebcde522ab8336d2338e01` |

## Corrected runtime and dialog recheck

Reviewed complete modified bodies after correction. Native teacher workbench was read in full and its diagnostic field mismatch corrected. Teacher build and a reflection call to the compiled BuildDiagnostics method confirmed an authoritative warning reaches the displayed text.

| Path | Reviewed Git blob |
|---|---|
| `modules/server-media/src/s5_runtime.py` | `41089f8745c1d703d3377ad18d228fdcbdf128ea` |
| `native/UUUClass.Native/MainWindow.Dialogs.cs` | `5c27032904a63eada66c2a9ca4373166ebfdf452` |

## Teacher workbench and native wire review

Read complete bodies including teacher library, gallery, review, history, Win32 source monitoring/presentation, S3 queue and wire parsing. Cross-checked thumbnail dimensions against the domain. The teacher diagnostic correction was rechecked in compiled code.

| Path | Reviewed Git blob |
|---|---|
| `native/UUUClass.Native/MainWindow.Teacher.cs` | `92f31f0618e6d4a1427ba592deeba2a8ac178726` |
| `modules/local-screen-media/src/native.cpp` | `eec96222e2002647a07c677cb1387c48811f19d7` |
| `modules/server-media/src/s3_queue.h` | `63b98094aecb23c1fb5b715b8e7f3ec3692233c0` |
| `modules/server-media/src/s3_queue.cpp` | `fd24baeb35bf3f56e3be998b29f6aceef7f28c5e` |
| `modules/server-media/src/s3_wire.h` | `1d6fed01c196c28c317870ed30498b96950cbc54` |
| `modules/server-media/src/s3_wire.cpp` | `1654d593b06c1a68359af3a1c7d65561c58bb374` |
