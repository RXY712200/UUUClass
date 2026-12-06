# Section 320 in-progress evidence

Owner confirmed on the actual Windows desktop that the corrected test wizard moved directly from Install to the progress page without the previous pause. The subsequent actual GUI runs exposed a separate real Windows progress-INI rename sharing violation; it is fixed in the same assignment using reader-compatible bounded writes, with completion emitted last. No component signature, hash, payload transaction or rollback protection was removed.

Measured source-side delay: an unset component stage expanded the external payload wildcard to the drive root during Inno file-size enumeration. GetComponentStage now returns a confined pending path until the verified stage exists. Actual log comparison: InitializeSetup→InitializeWizard fell from 18.749 s in the intermediate run to roughly 0.2 s; Install→bootstrap extraction begin fell from 19.272 s to 38–43 ms. This is TestMode timing, not a production UAC acceptance claim.

Final normal teacher/student GUI installs are being completed before delivery. Their raw logs/screenshots stay in the local release Evidence directory. No unrelated tests or CI were run.
