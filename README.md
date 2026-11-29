# KisanVision AI

Agentic AI Agricultural Intelligence Platform built for five strictly supported crops:

- Coffee
- Black Pepper
- Ginger
- Cardamom
- Arecanut

## Tech Stack

- **Frontend:** React, Vite, JavaScript, React Router, Axios, Recharts, React Icons (`react-icons/fi`)
- **Backend:** Node.js, Express.js, Mongoose, JWT + bcryptjs, Helmet, Rate Limiting, Multer
- **Database & Storage:** MongoDB Atlas & Cloudinary (`cloudinary` v2)
- **AI & Weather:** Google Gemini API (`@google/genai` Agentic Orchestrator) & Open-Meteo / OpenWeatherMap weather integration

## Project Structure

```text
KisanVision/
├── frontend/               # React + Vite client application (Vercel-ready)
├── server/                 # Express REST API & Agentic AI backend (Render-ready)
├── .gitignore
├── package.json
└── README.md
```

## Local Setup

1. Install dependencies:
   ```bash
   npm run install:all
   ```
2. Copy environment templates and populate your own credentials:
   - `server/.env.example` -> `server/.env`
   - `frontend/.env.example` -> `frontend/.env`
3. Run development servers:
   ```bash
   npm run dev:server
   npm run dev:frontend
   ```
4. Verify backend health:
   `GET http://localhost:5000/api/health`

## Deployment Readiness

- **Backend (Render):**
  - Root directory: `server`
  - Build command: `npm install`
  - Start command: `npm start`
  - Health check path: `/api/health`
- **Frontend (Vercel):**
  - Root directory: `frontend`
  - Build command: `npm run build`
  - Output directory: `dist`
  - Environment variable: `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`
