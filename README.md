# KisanVision AI

**AI-Powered Crop Intelligence & Weather Advisory Platform**

KisanVision AI is an intelligent agricultural platform that helps farmers identify crop diseases, recognize plants, analyze multiple crop images, and receive weather-based agricultural recommendations using Google Gemini AI and real-time weather data.

## Key Objectives

### 1. AI-Based Crop Intelligence

- **Disease Detection** – Detect potential crop diseases and provide disease information, severity analysis, affected-area assessment, and management recommendations.
- **Plant Identification** – Identify supported crops and provide botanical information, characteristics, and uses.
- **Multi-Image Analysis** – Analyze up to five crop images in a single request with individual image validation and analysis results.

### 2. Weather Intelligence

- Retrieve current weather conditions and forecasts using live weather data.
- Provide crop-specific weather recommendations.
- Support GPS-based current location and manual location search.
- Help farmers make informed agricultural decisions based on weather conditions.

## Additional Features

- **AI Chat Assistant** – Ask contextual follow-up questions about disease detection and plant identification results.
- **Analysis History** – View and manage previously saved analyses.
- **Analytics Dashboard** – Monitor crop analysis activity and statistics.
- **User Authentication** – Secure registration, login, and user-specific data.
- **Cloud Image Storage** – Store and retrieve uploaded analysis images.
- **English & Kannada Support** – Language options for a more accessible user experience.
- **System & LLM Settings** – Configure Gemini API settings and monitor AI service health.

## Supported Crops

KisanVision AI currently supports five crops:

- Coffee
- Black Pepper
- Ginger
- Cardamom
- Arecanut

Images outside the supported crop categories are handled through crop validation.

## AI Reliability & Automatic Model Failover

KisanVision AI uses Google Gemini API for image understanding and agricultural analysis.

Its AI service includes:

- Automatic Gemini model discovery and compatibility filtering.
- Automatic model selection and multi-model fallback.
- Primary API key configuration through environment variables.
- Backup API key configuration through encrypted user settings.
- Automatic switching from primary to backup API when necessary.
- Temporary model and API key cooldown management.
- Bounded request timeouts and retry handling.
- Structured AI responses and validation.

This architecture helps maintain AI functionality when individual models or API requests experience temporary failures. Actual availability depends on Google's model availability and API quotas.

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript |
| Styling | Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, Mongoose |
| AI Integration | Google Gemini API |
| Image Storage | Cloudinary |
| Weather Services | Open-Meteo, OpenWeatherMap |
| Authentication | JWT, bcryptjs |
| API Communication | Axios |
| Icons | React Icons |

## Project Structure

```text
KisanVision/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── i18n/
│   │   ├── pages/
│   │   └── services/
│   └── package.json
│
├── server/
│   ├── controllers/
│   ├── models/
│   ├── routes/
│   ├── services/
│   │   ├── ai/
│   │   ├── weather/
│   │   └── settings/
│   ├── utils/
│   └── server.js
│
├── package.json
└── README.md
```

## Installation & Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Koushik-KS/Crop-Leaf-Analysis-Platform.git

cd Crop-Leaf-Analysis-Platform
```

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Configure Environment Variables

Create the environment files using the provided examples:

```bash
cp server/.env.example server/.env
cp frontend/.env.example frontend/.env
```

Configure the required values in `server/.env`:

```env
PORT=5000
NODE_ENV=development

MONGODB_URI=your_mongodb_connection_string

JWT_SECRET=your_secure_random_secret
JWT_EXPIRES_IN=7d

GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_preferred_supported_model
GEMINI_FALLBACK_MODEL=your_fallback_model

GEMINI_ATTEMPT_TIMEOUT_MS=14000
GEMINI_TIMEOUT_MS=45000
GEMINI_WORKFLOW_TIMEOUT_MS=90000
GEMINI_BATCH_TIMEOUT_MS=135000

CLOUDINARY_CLOUD_NAME=your_cloudinary_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret

WEATHER_API_KEY=your_openweathermap_api_key

FRONTEND_URL=http://localhost:5173
```

**Important:**
- Use valid credentials from your own services.
- Refer to `.env.example` for the complete configuration supported by the current backend.
- The backup Gemini API key can be configured through System & LLM Settings.
- Never upload `.env` files or expose API credentials on GitHub.
- Keep `GEMINI_MODEL` and fallback models compatible with your Google AI Studio project.

### 4. Run the Application

Start the backend:

```bash
npm run dev:server
```

Start the frontend in another terminal:

```bash
npm run dev:frontend
```

### 5. Access the Application

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:5000 |
| Health Check | http://localhost:5000/api/health |

## AI Analysis Workflow

```text
User Uploads Crop Image
          |
          v
    Crop Validation
          |
          v
   Supported Crop?
      /       \
    Yes        No
     |          |
     v          v
Disease /     Rejection
Plant Analysis
     |
     v
Structured AI Result
     |
     v
MongoDB + Cloudinary
     |
     v
History & Analytics
```

## Weather Intelligence Workflow

```text
GPS Location / Manual Search
             |
             v
       Location Detection
             |
             v
       Weather Services
             |
             v
    Current Weather & Forecast
             |
             v
     Crop-Specific Advisory
```

## Deployment

The application can be deployed using:

- **Frontend:** Vercel
- **Backend:** Render
- **Database:** MongoDB Atlas
- **Image Storage:** Cloudinary

Configure the production environment variables and frontend/backend URLs before deployment.

## Security

- JWT-based authentication.
- Password hashing using bcryptjs.
- Encrypted storage of personal Gemini API keys.
- Server-side API key management.
- User-specific history and analysis access.
- Protected backend routes.

## Author

**Koushik KS Shetty**

GitHub: [Koushik-KS](https://github.com/Koushik-KS)

Project Repository: [Crop Leaf Analysis Platform](https://github.com/Koushik-KS/Crop-Leaf-Analysis-Platform)

---

**KisanVision AI — Supporting smarter agriculture through AI-powered crop intelligence and weather insights.**
