# NetScope development checklist

## Foundation
- [x] Inspect available environment and record blockers
- [x] Create project-specific contributor instructions
- [x] Create staged development checklist
- [x] Scaffold pinned React/TypeScript, Vite, Tailwind, and Tauri 2 project
- [x] Create original NetScope visual identity and Windows icon

## Application
- [x] Build accessible desktop shell and responsive navigation
- [x] Implement English and Arabic localization, RTL, and theme persistence
- [x] Implement passive Windows neighbor-cache reads and explicit bounded private-subnet ICMP sweeps
- [x] Implement local SQLite persistence and device editing
- [x] Implement device details, inferred network map, ping diagnostics, and activity views
- [x] Implement real internet speed test against Cloudflare measurement endpoints
- [x] Disable router controls when no real authorized adapter is available

## Quality and release
- [x] Add frontend unit tests
- [x] Run Rust formatting, ESLint, TypeScript type check, and production frontend build
- [ ] Run Rust compile, clippy, tests, and Tauri build (blocked by missing MSVC linker and Windows SDK; Windows network discovery remains unverified here)
- [x] Configure NSIS installer and x64 release workflow
- [x] Write README, changelog, dependency license documentation, and limitation notes
