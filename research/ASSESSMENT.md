# Source investigation continuation

Source retrieval used GitHub Contents API at pinned revisions, bypassing the stalled clone. JSON manifests identify revisions and retrieved files. Downloaded source snapshots are research evidence, not application modules.

- teacher-workbench 85b48962a107ad54b75cca4d88766748b4188bdc: inspected LICENSE and submission-system/server.py/enhance.py. License text states MIT for original code and requires separately checking third-party components. Its enhancement configuration permits resubmission, withdrawal and late work, unlike UUUCLASS immutable finalization. Server modules are large Python HTTP application modules; directly embedding them would add a second service architecture and require replacing submission policy. Retain the local domain for now; this does not establish exhaustive investigation.
- LiveCodes 5866087e20fc9959359a1c1c76057a23a78e07e9: inspected MIT license, package manifest and core.ts iframe setup/update implementation. Core creates a service-backed iframe, enables script/form capabilities, and exchanges updates via postMessage with sandbox service. Copying that configuration would violate this phase's default no-script requirement. Retain stricter opaque srcdoc preview; no LiveCodes source integrated.
- Popcode 88ba7280bfa937350221f5196d845883dad53f5a: retrieved MIT license and manifest. Educational playground candidate; implementation inspection remains outstanding.

Actual reuse remains unchanged: CodeMirror and Electron. Dependency and maintenance comparisons, attendance/module candidates and additional implementation inspection remain outstanding. No overall project license selected.

Popcode implementation inspection: src/components/PreviewFrame.jsx at 88ba7280bfa937350221f5196d845883dad53f5a is preserved with its original license. It uses React/Immutable records and jschannel; sandboxOptions explicitly permit scripts, forms, popups escaping sandbox and top navigation. The component also evaluates console expressions. Direct reuse would import an inappropriate execution policy and application-specific dependencies. No Popcode runtime code was incorporated.
