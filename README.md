# STADVDB MCO2

One Git repository with two independent npm packages.

- `frontend/` contains the React application and Vite configuration.
- `backend/` contains the Node.js and Express API.

## Run locally

Use Node.js 22.12 or newer on a supported LTS release. From the repository root, install both packages.

```sh
npm --prefix frontend ci
npm --prefix backend ci
```

Start each package in its own terminal.

```sh
npm --prefix backend run dev
```

```sh
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173. Verify that http://127.0.0.1:5173/api/health returns `{"status":"ok"}` through Vite’s development proxy. Express listens on port 3000 by default.

Set `PORT` in `backend/.env` to change the backend port. To switch the Vite development proxy, set `API_PROXY_TARGET` to the node’s HTTP origin in `frontend/.env` or `frontend/.env.local`, then restart Vite. If the variable is also set in the terminal, that value takes precedence. Use relative `/api/...` paths in frontend requests. For a deployed node, configure its web server to serve the built frontend and forward `/api` to Express on the same origin.

## Checks

```sh
npm --prefix frontend run lint
npm --prefix frontend run build
```

The frontend build goes to `frontend/dist/`. The backend production entry point is `npm --prefix backend start`.

The health endpoint checks whether the API process is responding. The course-specific schema, transaction coordination, replication, and recovery belong in the backend as the team implements them.


## Records integration

The Records screen runs with two sample rows by default. Sample edits last for the current page session. To exercise a live node after the team confirms the API, set `VITE_SERVICES_MODE=api` in `frontend/.env.local` and restart Vite or rebuild for deployment. The frontend uses relative `/api` URLs and the existing Vite proxy locally.

Proposed contract for Member 2 to confirm:

| Request | Expected response |
| --- | --- |
| `GET /api/services/:stopId` | JSON with `stop_id`, `service_date` (YYYY-MM-DD), `service_type`, `station_code`, and `departure_delay` (integer minutes). Return a JSON 404 for an unknown stop. |
| `PATCH /api/services/:stopId` with `{"departure_delay":5}` | Return the saved record in the same shape. Include `replication_status: "confirmed"` once the other copy has applied the write, or `"pending"` if the write is awaiting replication. The UI shows only a local save when the field is absent. |

Adjust the client and runner if the agreed API differs. For the first live demo, look up Sprinter stop `169557224`, save a new delay, then use independent database reads on Node 1 and Node 2 to verify that both copies have it. The alternate Intercity stop is `169557087` on Node 3.

## Records evaluation

The test runner covers all seven cases from Steps 3 and 4. See the [evaluation runbook](docs/services-evaluation.md) for the case matrix, teammate placeholders, and evidence needed for each trial.

For submission, include the runner and case definitions in the report appendix. Assemble the separate test PDF from the scripts and actual cloud results.

## Frontend cluster dashboard

Set VITE_SERVICES_MODE=api for live transactions and cluster health. For local development, the Vite proxy defaults to ports 3000, 3001, and 3002 for Nodes 1, 2, and 3. Override these with API_NODE_1_ORIGIN, API_NODE_2_ORIGIN, and API_NODE_3_ORIGIN. In Transactions, select All nodes to compare the API responses, or select a single node. Edits and deletes go through the API node shown on the row. A shard can forward a lookup, so the API node identifies the entry point.

For deployment, serve the frontend and proxy these routes on the same origin. Place the node-specific routes before the general /api rule.

| Frontend route | Upstream |
| --- | --- |
| /api/nodes/1/health | Node 1 /api/health |
| /api/nodes/2/health | Node 2 /api/health |
| /api/nodes/3/health | Node 3 /api/health |
| /api/nodes/:id/services/* | The indicated node's /api/services/*, preserving the request method |
| /api/services/* | The default API origin, preserving the request path and method |

In Test Runs, import the services case runner's JSONL evidence. The file is read in the browser and its results are available for the current session.
