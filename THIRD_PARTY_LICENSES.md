# Dependencies and licenses

Direct frontend dependencies and their declared npm licenses are listed below. Exact direct and transitive npm package versions are pinned in `package-lock.json`. Rust dependency versions are pinned by `src-tauri/Cargo.lock`.

| Package | Version | License |
| --- | ---: | --- |
| `@tauri-apps/api` | 2.9.1 | Apache-2.0 OR MIT |
| `@tauri-apps/plugin-opener` | 2.5.3 | Apache-2.0 OR MIT |
| `@xyflow/react` | 12.9.3 | MIT |
| `@fontsource-variable/inter` | 5.3.2 | OFL-1.1 |
| `@fontsource/noto-kufi-arabic` | 5.3.1 | OFL-1.1 |
| `i18next` | 26.3.4 | MIT |
| `lucide-react` | 0.577.0 | ISC |
| `motion` | 12.35.0 | MIT |
| `react` | 19.2.4 | MIT |
| `react-dom` | 19.2.4 | MIT |
| `react-i18next` | 16.3.5 | MIT |
| `recharts` | 2.15.4 | MIT |
| `zustand` | 5.0.11 | MIT |
| `rusqlite` | 0.37.0 | MIT |
| `serde` | 1.0.230 | MIT OR Apache-2.0 |
| `serde_json` | 1.0.157 | MIT OR Apache-2.0 |
| `tauri` | 2.13.1 | Apache-2.0 OR MIT |
| `tauri-build` | 2.8.1 | Apache-2.0 OR MIT |
| `tauri-plugin-opener` | 2.7.3 | Apache-2.0 OR MIT |
| `chrono` | 0.4.46 | MIT OR Apache-2.0 |
| `thiserror` | 2.0.21 | MIT OR Apache-2.0 |

| Build and test package | Version | License |
| --- | ---: | --- |
| `@eslint/js` | 9.39.2 | MIT |
| `@tailwindcss/vite` | 4.2.1 | MIT |
| `@tauri-apps/cli` | 2.9.6 | Apache-2.0 OR MIT |
| `@types/node` | 24.10.1 | MIT |
| `@types/react` | 19.2.7 | MIT |
| `@types/react-dom` | 19.2.3 | MIT |
| `@vitejs/plugin-react` | 5.1.2 | MIT |
| `eslint` | 9.39.2 | MIT |
| `eslint-plugin-react-hooks` | 5.2.0 | MIT |
| `eslint-plugin-react-refresh` | 0.4.24 | MIT |
| `globals` | 16.5.0 | MIT |
| `tailwindcss` | 4.2.1 | MIT |
| `typescript` | 5.9.3 | Apache-2.0 |
| `typescript-eslint` | 8.76.0 | MIT |
| `vite` | 6.4.6 | MIT |
| `vitest` | 4.1.12 | MIT |

The locally bundled Inter and Noto Kufi Arabic fonts carry the SIL Open Font License. Their license texts are included in `licenses/Inter-OFL.txt` and `licenses/Noto-Kufi-Arabic-OFL.txt`. The application bundles the font files and does not request fonts from a remote server.
