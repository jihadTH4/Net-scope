# NetScope development instructions

- Keep the native networking implementation in `src-tauri/src` and the UI in `src`.
- Never show sample network devices or synthetic test results in production screens.
- Label inferred network topology and inferred device classifications explicitly.
- Restrict discovery to the active local network unless the user configures an authorized range.
- Avoid administrator privileges and unsafe router-control techniques.
- Keep English and Arabic strings in the locale resources. Set `dir` from the active language.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` after UI changes. Run `cargo fmt --check`, `cargo check`, `cargo clippy`, and `cargo test` after Rust changes when the Rust toolchain is available.
- Update `DEVELOPMENT_CHECKLIST.md` as work is completed. Document hardware-dependent checks that cannot be verified.
