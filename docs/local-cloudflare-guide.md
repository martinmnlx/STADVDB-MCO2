# Run STADVDB MCO2 locally and share it through Cloudflare

Run these commands in Windows PowerShell from the repository root unless indicated otherwise. A Cloudflare Quick Tunnel gives the demo a temporary HTTPS URL. The laptop must stay awake while the link is in use.

## 1. Start the local three-node backend

Install the project dependencies:

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
```

Start and seed the three local MySQL instances using sections 2–4 of the [three-node setup guide](3-node-setup.md). Seed only the local test databases you intend to reset. The seed setup also installs the replication tables.

If the local backend env files are missing, copy the templates:

```powershell
1..3 | ForEach-Object {
    $file = "backend/.env.node$_"
    if (!(Test-Path $file)) {
        Copy-Item "$file.example" $file
    }
}
```

Set the MySQL app username and password in each file. Use one shared `REPLICATION_TOKEN` across all three. The templates use these local ports:

| Node | MySQL port | Express port |
| --- | ---: | ---: |
| 1 · Central | 3306 | 3000 |
| 2 · Sprinter | 3307 | 3001 |
| 3 · Other services | 3308 | 3002 |

Open **three PowerShell windows** and run one command in each. Keep them open.

```powershell
node --env-file=backend/.env.node1 backend/src/server.js
node --env-file=backend/.env.node2 backend/src/server.js
node --env-file=backend/.env.node3 backend/src/server.js
```

From another window, verify the three APIs:

```powershell
foreach ($port in 3000, 3001, 3002) {
    Invoke-RestMethod "http://127.0.0.1:$port/api/health" |
        Select-Object nodeId, status, recordCount
}
```

Expect node IDs 1, 2, and 3, each with `status: ok`.

## 2. Build and configure the local frontend

In a **frontend PowerShell window**, set the API origins for this session and build the app:

```powershell
$env:VITE_SERVICES_MODE = "api"
$env:API_PROXY_TARGET = "http://127.0.0.1:3000"
$env:API_NODE_1_ORIGIN = "http://127.0.0.1:3000"
$env:API_NODE_2_ORIGIN = "http://127.0.0.1:3001"
$env:API_NODE_3_ORIGIN = "http://127.0.0.1:3002"
npm.cmd --prefix frontend run build
```

Use this same window for the preview command in the next section. The session settings override any existing frontend env file and keep the local and cloud configurations easy to switch between.

## 3. Start the public tunnel and Vite Preview

Install `cloudflared` from the [Cloudflare Windows downloads](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/#windows). In a **separate PowerShell window**, run:

```powershell
cloudflared tunnel --url http://127.0.0.1:4173
```

Leave that window open. Copy the hostname Cloudflare prints, such as `example-name.trycloudflare.com`.

In the **frontend PowerShell window** from step 2, replace the example with the exact hostname and start Vite Preview:

```powershell
$env:__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS = "example-name.trycloudflare.com"
npm.cmd --prefix frontend run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Vite Preview uses the API proxy from `vite.config.js`. You can leave Vite's development server on port 5173 for your own use. [Vite preview proxy](https://vite.dev/config/preview-options#preview-proxy) · [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## 4. Verify and share the link

Open the printed HTTPS URL and check that **Overview** shows all three nodes as **Healthy**. In **Transactions**, select **All nodes** and search for `169557224`.

To verify the public API routes directly, replace the example URL:

```powershell
$base = "https://example-name.trycloudflare.com"
foreach ($id in 1..3) {
    Invoke-RestMethod "$base/api/nodes/$id/health" |
        Select-Object nodeId, status, recordCount
}
```

Anyone with the link can use the app's write actions. Use test data if you plan to share the link. To end access, press **Ctrl+C** in the `cloudflared` window. A new Quick Tunnel prints a new hostname. Update the allowlist and restart Vite Preview whenever the hostname changes.

| Symptom | Check |
| --- | --- |
| Vite says the hostname is blocked | Set the exact hostname without `https://` in the window that starts Vite Preview, then restart Preview. |
| Cloudflare returns `502` for the page | Check that Vite Preview is running on `127.0.0.1:4173`. |
| The page works but a node is unhealthy | Test that node's backend health directly and verify its frontend API origin. |
| A backend returns `503 db_unavailable` | Check its MySQL connection and replication tables. |

## Use the CCS Cloud backends instead

To reuse the cloud deployment, skip the local MySQL and Express startup. Keep Express running on each cloud node on port `3000`. Open each SSH tunnel in a separate laptop window, using your node's SSH account if it differs from `mco2admin`:

```powershell
ssh -N -L 127.0.0.1:13001:127.0.0.1:3000 -p 20163 mco2admin@ccscloud2.dlsu.edu.ph
ssh -N -L 127.0.0.1:13002:127.0.0.1:3000 -p 20164 mco2admin@ccscloud2.dlsu.edu.ph
ssh -N -L 127.0.0.1:13003:127.0.0.1:3000 -p 20165 mco2admin@ccscloud2.dlsu.edu.ph
```

Verify those three local ports using the health command in step 1. In step 2, substitute ports `13001`, `13002`, and `13003` for `3000`, `3001`, and `3002`, respectively. Then run steps 3 and 4. This variant shares the local frontend while the APIs and databases run on CCS Cloud.
