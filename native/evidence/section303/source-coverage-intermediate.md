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
