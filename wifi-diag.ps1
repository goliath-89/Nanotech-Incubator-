<#
  wifi-diag.ps1  -  Read-only Wi-Fi diagnostic for Windows 10/11
  -----------------------------------------------------------------
  What it does (changes NOTHING on your PC or router):
    1. Wi-Fi link     : signal, band, channel, link rate, driver, nearby-network congestion
    2. Speed          : download / upload (Cloudflare speed test), ping, jitter,
                        packet loss, latency under load (bufferbloat)
    3. Security       : Wi-Fi encryption, saved open networks, firewall, SMBv1,
                        router open ports, UPnP, DNS servers, devices on your network
    4. Bloat          : apps holding network connections, known bandwidth-heavy
                        apps/services, startup items, adapter power saving, VPNs
  Does NOT read or print any Wi-Fi passwords.

  HOW TO RUN
    1. Right-click Start > "Terminal (Admin)" or "Windows PowerShell (Admin)"
    2. cd to the folder holding this file, e.g.   cd $HOME\Downloads
    3. powershell -ExecutionPolicy Bypass -File .\wifi-diag.ps1
    4. A report is saved to your Desktop as wifi-diag-<date>.txt
    Tip: stop large downloads/streams first so the speed test is accurate.
#>

$ErrorActionPreference = 'Continue'
$ProgressPreference    = 'SilentlyContinue'

$Desktop = [Environment]::GetFolderPath('Desktop')
$Report  = Join-Path $Desktop ("wifi-diag-{0}.txt" -f (Get-Date -Format 'yyyyMMdd-HHmm'))
$Findings = New-Object System.Collections.ArrayList

function Out-Report {
    param([Parameter(ValueFromPipeline = $true)] $InputObject)
    begin   { $items = @() }
    process { $items += $InputObject }
    end {
        $text = ($items | Out-String -Width 220).TrimEnd()
        if ($text) { Write-Host $text; Add-Content -Path $Report -Value $text -Encoding UTF8 }
    }
}
function Section($title) {
    $line = '=' * 70
    "`n$line`n  $title`n$line" | Out-Report
}
function Add-Finding($severity, $area, $text) {
    [void]$Findings.Add([pscustomobject]@{ Severity = $severity; Area = $area; Finding = $text })
}

Set-Content -Path $Report -Value "Wi-Fi diagnostic report - $(Get-Date)" -Encoding UTF8

$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $IsAdmin) { "NOTE: Not running as Administrator - a few checks (SMBv1, some services) may be skipped." | Out-Report }

# ---------------------------------------------------------------- 1. LINK
Section '1. WI-FI LINK'

$wifi = Get-NetAdapter -ErrorAction SilentlyContinue |
        Where-Object { $_.Status -eq 'Up' -and ($_.PhysicalMediaType -match '802\.11' -or $_.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|802\.11') } |
        Select-Object -First 1
if (-not $wifi) {
    "No connected Wi-Fi adapter found. Connect to your home Wi-Fi and run again." | Out-Report
    Add-Finding 'HIGH' 'Link' 'No connected Wi-Fi adapter was found.'
}

$wl = @(netsh wlan show interfaces)
function Get-WlanField($name) {
    $pattern = '^\s*' + [regex]::Escape($name) + '\s*:\s*(.*)$'
    foreach ($l in $wl) { if ($l -match $pattern) { return $Matches[1].Trim() } }
    return $null
}
$ssid    = Get-WlanField 'SSID'
$auth    = Get-WlanField 'Authentication'
$cipher  = Get-WlanField 'Cipher'
$radio   = Get-WlanField 'Radio type'
$band    = Get-WlanField 'Band'
$channel = Get-WlanField 'Channel'
$signal  = Get-WlanField 'Signal'
$rssi    = Get-WlanField 'Rssi'
$rxRate  = Get-WlanField 'Receive rate (Mbps)'
$txRate  = Get-WlanField 'Transmit rate (Mbps)'

$wl | Out-Report

if ($wifi) {
    "`nAdapter / driver:" | Out-Report
    $wifi | Select-Object Name, InterfaceDescription, DriverProvider, DriverVersionString, DriverDate, LinkSpeed, MacAddress | Format-List | Out-Report
    try {
        $dd = [datetime]$wifi.DriverDate
        if ($dd -lt (Get-Date).AddYears(-2)) { Add-Finding 'MEDIUM' 'Link' "Wi-Fi driver is dated $($dd.ToString('yyyy-MM-dd')) (2+ years old). Get the latest from the laptop or chip maker (Intel/Realtek/MediaTek/Qualcomm)." }
    } catch {}
}

# Signal assessment
$sigPct = 0
if ($signal -match '(\d+)') { $sigPct = [int]$Matches[1] }
if ($sigPct -gt 0) {
    if     ($sigPct -lt 50) { Add-Finding 'HIGH'   'Link' "Weak signal ($signal). Move closer to the router, raise/centre the router, or add a mesh node." }
    elseif ($sigPct -lt 70) { Add-Finding 'MEDIUM' 'Link' "Moderate signal ($signal). Speed will drop with distance/walls." }
}
$chNum = 0
if ($channel -match '(\d+)') { $chNum = [int]$Matches[1] }
if (($band -match '2\.4') -or ($chNum -ge 1 -and $chNum -le 14 -and -not $band)) {
    Add-Finding 'MEDIUM' 'Link' "Connected on 2.4 GHz (channel $channel). 5 GHz / 6 GHz is usually much faster at short range - check if your router offers it."
}
if ($radio -match '802\.11[bg]$') { Add-Finding 'MEDIUM' 'Link' "Very old Wi-Fi standard in use ($radio). Check router/adapter settings." }

# Nearby networks (needs Location services ON in Windows 11 24H2+)
"`nNearby networks (channel congestion):" | Out-Report
$nets = @(netsh wlan show networks mode=bssid)
if (($nets -join ' ') -match 'location') {
    "Windows blocked the scan - turn on Settings > Privacy & security > Location to include this section." | Out-Report
} else {
    $rows = @(); $curSsid = ''
    foreach ($l in $nets) {
        if ($l -match '^SSID \d+\s*:\s*(.*)$')        { $curSsid = $Matches[1].Trim(); if (-not $curSsid) { $curSsid = '<hidden>' } }
        elseif ($l -match '^\s*Signal\s*:\s*(\d+)%')  { $sig = [int]$Matches[1] }
        elseif ($l -match '^\s*Channel\s*:\s*(\d+)')  { $rows += [pscustomobject]@{ SSID = $curSsid; Channel = [int]$Matches[1]; Signal = $sig } }
    }
    if ($rows.Count) {
        $rows | Group-Object Channel | Sort-Object { [int]$_.Name } |
            Select-Object @{n='Channel';e={$_.Name}}, @{n='APs';e={$_.Count}}, @{n='Strongest %';e={($_.Group | Measure-Object Signal -Maximum).Maximum}}, @{n='Networks';e={(($_.Group.SSID | Select-Object -Unique) -join ', ')}} |
            Format-Table -AutoSize | Out-Report
        if ($chNum) {
            $same = @($rows | Where-Object { $_.Channel -eq $chNum -and $_.SSID -ne $ssid -and $_.Signal -ge 40 })
            if ($same.Count -ge 3) { Add-Finding 'MEDIUM' 'Link' "$($same.Count) other strong networks share your channel ($chNum). Set a less crowded channel in the router (2.4 GHz: use 1, 6 or 11)." }
        }
    } else { $nets | Out-Report }
}

# ---------------------------------------------------------------- 2. SPEED
Section '2. SPEED & LATENCY'

$gateway = $null
try {
    $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction Stop | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    if ($wifi) {
        $r2 = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -InterfaceIndex $wifi.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($r2) { $route = $r2 }
    }
    $gateway = $route.NextHop
} catch {}
"Router (gateway): $gateway" | Out-Report

function Measure-Ping($target, $count = 20) {
    $p = New-Object System.Net.NetworkInformation.Ping
    $times = New-Object System.Collections.ArrayList; $lost = 0
    for ($i = 0; $i -lt $count; $i++) {
        try { $r = $p.Send($target, 1000); if ($r.Status -eq 'Success') { [void]$times.Add([double]$r.RoundtripTime) } else { $lost++ } } catch { $lost++ }
        Start-Sleep -Milliseconds 150
    }
    $avg = $null; $jit = $null
    if ($times.Count) { $avg = [math]::Round(($times | Measure-Object -Average).Average, 1) }
    if ($times.Count -gt 1) {
        $d = for ($j = 1; $j -lt $times.Count; $j++) { [math]::Abs($times[$j] - $times[$j - 1]) }
        $jit = [math]::Round(($d | Measure-Object -Average).Average, 1)
    }
    [pscustomobject]@{ Target = $target; 'Avg ms' = $avg; 'Jitter ms' = $jit; 'Loss %' = [math]::Round(100 * $lost / $count, 0) }
}

$pings = @()
if ($gateway) { $pings += Measure-Ping $gateway }
$pings += Measure-Ping '1.1.1.1'
$pings += Measure-Ping '8.8.8.8'
$pings | Format-Table -AutoSize | Out-Report

$gw = $pings | Where-Object { $_.Target -eq $gateway }
if ($gw) {
    if ($gw.'Loss %' -gt 0)     { Add-Finding 'HIGH'   'Speed' "Packet loss to your own router ($($gw.'Loss %')%). This is a Wi-Fi signal/interference problem, not your ISP." }
    if ($gw.'Avg ms' -gt 10)    { Add-Finding 'MEDIUM' 'Speed' "Slow ping to router ($($gw.'Avg ms') ms; good is under 5 ms). Points to weak signal or congestion." }
    if ($gw.'Jitter ms' -gt 10) { Add-Finding 'MEDIUM' 'Speed' "High jitter to router ($($gw.'Jitter ms') ms). Bad for calls and gaming." }
}
$net = $pings | Where-Object { $_.Target -eq '1.1.1.1' }
if ($net -and $net.'Loss %' -gt 2 -and (-not $gw -or $gw.'Loss %' -eq 0)) { Add-Finding 'MEDIUM' 'Speed' "Packet loss to the internet ($($net.'Loss %')%) but not to your router - likely an ISP/modem issue." }

# DNS lookup speed
$dnsPrimary = $null
try { $dnsPrimary = @((Get-DnsClientServerAddress -AddressFamily IPv4 -InterfaceIndex $wifi.ifIndex -ErrorAction Stop).ServerAddresses)[0] } catch {}
"`nDNS lookup time (server $dnsPrimary, bypassing Windows cache):" | Out-Report
$dnsTimes = foreach ($h in 'www.microsoft.com', 'www.wikipedia.org', 'www.amazon.com') {
    $ms = (Measure-Command { try {
        if ($dnsPrimary) { Resolve-DnsName $h -Server $dnsPrimary -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction Stop | Out-Null }
        else             { Resolve-DnsName $h -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction Stop | Out-Null }
    } catch {} }).TotalMilliseconds
    [pscustomobject]@{ Host = $h; 'ms' = [math]::Round($ms, 0) }
}
$dnsTimes | Format-Table -AutoSize | Out-Report
$dnsAvg = ($dnsTimes | Measure-Object ms -Average).Average
if ($dnsAvg -gt 150) { Add-Finding 'LOW' 'Speed' ("Slow DNS lookups (avg {0:N0} ms). Try DNS 1.1.1.1 or 8.8.8.8." -f $dnsAvg) }

# Throughput test (Cloudflare)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(90)

function Test-Download([int]$streams, [int]$bytesEach, [switch]$PingDuring) {
    $tasks = @()
    $sw = [Diagnostics.Stopwatch]::StartNew()
    for ($i = 0; $i -lt $streams; $i++) { $tasks += $client.GetByteArrayAsync("https://speed.cloudflare.com/__down?bytes=$bytesEach&r=$i$(Get-Random)") }
    $loaded = New-Object System.Collections.ArrayList
    if ($PingDuring) {
        $p = New-Object System.Net.NetworkInformation.Ping
        while (@($tasks | Where-Object { -not $_.IsCompleted }).Count -gt 0) {
            try { $r = $p.Send('1.1.1.1', 1000); if ($r.Status -eq 'Success') { [void]$loaded.Add([double]$r.RoundtripTime) } } catch {}
            Start-Sleep -Milliseconds 200
        }
    }
    try { [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]$tasks) } catch {}
    $sw.Stop()
    $total = 0; foreach ($t in $tasks) { if ($t.Status -eq 'RanToCompletion') { $total += $t.Result.Length } }
    $mbps = 0; if ($sw.Elapsed.TotalSeconds -gt 0) { $mbps = [math]::Round(($total * 8) / $sw.Elapsed.TotalSeconds / 1e6, 1) }
    $lat = $null; if ($loaded.Count) { $lat = [math]::Round(($loaded | Measure-Object -Average).Average, 0) }
    [pscustomobject]@{ Mbps = $mbps; LoadedPing = $lat }
}
function Test-Upload([int]$streams, [int]$bytesEach) {
    $payload = New-Object byte[] $bytesEach
    (New-Object Random).NextBytes($payload)
    $tasks = @()
    $sw = [Diagnostics.Stopwatch]::StartNew()
    for ($i = 0; $i -lt $streams; $i++) {
        $content = New-Object System.Net.Http.ByteArrayContent(, $payload)
        $tasks += $client.PostAsync('https://speed.cloudflare.com/__up', $content)
    }
    try { [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]$tasks) } catch {}
    $sw.Stop()
    $ok = @($tasks | Where-Object { $_.Status -eq 'RanToCompletion' -and $_.Result.IsSuccessStatusCode }).Count
    if ($sw.Elapsed.TotalSeconds -le 0) { return 0 }
    [math]::Round(($ok * $bytesEach * 8) / $sw.Elapsed.TotalSeconds / 1e6, 1)
}

"`nRunning speed test (about 1 minute)..." | Out-Report
$down = @(); $up = @(); $loadedPing = $null
try {
    # Probe first, then size each round to take ~8 seconds (keeps slow links from timing out)
    $probe  = [math]::Max((Test-Download 1 5000000).Mbps, 1)
    $dlEach = [int][math]::Min(50000000, [math]::Max(2000000, $probe * 1e6 / 8 * 8 / 4))
    for ($k = 1; $k -le 3; $k++) {
        $res = Test-Download 4 $dlEach -PingDuring:($k -eq 1)
        if ($k -eq 1) { $loadedPing = $res.LoadedPing }
        $down += $res.Mbps
    }
    $upProbe = [math]::Max((Test-Upload 1 2000000), 0.5)
    $ulEach  = [int][math]::Min(25000000, [math]::Max(1000000, $upProbe * 1e6 / 8 * 8 / 4))
    for ($k = 1; $k -le 3; $k++) { $up += Test-Upload 4 $ulEach }
} catch { "Speed test error: $($_.Exception.Message)" | Out-Report }

$downBest = ($down | Measure-Object -Maximum).Maximum
$upBest   = ($up   | Measure-Object -Maximum).Maximum
$idle     = $net.'Avg ms'
[pscustomobject]@{
    'Download Mbps (best of 3)' = $downBest
    'Download runs'             = ($down -join ' / ')
    'Upload Mbps (best of 3)'   = $upBest
    'Upload runs'               = ($up -join ' / ')
    'Idle ping ms (1.1.1.1)'    = $idle
    'Ping under load ms'        = $loadedPing
    'Wi-Fi link rate Rx/Tx'     = "$rxRate / $txRate Mbps"
} | Format-List | Out-Report

if ($idle -and $loadedPing -and ($loadedPing - $idle) -gt 100) {
    Add-Finding 'MEDIUM' 'Speed' "Bufferbloat: ping rises from $idle ms to $loadedPing ms during downloads. Enable SQM / Smart Queue / QoS on the router if available."
}
if ($rxRate -match '(\d+)' -and $downBest) {
    $link = [double]$Matches[1]
    if ($link -gt 0 -and $downBest -lt 0.25 * $link -and $downBest -lt 100) {
        Add-Finding 'INFO' 'Speed' "Download ($downBest Mbps) is far below the Wi-Fi link rate ($link Mbps): the limit is likely your internet plan/ISP or the router, not the Wi-Fi signal. Compare with a wired test."
    }
}

# ---------------------------------------------------------------- 3. SECURITY
Section '3. SECURITY'

"Wi-Fi security on '$ssid': $auth / $cipher" | Out-Report
switch -Regex ($auth) {
    '^Open'               { Add-Finding 'HIGH'   'Security' 'Your Wi-Fi is OPEN (no password). Set WPA2-Personal (AES) or WPA3 on the router now.'; break }
    'WEP'                 { Add-Finding 'HIGH'   'Security' 'Your Wi-Fi uses WEP, which can be cracked in minutes. Switch to WPA2 (AES) or WPA3.'; break }
    'WPA3'                { Add-Finding 'OK'     'Security' 'Wi-Fi uses WPA3 - good.'; break }
    'WPA2'                { Add-Finding 'LOW'    'Security' 'Wi-Fi uses WPA2. Fine with a strong password (12+ chars); use WPA3 or WPA2/WPA3 mixed if the router supports it.'; break }
    '^WPA-'               { Add-Finding 'HIGH'   'Security' 'Wi-Fi uses original WPA (TKIP), which is obsolete. Switch to WPA2 (AES) or WPA3.'; break }
}
if ($cipher -match 'TKIP') { Add-Finding 'MEDIUM' 'Security' 'Cipher TKIP in use - set the router to AES/CCMP only (TKIP also caps speed at 54 Mbps).' }

# Network profile type
try {
    $prof = Get-NetConnectionProfile -ErrorAction Stop | Where-Object { -not $wifi -or $_.InterfaceIndex -eq $wifi.ifIndex }
    "Network category: $($prof.NetworkCategory -join ', ')" | Out-Report
} catch {}

# Firewall
try {
    "`nWindows Firewall:" | Out-Report
    $fw = Get-NetFirewallProfile -ErrorAction Stop
    $fw | Select-Object Name, Enabled, DefaultInboundAction | Format-Table -AutoSize | Out-Report
    foreach ($f in $fw) { if (-not $f.Enabled) { Add-Finding 'HIGH' 'Security' "Windows Firewall is OFF for the $($f.Name) profile. Turn it on." } }
} catch {}

# Defender
try {
    $mp = Get-MpComputerStatus -ErrorAction Stop
    "Defender real-time protection: $($mp.RealTimeProtectionEnabled); signatures $($mp.AntivirusSignatureAge) day(s) old" | Out-Report
    if (-not $mp.RealTimeProtectionEnabled) { Add-Finding 'MEDIUM' 'Security' 'Defender real-time protection is off (fine only if another antivirus is active).' }
} catch { "Defender status unavailable (another antivirus may be installed)." | Out-Report }

# SMBv1
try {
    $smb = Get-SmbServerConfiguration -ErrorAction Stop
    "SMBv1 enabled: $($smb.EnableSMB1Protocol)" | Out-Report
    if ($smb.EnableSMB1Protocol) { Add-Finding 'HIGH' 'Security' 'SMBv1 is enabled (used by WannaCry). Disable it: Windows Features > uncheck "SMB 1.0/CIFS".' }
} catch {}

# Saved Wi-Fi profiles that auto-join open networks
"`nSaved Wi-Fi networks:" | Out-Report
$profNames = @(netsh wlan show profiles | ForEach-Object { if ($_ -match 'Profile\s*:\s*(.+)$') { $Matches[1].Trim() } })
$profRows = foreach ($pn in $profNames) {
    $pd = @(netsh wlan show profile name="$pn")
    $pa = ($pd | Where-Object { $_ -match '^\s*Authentication\s*:' } | Select-Object -First 1) -replace '^\s*Authentication\s*:\s*', ''
    $pm = ($pd | Where-Object { $_ -match '^\s*Connection mode\s*:' } | Select-Object -First 1) -replace '^\s*Connection mode\s*:\s*', ''
    [pscustomobject]@{ Network = $pn; Security = $pa; Mode = $pm }
}
$profRows | Format-Table -AutoSize | Out-Report
$risky = @($profRows | Where-Object { $_.Security -match '^Open' -and $_.Mode -match 'automatic' })
if ($risky.Count) { Add-Finding 'MEDIUM' 'Security' ("Auto-joins open networks: {0}. Fake hotspots can impersonate these - set them to manual or delete them." -f (($risky.Network) -join ', ')) }

# DNS servers
"`nDNS servers:" | Out-Report
$dnsServers = @()
try {
    $idx = if ($wifi) { $wifi.ifIndex } else { $null }
    $dnsServers = @((Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { -not $idx -or $_.InterfaceIndex -eq $idx }).ServerAddresses | Select-Object -Unique)
    ($dnsServers -join ', ') | Out-Report
} catch {}
$knownDns = '1.1.1.1','1.0.0.1','8.8.8.8','8.8.4.4','9.9.9.9','149.112.112.112','208.67.222.222','208.67.220.220','94.140.14.14','94.140.15.15'
foreach ($d in $dnsServers) {
    if ($d -ne $gateway -and $knownDns -notcontains $d -and $d -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)') {
        Add-Finding 'LOW' 'Security' "DNS server $d is not your router or a well-known public DNS. Check it is your ISP's (if unexpected, malware or a router hijack can change DNS)."
    }
}

# Router open ports (LAN side)
if ($gateway) {
    "`nOpen ports on router $gateway (LAN side):" | Out-Report
    $ports = [ordered]@{ 21 = 'FTP'; 22 = 'SSH'; 23 = 'Telnet'; 53 = 'DNS'; 80 = 'HTTP admin'; 443 = 'HTTPS admin'; 445 = 'SMB file share'; 7547 = 'TR-069 (ISP remote mgmt)'; 8080 = 'HTTP alt admin'; 8443 = 'HTTPS alt admin'; 49152 = 'UPnP control' }
    $open = @()
    foreach ($port in $ports.Keys) {
        $tc = New-Object System.Net.Sockets.TcpClient
        try {
            $ar = $tc.BeginConnect($gateway, $port, $null, $null)
            if ($ar.AsyncWaitHandle.WaitOne(700) -and $tc.Connected) { $open += $port }
        } catch {} finally { $tc.Close() }
    }
    if ($open.Count) { ($open | ForEach-Object { "  $_  $($ports[$_])" }) | Out-Report } else { "  none of the common ports responded" | Out-Report }
    if ($open -contains 23) { Add-Finding 'HIGH'   'Security' 'Router has Telnet (port 23) open - unencrypted admin access. Disable it in router settings.' }
    if ($open -contains 21) { Add-Finding 'MEDIUM' 'Security' 'Router has FTP (port 21) open. Disable it unless you use USB file sharing.' }
    if ($open -contains 445){ Add-Finding 'LOW'    'Security' 'Router file sharing (SMB) is on. Disable if unused; make sure it requires a password.' }
    if (($open -contains 80 -or $open -contains 8080) -and -not ($open -contains 443 -or $open -contains 8443)) {
        Add-Finding 'LOW' 'Security' 'Router admin page is HTTP only (password sent unencrypted on your LAN). Make sure the admin password is not the default.'
    }
    Add-Finding 'INFO' 'Security' 'Manual check in router admin page: disable WPS, disable "Remote management / WAN access", change default admin password, and update router firmware.'
}

# UPnP discovery
"`nUPnP devices answering on the network:" | Out-Report
$upnp = @()
try {
    $udp = New-Object System.Net.Sockets.UdpClient
    $udp.Client.ReceiveTimeout = 3000
    $msg = [Text.Encoding]::ASCII.GetBytes("M-SEARCH * HTTP/1.1`r`nHOST: 239.255.255.250:1900`r`nMAN: `"ssdp:discover`"`r`nMX: 2`r`nST: upnp:rootdevice`r`n`r`n")
    [void]$udp.Send($msg, $msg.Length, '239.255.255.250', 1900)
    $ep = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
    $deadline = (Get-Date).AddSeconds(4)
    while ((Get-Date) -lt $deadline) {
        try {
            $data = $udp.Receive([ref]$ep)
            $txt = [Text.Encoding]::ASCII.GetString($data)
            $srv = ([regex]::Match($txt, '(?im)^SERVER:\s*(.+)$')).Groups[1].Value.Trim()
            $upnp += [pscustomobject]@{ IP = $ep.Address.ToString(); Server = $srv }
        } catch { break }
    }
    $udp.Close()
} catch {}
$upnp = @($upnp | Sort-Object IP -Unique)
if ($upnp.Count) { $upnp | Format-Table -AutoSize | Out-Report } else { "  none" | Out-Report }
if ($gateway -and ($upnp.IP -contains $gateway)) {
    Add-Finding 'LOW' 'Security' 'UPnP is ON at the router - apps/malware can open ports to the internet automatically. Turn off unless consoles/games need it.'
}

# Devices on the network
"`nDevices on your network:" | Out-Report
try {
    $ip = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $wifi.ifIndex -ErrorAction Stop | Where-Object { $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1
    if ($ip.PrefixLength -eq 24) {
        $base = ($ip.IPAddress -split '\.')[0..2] -join '.'
        $pingTasks = foreach ($h in 1..254) { (New-Object System.Net.NetworkInformation.Ping).SendPingAsync("$base.$h", 600) }
        try { [System.Threading.Tasks.Task]::WaitAll([System.Threading.Tasks.Task[]]$pingTasks) } catch {}
    }
    $neigh = Get-NetNeighbor -AddressFamily IPv4 -InterfaceIndex $wifi.ifIndex -ErrorAction Stop |
             Where-Object { $_.State -in 'Reachable', 'Stale', 'Delay', 'Probe' -and $_.LinkLayerAddress -notmatch '^(FF-FF|01-00-5E|00-00-00-00-00-00)' }
    $devs = foreach ($n in $neigh) {
        $name = ''
        try { $name = ([System.Net.Dns]::GetHostEntry($n.IPAddress)).HostName } catch {}
        $mac = $n.LinkLayerAddress
        $randomMac = $false
        if ($mac -match '^[0-9A-F]([26AE])') { $randomMac = $true }
        [pscustomobject]@{ IP = $n.IPAddress; MAC = $mac; Name = $name; 'Private MAC' = $randomMac }
    }
    $devs = @($devs | Sort-Object { [version]$_.IP })
    $devs | Format-Table -AutoSize | Out-Report
    "  ($($devs.Count) devices besides this PC. Look up unknown MAC prefixes at maclookup.app. 'Private MAC' = phone/PC using a randomised address.)" | Out-Report
    Add-Finding 'INFO' 'Security' "$($devs.Count) other devices found on the network - check the list for anything you do not recognise."
} catch { "  device scan unavailable: $($_.Exception.Message)" | Out-Report }

# Ports this PC exposes to the network
"`nPrograms on THIS PC accepting connections from the network:" | Out-Report
try {
    Get-NetTCPConnection -State Listen -ErrorAction Stop |
        Where-Object { $_.LocalAddress -in '0.0.0.0', '::' } |
        Select-Object LocalPort, @{n='Process';e={(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName}} -Unique |
        Sort-Object LocalPort | Format-Table -AutoSize | Out-Report
} catch {}

# ---------------------------------------------------------------- 4. BLOAT
Section '4. BLOAT & BACKGROUND NETWORK USE'

"Apps with the most open internet connections right now:" | Out-Report
try {
    Get-NetTCPConnection -State Established -ErrorAction Stop |
        Where-Object { $_.RemoteAddress -notmatch '^(127\.|::1|0\.0\.0\.0)' } |
        Group-Object OwningProcess |
        ForEach-Object {
            $pr = Get-Process -Id ([int]$_.Name) -ErrorAction SilentlyContinue
            [pscustomobject]@{ Process = $(if ($pr) { $pr.ProcessName } else { "PID $($_.Name)" }); Connections = $_.Count }
        } |
        Group-Object Process | ForEach-Object { [pscustomobject]@{ Process = $_.Name; Connections = ($_.Group | Measure-Object Connections -Sum).Sum } } |
        Sort-Object Connections -Descending | Select-Object -First 15 | Format-Table -AutoSize | Out-Report
} catch {}

# Known bandwidth-heavy / bloat software
$known = [ordered]@{
    'OneDrive'                 = 'Cloud sync - pause during calls/gaming, or limit upload rate in OneDrive settings'
    'Dropbox'                  = 'Cloud sync - set bandwidth limits in Dropbox preferences'
    'GoogleDriveFS'            = 'Cloud sync - set bandwidth limits in Drive settings'
    'iCloudDrive|iCloudServices' = 'Cloud sync'
    'steam(?!webhelper)'       = 'Game updates/downloads - set download limits or schedule'
    'EpicGamesLauncher'        = 'Game launcher - background downloads; disable launch at startup'
    'Battle\.net'              ='Game launcher - background downloads'
    'EADesktop|Origin'         = 'Game launcher - background downloads'
    'qbittorrent|utorrent|bittorrent|deluge|transmission' = 'Torrent client - heavy upload; close when not in use'
    'Creative Cloud|CCXProcess|AdobeIPCBroker|AdobeUpdate|armsvc' = 'Adobe background updaters/sync'
    'KillerNetworkService|KNDBWM|Killer' = 'Killer network "prioritisation" - often causes Wi-Fi slowdowns; uninstall Killer Control Center, keep only the driver'
    'SmartByte'                = 'Dell SmartByte - known to throttle Wi-Fi; uninstall'
    'SupportAssist'            = 'Dell SupportAssist - background scans/updates'
    'HPSupportAssistant|HPAnalytics|HP.?Insights' = 'HP support/telemetry bloat'
    'LenovoVantage|ImController' = 'Lenovo Vantage background service'
    'ArmouryCrate|AsusOptimization' = 'ASUS Armoury Crate background services'
    'McAfee|mcshield'          = 'McAfee (often preinstalled trial) - heavy; Windows Defender is enough'
    'Norton|NortonSecurity'    = 'Norton - heavy; consider Defender'
    'avast|AvastSvc|AVG'       = 'Avast/AVG - includes web shield proxy; can slow browsing'
    'WebCompanion|Wajam|Conduit|ByteFence|Segurazo|OneLaunch|PCAccelerate|DriverSupport|Reimage|Restoro|Advanced SystemCare' = 'Adware / PUP - uninstall'
    'nordvpn|expressvpn|protonvpn|surfshark|openvpn|wireguard' = 'VPN - adds latency/limits speed while connected'
}
$procs = Get-Process -ErrorAction SilentlyContinue
$svcs  = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Running' }
$hits = foreach ($k in $known.Keys) {
    $pm = @($procs | Where-Object { $_.ProcessName -match "^($k)" } | Select-Object -ExpandProperty ProcessName -Unique)
    $sm = @($svcs  | Where-Object { $_.Name -match "^($k)" -or $_.DisplayName -match "^($k)" } | Select-Object -ExpandProperty Name -Unique)
    if ($pm.Count -or $sm.Count) { [pscustomobject]@{ Found = (($pm + $sm) | Select-Object -Unique) -join ', '; Advice = $known[$k] } }
}
"`nKnown bandwidth-heavy or bloat software running:" | Out-Report
if ($hits) {
    $hits | Format-Table -AutoSize -Wrap | Out-Report
    foreach ($h in $hits) { Add-Finding 'LOW' 'Bloat' "$($h.Found): $($h.Advice)" }
} else { "  none of the common ones found" | Out-Report }

# Startup apps
"`nApps that start with Windows:" | Out-Report
try { Get-CimInstance Win32_StartupCommand -ErrorAction Stop | Select-Object Name, Location | Sort-Object Name | Format-Table -AutoSize | Out-Report } catch {}

# VPN / virtual adapters
$vpn = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -match 'TAP|WireGuard|VPN|Tunnel|Wintun|Fortinet|Cisco AnyConnect|ZeroTier|Tailscale' })
if ($vpn.Count) {
    "`nActive VPN adapters: $(($vpn.InterfaceDescription) -join ', ')" | Out-Report
    Add-Finding 'LOW' 'Bloat' "VPN adapter active ($(($vpn.Name) -join ', ')). Disconnect it when running speed tests; it can cut speed and add latency."
}

# Power saving on the Wi-Fi adapter
if ($wifi) {
    "`nWi-Fi adapter power & advanced settings:" | Out-Report
    try {
        $pmg = Get-NetAdapterPowerManagement -Name $wifi.Name -ErrorAction Stop
        "Allow PC to turn off adapter to save power: $($pmg.AllowComputerToTurnOffDevice)" | Out-Report
        if ("$($pmg.AllowComputerToTurnOffDevice)" -match 'Enabled') { Add-Finding 'LOW' 'Bloat' 'Wi-Fi adapter power saving is on (can cause drops). Device Manager > adapter > Power Management > untick "Allow the computer to turn off this device".' }
    } catch {}
    try { Get-NetAdapterAdvancedProperty -Name $wifi.Name -ErrorAction Stop | Select-Object DisplayName, DisplayValue | Format-Table -AutoSize | Out-Report } catch {}
}
"Active power plan: $(powercfg /getactivescheme)" | Out-Report

Add-Finding 'INFO' 'Bloat' 'Manual check: Settings > Windows Update > Advanced options > Delivery Optimization - turn off "Allow downloads from other PCs" to stop Windows uploading updates to others.'

# ---------------------------------------------------------------- SUMMARY
Section 'SUMMARY OF FINDINGS'
$order = @{ HIGH = 0; MEDIUM = 1; LOW = 2; INFO = 3; OK = 4 }
$Findings | Sort-Object { $order[$_.Severity] } | Format-Table Severity, Area, Finding -AutoSize -Wrap | Out-Report

"`nHeadline: Download $downBest Mbps | Upload $upBest Mbps | Ping $idle ms | Signal $signal | $band ch $channel | $auth" | Out-Report
"`nReport saved to: $Report" | Out-Report
"Note: the report contains your network name, local IPs and device MAC addresses (no passwords)." | Out-Report
$client.Dispose()
