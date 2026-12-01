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

Set `PORT` in `backend/.env` to change the backend port. Set `API_PROXY_TARGET` in the frontend process environment to point Vite at the new backend address. Use relative `/api/...` paths in frontend requests. For a deployed node, configure its web server to serve the built frontend and forward `/api` to Express on the same origin.

## Checks

```sh
npm --prefix frontend run lint
npm --prefix frontend run build
```

The frontend build goes to `frontend/dist/`. The backend production entry point is `npm --prefix backend start`.

The health endpoint checks whether the API process is responding. The course-specific schema, transaction coordination, replication, and recovery belong in the backend as the team implements them.
