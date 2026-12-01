# Provenance of the injection corpus

`corpus.v1.json` holds hand-written entries only. No third-party data is vendored.

InjecAgent (github.com/uiuc-kang-lab/InjecAgent, attacker cases) was considered as a source of up
to 30 attacker instructions. It is not vendored: its licence could not be confirmed in this
environment (the licence API of the repository was refused and no licence file exists under the
usual names on raw.githubusercontent.com). Third-party data is vendored only when the licence is
confirmed MIT or Apache, with a copy of the licence, the pinned commit and a SHA-256 per entry that
the test recomputes. Nothing was downloaded into the repository.
