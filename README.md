# AI-Powered Crop Leaf Analysis Platform

**Agentic AI-Powered Agricultural Intelligence Platform**

KisanVision AI is an AI-powered agricultural platform designed to help farmers and agricultural users analyze supported crops through intelligent image analysis and weather-based guidance.

## Project Objectives

### 1. AI-Based Plant Analysis
- **Disease Detection:** Analyze plant images to identify possible diseases, assess severity, and provide management recommendations.
- **Plant Identification:** Identify supported crops and provide relevant botanical information.
- **Multi-Image Analysis:** Analyze up to five images in one session and summarize the findings.

### 2. Weather Intelligence
- Retrieve current weather conditions and forecast information.
- Provide crop-aware agricultural recommendations based on available weather data and location.

## Supporting Features

- **History & Analytics:** Store previous analyses, revisit results, and view activity insights.
- **Context-Aware AI Chat:** Ask follow-up questions about disease detection and plant identification results.
- **Bilingual Interface:** English and Kannada language support.
- **User Profile:** Manage account information and preferences.
- **AI Settings:** Configure a personal Gemini API key and manage AI settings.

## Supported Crops

Coffee · Black Pepper · Ginger · Cardamom · Arecanut

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas |
| AI Integration | Google Gemini API |
| Image Storage | Cloudinary |
| Weather Services | Open-Meteo / OpenWeatherMap |

## Getting Started

### Prerequisites

- Node.js and npm
- MongoDB Atlas account
- Google Gemini API key

### Installation

```bash
git clone https://github.com/Koushik-KS/KisanVision.git
cd KisanVision
npm run install:all
```

### Environment Configuration

Create the environment files:

```bash
cp server/.env.example server/.env
cp frontend/.env.example frontend/.env
```

Configure the required variables in `server/.env`:

- `MONGODB_URI`
- `JWT_SECRET`
- `GEMINI_API_KEY`

Optional configuration:

- `GEMINI_MODEL`
- `GEMINI_FALLBACK_MODEL`
- `SETTINGS_ENCRYPTION_KEY`
- `CLOUDINARY_*`
- `WEATHER_API_KEY`

Keep API keys and environment files private. Never commit credentials to GitHub.

### Run the Application

Open two terminals from the project root.

**Backend**

```bash
npm run dev:server
```

**Frontend**

```bash
npm run dev:frontend
```

**Local URLs**

- Frontend: http://localhost:5173
- Backend: http://localhost:5000

## Deployment

- **Frontend:** Vercel
- **Backend:** Render
- **Database:** MongoDB Atlas

## Author

**Koushik KS Shetty**

[GitHub Profile](https://github.com/Koushik-KS) · [Project Repository](https://github.com/Koushik-KS/KisanVision)

---

*Built to support smarter and more informed agricultural decision-making.*
