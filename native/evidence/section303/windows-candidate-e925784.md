# Current desktop installers

The two ordinary 1.0.0 x64 Setup executables were built at `e925784c822143057e78ab0a2a3816f09e571e41`. They supersede the 5169c1c packages. The [manifest and extraction checks](setup-e925784.json) record the SHA-256 and 7,033 matching application files per role. The [installer assertions](setup-e925784-check.txt) passed before copying both EXEs to the Windows desktop. The copied bytes matched the manifest. These are unsigned private verification candidates.

The source change since the prior packages limits the WPF window drag handlers to file data. A handler probe with actual WPF drag event arguments verified plain source text is left for the editor and an HTML file is accepted with copy semantics. Both extracted role applications ran the combined editor/preview simulation again and rendered the [teacher](editor-e925784-teacher.png) and [student](editor-e925784-student.png) windows. Refer to the [previous evidence and reproduction commands](windows-candidate-5169c1c.md) for the unchanged highlighter, material transfer, core and packaging paths.

The owner reserved actual interactive installation, upgrade and uninstall. The exact source coverage and remaining project acceptance are tracked in the [review register](disposition-intermediate.md) and [coverage checkpoint](source-coverage-intermediate.md).
