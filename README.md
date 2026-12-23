# Iqbal Cable Network — React frontend

Mobile-friendly React + Vite dashboard connected to the Render backend API
(`https://iqbal-cable-network.onrender.com`). Customer records live in Supabase
through the backend; the browser keeps an offline cache only.

## Local development
```
npm install
npm run dev
```
Open http://localhost:5174. To point at another backend, copy `.env.example` to
`.env` and set `VITE_API_URL`.

## Deploy
Pushing to `main` automatically builds and deploys to GitHub Pages via
`.github/workflows/deploy.yml`. In the GitHub repo: **Settings → Pages →
Source: GitHub Actions** (one-time). Live URL:
`https://haroon1208.github.io/cable_desk_frontend/`

The Render backend allows cross-origin requests from this GitHub Pages origin
and from localhost dev servers via `CABLEDESK_ALLOWED_ORIGINS`.
