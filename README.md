# LinkStub

A lightweight, ticket-stub–themed URL shortener with QR codes, live search, and click tracking.

## Features

- Shorten `http://` and `https://` URLs with random or custom aliases
- QR code generated for every link (with an enlarged preview modal)
- One-click copy, live search, and delete confirmation
- Click tracking, aggregate stats, and SQLite persistence (`better-sqlite3`)

## Tech Stack

React, Vite, CSS · Node.js, Express, SQLite, Zod, `nanoid`, `qrcode`

## Run Locally

**Backend** (optional `backend/.env` for `PORT`, `BASE_URL`, `FRONTEND_URL`, `DB_PATH`):

```bash
cd backend
npm install
node index.js
```

**Frontend** (new terminal; optional `VITE_API_URL` in `frontend/.env`):

```bash
cd frontend
npm install
npm run dev
```

API runs on `http://localhost:3000` (check `/health`), and the frontend opens at the address Vite prints (usually `http://localhost:5173`).
