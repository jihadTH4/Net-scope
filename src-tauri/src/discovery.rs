use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr},
    process::{Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
};

fn hidden_command(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Device {
    pub ip: String,
    pub mac: String,
    pub interface_name: String,
    pub state: String,
    pub hostname: Option<String>,
    pub custom_name: Option<String>,
    pub trusted: bool,
    pub notes: Option<String>,
    pub category: Option<String>,
    pub first_seen: Option<String>,
    pub last_seen: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NetworkSnapshot {
    pub interface_name: Option<String>,
    pub interface_kind: Option<String>,
    pub ipv4: Option<String>,
    pub gateway: Option<String>,
    pub prefix_length: Option<u8>,
    pub devices: Vec<Device>,
    pub scanned_at: DateTime<Utc>,
    pub note: Option<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct IpConfiguration {
    interface_alias: Option<String>,
    #[serde(rename = "IPv4")]
    ipv4: Option<String>,
    prefix_length: Option<u8>,
    gateway: Option<String>,
    interface_description: Option<String>,
}

#[derive(Deserialize)]
struct NeighborEntry {
    #[serde(rename = "IPAddress")]
    ip_address: String,
    #[serde(rename = "LinkLayerAddress")]
    link_layer_address: String,
    #[serde(rename = "InterfaceAlias")]
    interface_alias: Option<String>,
    #[serde(rename = "State")]
    state: Option<String>,
    #[serde(rename = "Hostname")]
    hostname: Option<String>,
}

pub fn read_local_snapshot() -> Result<NetworkSnapshot, String> {
    #[cfg(not(target_os = "windows"))]
    {
        return Err("Local neighbor discovery is currently implemented for Windows only".into());
    }
    #[cfg(target_os = "windows")]
    {
        let config = read_ip_configuration()?;
        let mut devices = read_arp_cache()?;
        let gateway = config.as_ref().and_then(|c| c.gateway.as_deref());
        for device in &mut devices {
            device.category = infer_category(gateway == Some(device.ip.as_str()), device.hostname.as_deref());
        }
        let interface_name = config.as_ref().and_then(|c| c.interface_alias.clone());
        let kind = config
            .as_ref()
            .and_then(|c| c.interface_description.as_deref())
            .map(|desc| {
                let lower = desc.to_ascii_lowercase();
                if lower.contains("wi-fi") || lower.contains("wireless") || lower.contains("802.11")
                {
                    "Wi-Fi".to_string()
                } else if lower.contains("ethernet") {
                    "Ethernet".to_string()
                } else {
                    "Network adapter".to_string()
                }
            });
        Ok(NetworkSnapshot {
            interface_name,
            interface_kind: kind,
            ipv4: config.as_ref().and_then(|c| c.ipv4.clone()),
            gateway: config.as_ref().and_then(|c| c.gateway.clone()),
            prefix_length: config.as_ref().and_then(|c| c.prefix_length),
            devices,
            scanned_at: Utc::now(),
            note: Some("Windows neighbor entries are read from the local cache. Cached state can be stale and is not proof of current device activity.".into()),
        })
    }
}

pub fn scan_local_network() -> Result<NetworkSnapshot, String> {
    #[cfg(not(target_os = "windows"))]
    {
        return Err(
            "Active local network scanning is currently implemented for Windows only".into(),
        );
    }
    #[cfg(target_os = "windows")]
    {
        let initial = read_local_snapshot()?;
        let address = initial
            .ipv4
            .as_deref()
            .ok_or_else(|| "Windows did not report an active IPv4 address".to_string())?
            .parse::<Ipv4Addr>()
            .map_err(|_| "Windows returned an invalid local IPv4 address".to_string())?;
        let prefix = initial.prefix_length.ok_or_else(|| {
            "Windows did not report a subnet prefix. The active subnet was not scanned.".to_string()
        })?;
        let gateway = initial
            .gateway
            .as_deref()
            .and_then(|value| value.parse::<Ipv4Addr>().ok());
        let targets = private_subnet_targets(address, prefix, gateway)?;
        let next_target = AtomicUsize::new(0);
        let workers = targets.len().min(24);
        std::thread::scope(|scope| {
            for _ in 0..workers {
                let targets = &targets;
                let next_target = &next_target;
                scope.spawn(move || loop {
                    let index = next_target.fetch_add(1, Ordering::Relaxed);
                    let Some(target) = targets.get(index) else {
                        break;
                    };
                    let target = target.to_string();
                    let _ = hidden_command("ping.exe")
                        .args(["-n", "1", "-w", "350", target.as_str()])
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status();
                });
            }
        });

        let mut snapshot = read_local_snapshot()?;
        snapshot.note = Some(format!(
            "A bounded ICMP sweep attempted the private local /{prefix} subnet. Windows neighbor-cache entries can still be stale, and devices that do not answer ICMP may be absent."
        ));
        Ok(snapshot)
    }
}

#[cfg(target_os = "windows")]
fn read_ip_configuration() -> Result<Option<IpConfiguration>, String> {
    let script = "$ErrorActionPreference='Stop'; Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -or $_.IPv4Address } | ForEach-Object { $address=$_.IPv4Address | Where-Object { $_.IPAddress -notlike '169.254*' } | Select-Object -First 1; [PSCustomObject]@{ InterfaceAlias=$_.InterfaceAlias; InterfaceDescription=$_.NetAdapter.InterfaceDescription; IPv4=$address.IPAddress; PrefixLength=$address.PrefixLength; Gateway=($_.IPv4DefaultGateway | Select-Object -First 1 -ExpandProperty NextHop) } } | ConvertTo-Json -Compress";
    if let Ok(output) = hidden_command("powershell.exe")
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            script,
        ])
        .output()
    {
        if output.status.success() {
            let text = String::from_utf8_lossy(&output.stdout);
            let text = text.trim();
            if !text.is_empty() {
                let parsed = if text.starts_with('[') {
                    serde_json::from_str::<Vec<IpConfiguration>>(text)
                        .ok()
                        .and_then(|rows| {
                            rows.iter()
                                .find(|row| row.gateway.is_some())
                                .cloned()
                                .or_else(|| rows.into_iter().next())
                        })
                } else {
                    serde_json::from_str::<IpConfiguration>(text).ok()
                };
                if parsed.is_some() {
                    return Ok(parsed);
                }
            }
        }
    }
    parse_ipconfig()
}

fn parse_ipconfig() -> Result<Option<IpConfiguration>, String> {
    let output = hidden_command("ipconfig.exe")
        .output()
        .map_err(|e| format!("Could not inspect Windows network interfaces: {e}"))?;
    if !output.status.success() {
        return Err("Windows did not return network interface information".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut sections: Vec<(String, Vec<&str>)> = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.ends_with(':') && trimmed.to_ascii_lowercase().contains("adapter") {
            sections.push((trimmed.trim_end_matches(':').to_string(), Vec::new()));
        } else if let Some((_, lines)) = sections.last_mut() {
            lines.push(line);
        }
    }
    for (header, lines) in &sections {
        let ipv4 = lines
            .iter()
            .find(|line| line.to_ascii_lowercase().contains("ipv4 address"))
            .and_then(|line| line.rsplit(':').next())
            .map(|value| {
                value
                    .split('(')
                    .next()
                    .unwrap_or(value)
                    .trim()
                    .trim_matches('.')
                    .to_string()
            })
            .filter(|value| value.parse::<std::net::Ipv4Addr>().is_ok());
        let gateway = lines
            .iter()
            .find(|line| line.to_ascii_lowercase().contains("default gateway"))
            .and_then(|line| line.rsplit(':').next())
            .map(str::trim)
            .filter(|value| value.parse::<std::net::Ipv4Addr>().is_ok())
            .map(str::to_string);
        let prefix_length = lines
            .iter()
            .find(|line| line.to_ascii_lowercase().contains("subnet mask"))
            .and_then(|line| line.rsplit(':').next())
            .and_then(|value| value.trim().parse::<Ipv4Addr>().ok())
            .and_then(prefix_from_mask);
        if ipv4.is_some() {
            let interface_alias = header
                .split_once("adapter ")
                .map(|(_, name)| name.to_string());
            let interface_description = Some(header.clone());
            return Ok(Some(IpConfiguration {
                interface_alias,
                ipv4,
                prefix_length,
                gateway,
                interface_description,
            }));
        }
    }
    Ok(None)
}

fn prefix_from_mask(mask: Ipv4Addr) -> Option<u8> {
    let bits = u32::from(mask);
    let prefix = bits.leading_ones();
    let expected = if prefix == 0 {
        0
    } else {
        u32::MAX << (32 - prefix)
    };
    (bits == expected).then_some(prefix as u8)
}

fn private_subnet_targets(
    address: Ipv4Addr,
    prefix: u8,
    gateway: Option<Ipv4Addr>,
) -> Result<Vec<Ipv4Addr>, String> {
    if !address.is_private() {
        return Err("Active scanning is limited to private IPv4 subnets".into());
    }
    if !(23..=30).contains(&prefix) {
        return Err("Automatic scans support private subnets from /23 through /30".into());
    }
    let host_bits = 32 - u32::from(prefix);
    let mask = u32::MAX << host_bits;
    let local = u32::from(address);
    let network = local & mask;
    let broadcast = network | !mask;
    Ok(((network + 1)..broadcast)
        .map(Ipv4Addr::from)
        .filter(|candidate| *candidate != address && Some(*candidate) != gateway)
        .collect())
}

#[cfg(target_os = "windows")]
fn read_arp_cache() -> Result<Vec<Device>, String> {
    let script = r#"$ErrorActionPreference='Stop'
$rows=@(Get-NetNeighbor -ErrorAction Stop | Where-Object { $_.LinkLayerAddress -match '^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$' -and $_.IPAddress -notlike '*:*' })
$pending=@{}
foreach($r in $rows) { try { $pending[$r.IPAddress]=[System.Net.Dns]::GetHostEntryAsync([string]$r.IPAddress) } catch {} }
Start-Sleep -Milliseconds 700
$result=@(foreach($r in $rows) {
  $name=$null
  $task=$pending[$r.IPAddress]
  if($task -and $task.Status -eq 'RanToCompletion') { try { $name=$task.Result.HostName } catch {} }
  [PSCustomObject]@{IPAddress=[string]$r.IPAddress;LinkLayerAddress=[string]$r.LinkLayerAddress;InterfaceAlias=[string]$r.InterfaceAlias;State=[string]$r.State;Hostname=$name}
})
ConvertTo-Json -InputObject $result -Compress"#;
    if let Ok(output) = hidden_command("powershell.exe")
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            script,
        ])
        .output()
    {
        if output.status.success() {
            let text = String::from_utf8_lossy(&output.stdout);
            if let Ok(rows) = serde_json::from_str::<Vec<NeighborEntry>>(text.trim()) {
                let devices = rows
                    .into_iter()
                    .filter_map(|row| {
                        let mut device = make_device(
                            &row.ip_address,
                            &row.link_layer_address,
                            row.interface_alias
                                .as_deref()
                                .unwrap_or("Windows neighbor table"),
                            row.state.as_deref().unwrap_or("Unknown"),
                        )?;
                        device.hostname = row.hostname.filter(|name| name != &row.ip_address && !name.is_empty());
                        Some(device)
                    })
                    .collect();
                return Ok(devices);
            }
        }
    }
    let output = hidden_command("arp.exe")
        .arg("-a")
        .output()
        .map_err(|e| format!("Could not read Windows neighbor cache: {e}"))?;
    if !output.status.success() {
        return Err("Windows neighbor cache APIs are not available in this environment".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut rows = HashMap::<(String, String), Device>::new();
    for line in text.lines() {
        let fields: Vec<&str> = line.split_whitespace().collect();
        if fields.len() < 3 {
            continue;
        }
        let Some(row) = make_device(fields[0], fields[1], "Windows ARP cache", "Cached") else {
            continue;
        };
        rows.insert((row.ip.clone(), row.mac.clone()), row);
    }
    Ok(rows.into_values().collect())
}

fn infer_category(gateway: bool, hostname: Option<&str>) -> Option<String> {
    if gateway { return Some("router".into()); }
    let name = hostname.unwrap_or_default().to_ascii_lowercase();
    let rules: &[(&str, &[&str])] = &[
        ("printer", &["printer", "hp-", "epson", "brother", "canon"]),
        ("phone", &["iphone", "android", "pixel", "galaxy"]),
        ("television", &["smart-tv", "smarttv", "roku", "apple-tv"]),
        ("camera", &["camera", "ipcam"]),
        ("computer", &["desktop", "laptop", "windows", "macbook", "imac"]),
        ("server", &["server", "nas", "synology"]),
    ];
    rules.iter().find(|(_, patterns)| patterns.iter().any(|p| name.contains(p))).map(|(kind, _)| (*kind).to_string())
}

fn make_device(
    ip_value: &str,
    mac_value: &str,
    interface_name: &str,
    state: &str,
) -> Option<Device> {
    let ip = ip_value.parse::<IpAddr>().ok()?;
    let mac = mac_value.replace('-', ":").to_ascii_lowercase();
    if !mac
        .split(':')
        .all(|part| part.len() == 2 && part.chars().all(|c| c.is_ascii_hexdigit()))
        || mac.len() != 17
    {
        return None;
    }
    if ip.is_multicast()
        || ip.is_unspecified()
        || matches!(ip, IpAddr::V4(value) if value.is_broadcast())
    {
        return None;
    }
    Some(Device {
        ip: ip.to_string(),
        mac,
        interface_name: interface_name.to_string(),
        state: state.trim().to_string(),
        hostname: None,
        custom_name: None,
        trusted: false,
        notes: None,
        category: None,
        first_seen: None,
        last_seen: None,
    })
}

pub fn ping_host(target: &str) -> Result<String, String> {
    if !valid_ping_target(target) {
        return Err("Enter a valid DNS host name or IP address".into());
    }
    #[cfg(target_os = "windows")]
    let output = hidden_command("ping.exe")
        .args(["-n", "4", "-w", "1200", target])
        .output();
    #[cfg(not(target_os = "windows"))]
    let output = hidden_command("ping")
        .args(["-c", "4", "-W", "2", target])
        .output();
    let output = output.map_err(|e| format!("Could not start ping: {e}"))?;
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(text)
}

fn valid_ping_target(target: &str) -> bool {
    !target.is_empty()
        && target.len() <= 253
        && !target.starts_with('-')
        && target
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ping_rejects_command_arguments() {
        assert!(!valid_ping_target("-n 10 example.com"));
        assert!(!valid_ping_target("192.168.1.2;whoami"));
        assert!(valid_ping_target("192.168.1.2"));
    }

    #[test]
    fn ip_address_parser_accepts_ipv4_and_ipv6() {
        assert!("192.168.0.1".parse::<IpAddr>().is_ok());
        assert!("fe80::1".parse::<IpAddr>().is_ok());
    }

    #[test]
    fn subnet_mask_parser_accepts_contiguous_masks_only() {
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 255, 255, 0)), Some(24));
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 255, 254, 0)), Some(23));
        assert_eq!(prefix_from_mask(Ipv4Addr::new(255, 0, 255, 0)), None);
        assert_eq!(prefix_from_mask(Ipv4Addr::UNSPECIFIED), Some(0));
    }

    #[test]
    fn subnet_scan_targets_stay_within_private_supported_ranges() {
        let targets = private_subnet_targets(
            Ipv4Addr::new(192, 168, 5, 20),
            24,
            Some(Ipv4Addr::new(192, 168, 5, 1)),
        )
        .unwrap();
        assert_eq!(targets.len(), 252);
        assert!(!targets.contains(&Ipv4Addr::new(192, 168, 5, 20)));
        assert!(!targets.contains(&Ipv4Addr::new(192, 168, 5, 1)));
        assert!(targets.iter().all(|ip| ip.octets()[2] == 5));
        assert!(private_subnet_targets(Ipv4Addr::new(8, 8, 8, 8), 24, None).is_err());
        assert!(private_subnet_targets(Ipv4Addr::new(192, 168, 5, 20), 22, None).is_err());
    }
}
