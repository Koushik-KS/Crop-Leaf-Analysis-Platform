# KisanVision AI

**Agentic AI Agricultural Intelligence Platform**

KisanVision AI is an AI-powered agricultural platform that helps users detect crop diseases, identify plants, analyze multiple crop images, and receive weather-based agricultural recommendations using AI.

## Features

- **Disease Detection** – Identify crop diseases and provide severity analysis and management recommendations.
- **Plant Identification** – Identify supported crops and provide botanical information.
- **Multi-Image Analysis** – Analyze up to five images in a single batch.
- **Weather Intelligence** – Real-time weather, forecasts, and crop recommendations.
- **History & Analytics** – Track previous analyses, crop statistics, and activity.
- **User Profile** – Manage account details and preferences.
- **System & LLM Settings** – Monitor system status and manage personal Gemini API keys.

## Supported Crops

Coffee · Black Pepper · Ginger · Cardamom · Arecanut

## Tech Stack

- **Frontend:** React, Vite, JavaScript
- **Backend:** Node.js, Express.js
- **Database:** MongoDB Atlas
- **AI:** Google Gemini API
- **Image Storage:** Cloudinary
- **Weather:** Open-Meteo / OpenWeatherMap

## Installation

```bash
git clone https://github.com/Koushik-KS/KisanVision.git
cd KisanVision
npm run install:all
```

Configure environment variables using the `.env.example` files (never commit your real `.env` files to Git):

```bash
cp server/.env.example server/.env
cp frontend/.env.example frontend/.env
```

In `server/.env`, provide your own `MONGODB_URI`, strong random `JWT_SECRET`, `GEMINI_API_KEY`, and optional `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `SETTINGS_ENCRYPTION_KEY`, `CLOUDINARY_*`, and `WEATHER_API_KEY` values. If `.env` secrets were ever exposed publicly, rotate them immediately in MongoDB Atlas, Google AI Studio, and Cloudinary.

### Run the application

```bash
npm run dev:server
npm run dev:frontend
```

Frontend: `http://localhost:5173`

Backend: `http://localhost:5000`

## Deployment

- Frontend: Vercel
- Backend: Render
- Database: MongoDB Atlas

## Author

**Koushik KS Shetty**

GitHub: [Koushik-KS](https://github.com/Koushik-KS)

---

*Built with AI to support smarter agricultural decision-making.*
