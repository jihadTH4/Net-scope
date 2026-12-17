# NetScope

NetScope is a Windows desktop starting point for local network visibility. Its React and TypeScript interface is wrapped by Tauri 2, while the Rust backend reads Windows network configuration and neighbor-cache information. Device records, preferences, activity, and speed-test results are stored in a local SQLite database.

The current implementation reports information available from Windows and marks missing details as unavailable. Network-map edges are inferred from neighbor entries. A cached neighbor entry can be stale, and it does not prove that a device is currently online.

## Implemented

- Windows desktop shell with collapsible navigation, light/dark/system themes, responsive layouts, and an original NetScope mark and ICO.
- English and Arabic interface resources with LTR and RTL direction, bundled Inter and Noto Kufi Arabic font files.
- Windows network adapter and gateway summary, plus IPv4 neighbor entries from PowerShell NetTCPIP when available and `arp -a` as a fallback. An explicit scan sends one bounded ICMP echo request per host on private IPv4 subnets from /23 through /30, then rereads the Windows neighbor cache. The sweep excludes the current PC and gateway, uses at most 24 workers, and does not scan ports.
- Reachable, stale, unreachable, and cached status reporting, plus a topology view that labels inferred connections.
- Device inventory, local name and notes, a user-selected category, trusted status, and a native ping action.
- Internet download and upload measurements against Cloudflare's published [`speed.cloudflare.com` measurement endpoints](https://developers.cloudflare.com/network-quality/reference/measurement-endpoints/). Tests send 10 MB of download traffic and 5 MB of upload traffic. The latency chart uses five HTTP timing samples. Jitter is the mean change between successful samples. HTTP request failures are shown as probe failures, not as IP packet loss.
- Local SQLite migrations and persistence for devices, activity, preferences, speed-test history, router-action records, and notification records.
- Router-control actions remain disabled until a genuine authorized router adapter exists.
- A system-tray menu to reopen or quit NetScope.

## Not implemented yet

Automatic launch reads Windows' local neighbor cache without sending probes. An explicit scan uses ICMP against the detected private IPv4 subnet, limited to /23 through /30. It does not offer custom ranges, scan cancellation, automatic polling, IPv6 Neighbor Discovery, mDNS, SSDP, NetBIOS, reverse DNS, vendor lookups, port scanning, traceroute, DNS tools, or Wake-on-LAN. ICMP-filtering devices may not appear. Device operating-system and model identification are unavailable. Access-control integrations, Windows notifications, scheduled speed tests, CSV/JSON exports, startup options, and full device connection history are also pending. The application does not simulate these capabilities.

The current environment restricts Windows networking calls through CIM and the ARP query, so live discovery could not be validated here. No actual device inventory is bundled.

## Development

Requirements on Windows 10 or 11 x64 include Node.js 20.19 or newer, npm, stable Rust with the `x86_64-pc-windows-msvc` target, Visual Studio 2022 C++ Build Tools, and a Windows 10/11 SDK. Tauri uses the installed Microsoft Edge WebView2 Runtime. The NSIS target is built by Tauri's bundle tooling.

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run tauri build -- --bundles nsis
```

The Rust checks are `cargo fmt --check`, `cargo check`, `cargo clippy --all-targets --all-features -- -D warnings`, and `cargo test`. The Windows release script in `tools/build-windows.ps1` copies the NSIS installer and Tauri application executable into `outputs/` using the requested release names.

## Privacy and security

Network discovery stays on the current PC. NetScope makes no account or telemetry requests. Starting a speed test contacts Cloudflare and exposes the public IP address used for that connection to Cloudflare. Explicit subnet scans send one ICMP echo request to addresses within the detected supported private subnet. Device pings invoke the platform `ping` executable with one validated target argument and no shell.

Router changes are not issued by this release. It never uses ARP spoofing, deauthentication, or credential bypass. No administrator rights are requested by the application.

## Releases

The application is unsigned. A signing certificate is not configured. GitHub Actions builds the Windows NSIS artifact for tagged releases. Users may see a Windows SmartScreen warning for an unsigned installer.
