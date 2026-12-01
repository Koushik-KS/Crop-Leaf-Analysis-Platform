import { normalizeLanguage } from '../languageUtils.js';
import {
  validateWeatherIntelligenceInput,
  validateWeatherIntelligenceOutput,
} from '../schemas/weatherSchema.js';

const CROP_LABELS_KN = {
  Coffee: 'ಕಾಫಿ',
  'Black Pepper': 'ಕರಿಮೆಣಸು',
  Ginger: 'ಶುಂಠಿ',
  Cardamom: 'ಏಲಕ್ಕಿ',
  Arecanut: 'ಅಡಿಕೆ',
};

const CROP_PROFILES = {
  Coffee: {
    scientificName: 'Coffea arabica / Coffea canephora',
    tempOpt: [15, 28],
    tempTol: [11, 33],
    humidityOpt: [60, 85],
    humidityHighRisk: 88,
    humidityLowRisk: 45,
    rain5DayOpt: [5, 65],
    rain5DayExcess: 100,
    windCautionKmh: 30,
    diseaseRiskLabel: 'Coffee Leaf Rust and Black Rot pressure',
    diseaseRiskLabelKn: 'ಕಾಫಿ ಎಲೆ ತುಕ್ಕು ರೋಗ ಮತ್ತು ಕಪ್ಪು ಕೊಳೆ ರೋಗದ ಒತ್ತಡ',
    waterNoteOptimal: 'Maintain light mulching and avoid overhead irrigation during active showers.',
    waterNoteOptimalKn: 'ಹಗುರವಾದ ಮಲ್ಚಿಂಗ್ ಮುಂದುವರಿಸಿ ಮತ್ತು ಮಳೆ ಬರುವಾಗ ಮೇಲ್ಭಾಗದಿಂದ ನೀರು ಹಾಯಿಸುವುದನ್ನು ತಪ್ಪಿಸಿ.',
    waterNoteDry: 'Apply supplemental drip or basin irrigation during dry spells to prevent blossom/berry drop.',
    waterNoteDryKn: 'ಒಣ ಹವಾಮಾನದಲ್ಲಿ ಹೂವು ಮತ್ತು ಕಾಯಿ ಉದುರುವುದನ್ನು ತಡೆಯಲು ಹನಿ ನೀರಾವರಿ ಅಥವಾ ಪಾತಿ ನೀರಾವರಿ ನೀಡಿ.',
    waterNoteWet: 'Ensure contour trenches and estate drains are cleared to prevent root stagnation.',
    waterNoteWetKn: 'ಬೇರು ಕೊಳೆಯುವುದನ್ನು ತಡೆಯಲು ತೋಟದ ಕಾಲುವೆಗಳು ಮತ್ತು ಬಸಿಗಾಲುವೆಗಳನ್ನು ಸ್ವಚ್ಛವಾಗಿಡಿ.',
  },
  'Black Pepper': {
    scientificName: 'Piper nigrum',
    tempOpt: [20, 32],
    tempTol: [15, 36],
    humidityOpt: [65, 90],
    humidityHighRisk: 90,
    humidityLowRisk: 50,
    rain5DayOpt: [10, 75],
    rain5DayExcess: 110,
    windCautionKmh: 32,
    diseaseRiskLabel: 'Phytophthora Quick Wilt and Anthracnose',
    diseaseRiskLabelKn: 'ಫೈಟೋಫ್ತೋರಾ ಶೀಘ್ರ ಸೊರಗು ರೋಗ ಮತ್ತು ಆಂಥ್ರಾಕ್ನೋಸ್',
    waterNoteOptimal: 'Maintain organic mulch around vine basins to keep feeder roots evenly moist.',
    waterNoteOptimalKn: 'ಬಳ್ಳಿಯ ಬುಡದ ಸುತ್ತ ಸಾವಯವ ಮಲ್ಚಿಂಗ್ ಕಾಪಾಡಿಕೊಂಡು ಬೇರುಗಳಲ್ಲಿ ಸಮನಾದ ತೇವಾಂಶ ಇರಿಸಿ.',
    waterNoteDry: 'Irrigate standard basins lightly at 4–5 day intervals while conserving shade moisture.',
    waterNoteDryKn: 'ನೆರಳಿನ ತೇವಾಂಶ ಕಾಪಾಡುತ್ತಾ 4–5 ದಿನಗಳಿಗೊಮ್ಮೆ ಬಳ್ಳಿಯ ಬುಡಕ್ಕೆ ಹಗುರವಾಗಿ ನೀರು ಹಾಯಿಸಿ.',
    waterNoteWet: 'Prune lower runner shoots touching soil and clear basin drainage to deter Phytophthora foot rot.',
    waterNoteWetKn: 'ಮಣ್ಣಿಗೆ ತಾಗುವ ಕೆಳಗಿನ ಬಳ್ಳಿ ಕುಡಿಗಳನ್ನು ಕತ್ತರಿಸಿ ಮತ್ತು ಬುಡದ ಬಸಿಗಾಲುವೆ ಸ್ವಚ್ಛಗೊಳಿಸಿ ಶೀಘ್ರ ಸೊರಗು ರೋಗ ತಡೆಯಿರಿ.',
  },
  Ginger: {
    scientificName: 'Zingiber officinale',
    tempOpt: [20, 30],
    tempTol: [16, 35],
    humidityOpt: [65, 85],
    humidityHighRisk: 87,
    humidityLowRisk: 50,
    rain5DayOpt: [5, 55],
    rain5DayExcess: 80,
    windCautionKmh: 35,
    diseaseRiskLabel: 'Soft Rot (Pythium) and Bacterial Wilt in rhizomes',
    diseaseRiskLabelKn: 'ಗೆಡ್ಡೆ ಮೃದು ಕೊಳೆ ರೋಗ (Pythium) ಮತ್ತು ಬ್ಯಾಕ್ಟೀರಿಯಾ ಸೊರಗು ರೋಗ',
    waterNoteOptimal: 'Keep raised beds moist without saturation; green-leaf mulch regulates bed moisture well.',
    waterNoteOptimalKn: 'ಎತ್ತರದ ಮಡಿಗಳಲ್ಲಿ ನೀರು ನಿಲ್ಲದಂತೆ ತೇವಾಂಶ ಕಾಪಾಡಿ; ಹಸಿರೆಲೆ ಮಲ್ಚಿಂಗ್ ಮಡಿ ತೇವಾಂಶವನ್ನು ಸಮತೋಲನದಲ್ಲಿಡುತ್ತದೆ.',
    waterNoteDry: 'Provide light frequent furrow or sprinkler irrigation to avoid rhizome shrinkage.',
    waterNoteDryKn: 'ಗೆಡ್ಡೆ ಸೊರಗುವುದನ್ನು ತಡೆಯಲು ನಿಯಮಿತವಾಗಿ ಹಗುರ ಸಾಲು ನೀರಾವರಿ ಅಥವಾ ತುಂತುರು ನೀರಾವರಿ ನೀಡಿ.',
    waterNoteWet: 'Prioritize raised-bed side channels immediately; standing water rapidly triggers rhizome soft rot.',
    waterNoteWetKn: 'ತಕ್ಷಣ ಎತ್ತರದ ಮಡಿಗಳ ಬದಿಯ ಕಾಲುವೆಗಳನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ; ನೀರು ನಿಂತರೆ ಗೆಡ್ಡೆ ಕೊಳೆ ರೋಗ ಬೇಗ ಹರಡುತ್ತದೆ.',
  },
  Cardamom: {
    scientificName: 'Elettaria cardamomum',
    tempOpt: [14, 25],
    tempTol: [10, 30],
    humidityOpt: [70, 90],
    humidityHighRisk: 92,
    humidityLowRisk: 55,
    rain5DayOpt: [10, 75],
    rain5DayExcess: 105,
    windCautionKmh: 25,
    diseaseRiskLabel: 'Azhukal (Capsule Rot) and Clump Rot under saturated shade',
    diseaseRiskLabelKn: 'ಕಾಯಿ ಕೊಳೆ ರೋಗ (Azhukal) ಮತ್ತು ಬುಡ ಕೊಳೆ ರೋಗ',
    waterNoteOptimal: 'Filtered shade and light rainfall sustain steady panicle development without irrigation.',
    waterNoteOptimalKn: 'ಮಿತವಾದ ನೆರಳು ಮತ್ತು ಹಗುರ ಮಳೆಯು ಹೆಚ್ಚುವರಿ ನೀರಾವರಿ ಇಲ್ಲದೆಯೇ ಕಾಯಿ ಬೆಳವಣಿಗೆಗೆ ಸಹಕಾರಿಯಾಗಿದೆ.',
    waterNoteDry: 'Use overhead misting or drip irrigation and verify 50–60% shade canopy to curb heat/dryness.',
    waterNoteDryKn: 'ಬಿಸಿ ಮತ್ತು ಒಣಹವೆ ತಡೆಯಲು ಹನಿ ನೀರಾವರಿ ಅಥವಾ ಮಿಸ್ಟಿಂಗ್ ಬಳಸಿ ಹಾಗೂ 50–60% ನೆರಳು ಇರುವುದನ್ನು ಖಚಿತಪಡಿಸಿ.',
    waterNoteWet: 'Trash dried leaves from clump bases and regulate excessive shade to reduce capsule rot humidity.',
    waterNoteWetKn: 'ಬುಡದ ಒಣ ಎಲೆಗಳನ್ನು ತೆಗೆದುಹಾಕಿ ಮತ್ತು ಅತಿಯಾದ ನೆರಳನ್ನು ನಿಯಂತ್ರಿಸಿ ಕಾಯಿ ಕೊಳೆ ತೇವಾಂಶ ಕಡಿಮೆ ಮಾಡಿ.',
  },
  Arecanut: {
    scientificName: 'Areca catechu',
    tempOpt: [18, 34],
    tempTol: [14, 38],
    humidityOpt: [65, 90],
    humidityHighRisk: 90,
    humidityLowRisk: 48,
    rain5DayOpt: [10, 90],
    rain5DayExcess: 125,
    windCautionKmh: 28,
    diseaseRiskLabel: 'Koleroga / Mahali (Fruit Rot) and Bud Rot',
    diseaseRiskLabelKn: 'ಕೊಳೆ ರೋಗ / ಮಹಾಲಿ (Koleroga) ಮತ್ತು ಸುಳಿ ಕೊಳೆ ರೋಗ',
    waterNoteOptimal: 'Retain inter-row cover mulch; basin soil moisture remains supportive under current weather.',
    waterNoteOptimalKn: 'ಸಾಲುಗಳ ನಡುವೆ ಮಲ್ಚಿಂಗ್ ಉಳಿಸಿ; ಪ್ರಸ್ತುತ ಹವಾಮಾನದಲ್ಲಿ ಮಣ್ಣಿನ ತೇವಾಂಶ ಪೂರಕವಾಗಿದೆ.',
    waterNoteDry: 'Schedule basin drip irrigation (20–30 L/palm equivalent when soil dries) and whitewash young stems if hot.',
    waterNoteDryKn: 'ಮಣ್ಣು ಒಣಗಿದಾಗ ಮರವೊಂದಕ್ಕೆ 20–30 ಲೀಟರ್ ಸಮಾನ ಪಾತಿ ಹನಿ ನೀರಾವರಿ ನೀಡಿ ಮತ್ತು ಬಿಸಿಲಿದ್ದರೆ ಎಳೆಯ ಕಾಂಡಗಳಿಗೆ ಸುಣ್ಣ ಬಳಿಯಿರಿ.',
    waterNoteWet: 'Inspect crown drainage and field outfall channels; watch bunches closely for Mahali drop.',
    waterNoteWetKn: 'ಸುಳಿ ಮತ್ತು ತೋಟದ ಬಸಿಗಾಲುವೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ; ಕೊಳೆ ರೋಗದಿಂದ ಕಾಯಿ ಉದುರುವುದನ್ನು ಗಮನಿಸಿ.',
  },
};

const isNum = (val) => typeof val === 'number' && Number.isFinite(val);

const avgNums = (arr) => {
  const valid = arr.filter(isNum);
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
};

const sumNums = (arr) => {
  const valid = arr.filter(isNum);
  if (valid.length === 0) return null;
  return Number(valid.reduce((a, b) => a + b, 0).toFixed(2));
};

const round1 = (val) => (isNum(val) ? Number(val.toFixed(1)) : null);

const scoreRange = (value, optRange, tolRange) => {
  if (!isNum(value)) return null;
  const [optMin, optMax] = optRange;
  const [tolMin, tolMax] = tolRange;

  if (value >= optMin && value <= optMax) {
    return 100;
  }

  if (value < optMin) {
    if (value <= tolMin) {
      const overshoot = tolMin - value;
      return Math.max(10, Math.round(38 - overshoot * 5));
    }
    const ratio = (optMin - value) / Math.max(1, optMin - tolMin);
    return Math.round(95 - ratio * 55);
  }

  if (value >= tolMax) {
    const overshoot = value - tolMax;
    return Math.max(10, Math.round(38 - overshoot * 5));
  }
  const ratio = (value - optMax) / Math.max(1, tolMax - optMax);
  return Math.round(95 - ratio * 55);
};

const getSuitabilityCategory = (score) => {
  if (score >= 80) return 'Highly Suitable';
  if (score >= 62) return 'Suitable';
  if (score >= 42) return 'Moderate';
  return 'Low Suitability';
};

/**
 * Evaluates agronomic suitability for one supported crop using actual weather readings.
 */
const evaluateCropSuitability = (crop, summary, language = 'en') => {
  const isKn = normalizeLanguage(language) === 'kn';
  const cropLabel = isKn ? CROP_LABELS_KN[crop] || crop : crop;
  const profile = CROP_PROFILES[crop];
  const missingMetrics = [];
  const reasons = [];
  const weatherRisks = [];
  const recommendations = [];

  const weightedDimensions = [];

  // 1. Temperature (Weight 0.35)
  const effectiveTemp = summary.avgForecastTempC ?? summary.currentTempC;
  if (isNum(effectiveTemp)) {
    let tempScore = scoreRange(effectiveTemp, profile.tempOpt, profile.tempTol);

    // Penalize harsh forecast temperature extremes
    if (isNum(summary.forecastTempMaxC) && summary.forecastTempMaxC > profile.tempTol[1]) {
      tempScore = Math.max(12, tempScore - Math.round((summary.forecastTempMaxC - profile.tempTol[1]) * 4));
      weatherRisks.push(
        isKn
          ? `ಮುನ್ಸೂಚನೆಯ ಗರಿಷ್ಠ ತಾಪಮಾನ ${summary.forecastTempMaxC}°C ಆಗಿದ್ದು, ${cropLabel} ಬೆಳೆಯ ಸಹಿಷ್ಣು ಮಿತಿ (${profile.tempTol[1]}°C)ಗಿಂತ ಹೆಚ್ಚಿರುವುದರಿಂದ ಶಾಖದ ಒತ್ತಡ ಉಂಟಾಗಬಹುದು.`
          : `Forecast peak of ${summary.forecastTempMaxC}°C exceeds ${crop}'s tolerable upper limit (${profile.tempTol[1]}°C), elevating heat stress risk.`
      );
    }
    if (isNum(summary.forecastTempMinC) && summary.forecastTempMinC < profile.tempTol[0]) {
      tempScore = Math.max(12, tempScore - Math.round((profile.tempTol[0] - summary.forecastTempMinC) * 4));
      weatherRisks.push(
        isKn
          ? `ಮುನ್ಸೂಚನೆಯ ಕನಿಷ್ಠ ರಾತ್ರಿ ತಾಪಮಾನ ${summary.forecastTempMinC}°C ಆಗಿದ್ದು, ${cropLabel} ಬೆಳೆಯ ಹಿತಕರ ಮಿತಿ (${profile.tempTol[0]}°C)ಗಿಂತ ಕಡಿಮೆಯಾಗಿದೆ.`
          : `Forecast night minimum of ${summary.forecastTempMinC}°C dips below ${crop}'s comfortable threshold (${profile.tempTol[0]}°C).`
      );
    }

    weightedDimensions.push({ weight: 0.35, score: tempScore });

    if (effectiveTemp >= profile.tempOpt[0] && effectiveTemp <= profile.tempOpt[1]) {
      reasons.push(
        isKn
          ? `ಸರಾಸರಿ ತಾಪಮಾನ (${effectiveTemp}°C${isNum(summary.forecastTempMinC) && isNum(summary.forecastTempMaxC) ? `, 5 ದಿನಗಳ ವ್ಯಾಪ್ತಿ ${summary.forecastTempMinC}–${summary.forecastTempMaxC}°C` : ''}) ${cropLabel} ಬೆಳೆಗೆ ಸೂಕ್ತವಾದ ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C ವ್ಯಾಪ್ತಿಯಲ್ಲಿದೆ.`
          : `Mean temperature (${effectiveTemp}°C${isNum(summary.forecastTempMinC) && isNum(summary.forecastTempMaxC) ? `, 5-day range ${summary.forecastTempMinC}–${summary.forecastTempMaxC}°C` : ''}) lies well inside ${crop}'s optimal ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C band.`
      );
    } else if (effectiveTemp < profile.tempOpt[0]) {
      reasons.push(
        isKn
          ? `ತಾಪಮಾನ (${effectiveTemp}°C) ${cropLabel} ಬೆಳೆಯ ಸೂಕ್ತ ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C ವ್ಯಾಪ್ತಿಗಿಂತ ಕಡಿಮೆಯಿದ್ದು, ಬೆಳವಣಿಗೆಯ ವೇಗವನ್ನು ನಿಧಾನಗೊಳಿಸಬಹುದು.`
          : `Cooler temperature (${effectiveTemp}°C) sits below ${crop}'s optimal ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C band, which can slow vegetative vigor.`
      );
    } else {
      reasons.push(
        isKn
          ? `ತಾಪಮಾನ (${effectiveTemp}°C) ${cropLabel} ಬೆಳೆಯ ಸೂಕ್ತ ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C ವ್ಯಾಪ್ತಿಗಿಂತ ಹೆಚ್ಚಾಗಿದೆ.`
          : `Warmer temperature (${effectiveTemp}°C) exceeds ${crop}'s optimal ${profile.tempOpt[0]}–${profile.tempOpt[1]}°C band.`
      );
    }
  } else {
    missingMetrics.push('temperature');
  }

  // 2. Relative Humidity (Weight 0.25)
  const effectiveHumidity = summary.effectiveHumidityPercent;
  if (isNum(effectiveHumidity)) {
    let humScore = scoreRange(
      effectiveHumidity,
      profile.humidityOpt,
      [Math.max(25, profile.humidityLowRisk - 10), 99]
    );

    if (effectiveHumidity >= profile.humidityHighRisk) {
      humScore = Math.min(humScore, 78);
      weatherRisks.push(
        isKn
          ? `ಹೆಚ್ಚಿನ ಆರ್ದ್ರತೆ (${effectiveHumidity}%) ${profile.diseaseRiskLabelKn} ಸಾಧ್ಯತೆಯನ್ನು ಹೆಚ್ಚಿಸುತ್ತದೆ.`
          : `High humidity (${effectiveHumidity}%) increases ${profile.diseaseRiskLabel}.`
      );
    } else if (effectiveHumidity < profile.humidityLowRisk) {
      weatherRisks.push(
        isKn
          ? `ಕಡಿಮೆ ಆರ್ದ್ರತೆ (${effectiveHumidity}%) ${cropLabel} ಬೆಳೆಯಲ್ಲಿ ತೇವಾಂಶ ಆವಿಯಾಗುವಿಕೆ ಮತ್ತು ಎಲೆ ಒಣಗುವ ಒತ್ತಡವನ್ನು ಹೆಚ್ಚಿಸುತ್ತದೆ.`
          : `Low relative humidity (${effectiveHumidity}%) increases moisture evaporation and leaf-scorch stress for ${crop}.`
      );
    }

    weightedDimensions.push({ weight: 0.25, score: humScore });
    reasons.push(
      isKn
        ? `ಸಾಪೇಕ್ಷ ಆರ್ದ್ರತೆ (${effectiveHumidity}%) ${cropLabel} ಬೆಳೆಗೆ ${
            effectiveHumidity >= profile.humidityOpt[0] && effectiveHumidity <= profile.humidityOpt[1]
              ? `ಅಗತ್ಯವಿರುವ ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% ವ್ಯಾಪ್ತಿಗೆ ಚೆನ್ನಾಗಿ ಹೊಂದಿಕೊಳ್ಳುತ್ತದೆ`
              : effectiveHumidity > profile.humidityOpt[1]
                ? `ಸೂಕ್ತ ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% ಮಿತಿಗಿಂತ ಹೆಚ್ಚಾಗಿದೆ`
                : `ಸೂಕ್ತ ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% ಮಿತಿಗಿಂತ ಒಣದಾಗಿದೆ`
          }.`
        : `Relative humidity (${effectiveHumidity}%) is ${
            effectiveHumidity >= profile.humidityOpt[0] && effectiveHumidity <= profile.humidityOpt[1]
              ? `well aligned with ${crop}'s preferred ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% range`
              : effectiveHumidity > profile.humidityOpt[1]
                ? `higher than ${crop}'s ideal ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% zone`
                : `drier than ${crop}'s preferred ${profile.humidityOpt[0]}–${profile.humidityOpt[1]}% humidity`
          }.`
    );
  } else {
    missingMetrics.push('humidity');
  }

  // 3. 5-Day Rainfall & Rain Probability (Weight 0.25)
  const rain5Day = summary.rainfall5DayMm;
  const maxRainProb = summary.maxRainProbabilityPercent;
  if (isNum(rain5Day)) {
    let rainScore = scoreRange(
      rain5Day,
      profile.rain5DayOpt,
      [0, profile.rain5DayExcess]
    );

    // Light/zero 5-day rain is less penalized if humidity is already supportive
    if (rain5Day < profile.rain5DayOpt[0] && isNum(effectiveHumidity) && effectiveHumidity >= 65) {
      rainScore = Math.max(rainScore, 76);
    }

    if (rain5Day >= profile.rain5DayExcess) {
      weatherRisks.push(
        isKn
          ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಭಾರೀ ಮಳೆ (${rain5Day} mm) ಮುನ್ಸೂಚನೆಯಿದ್ದು, ${cropLabel} ಬೆಳೆಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುವಿಕೆ ಮತ್ತು ಬೇರು ಕೊಳೆ ರೋಗದ ಅಪಾಯ ಹೆಚ್ಚಿದೆ.`
          : `Heavy 5-day rainfall forecast (${rain5Day} mm) raises waterlogging and root-rot hazard for ${crop}.`
      );
    } else if (rain5Day === 0 && (maxRainProb === null || maxRainProb < 20)) {
      reasons.push(
        isKn
          ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಒಣ ಹವಾಮಾನ (0 mm ಮಳೆ${isNum(maxRainProb) ? `, ಗರಿಷ್ಠ ಮಳೆ ಸಾಧ್ಯತೆ ${maxRainProb}%` : ''}) ಇರುವುದರಿಂದ ಮಣ್ಣಿನ ತೇವಾಂಶ ನಿರ್ವಹಣೆ ಅಗತ್ಯವಿದೆ.`
          : `Dry 5-day outlook (0 mm rainfall${isNum(maxRainProb) ? `, max rain chance ${maxRainProb}%` : ''}) requires active soil moisture management.`
      );
    } else {
      reasons.push(
        isKn
          ? `ಮುಂದಿನ 5 ದಿನಗಳ ನಿರೀಕ್ಷಿತ ಮಳೆ (${rain5Day} mm${isNum(maxRainProb) ? `, ಗರಿಷ್ಠ ಮಳೆ ಸಾಧ್ಯತೆ ${maxRainProb}%` : ''}) ${
              rain5Day <= profile.rain5DayOpt[1]
                ? 'ನೀರು ನಿಲ್ಲದಂತೆ ಬೆಳೆಗೆ ಪೂರಕ ತೇವಾಂಶ ನೀಡುತ್ತದೆ'
                : 'ಹೆಚ್ಚಿನ ತೇವಾಂಶ ನೀಡುವುದರಿಂದ ಉತ್ತಮ ಬಸಿಗಾಲುವೆ ವ್ಯವಸ್ಥೆ ಅಗತ್ಯವಿದೆ'
            }.`
          : `Projected 5-day rainfall (${rain5Day} mm${isNum(maxRainProb) ? `, peak rain probability ${maxRainProb}%` : ''}) ${
              rain5Day <= profile.rain5DayOpt[1]
                ? 'supports active crop hydration without severe flooding'
                : 'delivers substantial moisture requiring reliable drainage'
            }.`
      );
    }

    weightedDimensions.push({ weight: 0.25, score: rainScore });
  } else if (isNum(maxRainProb)) {
    const probScore = maxRainProb >= 85 ? 72 : maxRainProb >= 25 ? 88 : 74;
    weightedDimensions.push({ weight: 0.2, score: probScore });
    reasons.push(
      isKn
        ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಗರಿಷ್ಠ ಮಳೆ ಸಾಧ್ಯತೆ ${maxRainProb}% ವರೆಗೆ ಇರಲಿದೆ.`
        : `Forecast rain probability peaks at ${maxRainProb}% over the next 5 days.`
    );
  } else {
    missingMetrics.push('rainfall');
  }

  // 4. Wind Speed (Weight 0.15)
  const effectiveWind = summary.maxWindKmh ?? summary.currentWindKmh;
  if (isNum(effectiveWind)) {
    let windScore = 100;
    if (effectiveWind > profile.windCautionKmh) {
      const excess = effectiveWind - profile.windCautionKmh;
      windScore = Math.max(25, Math.round(85 - excess * 2.2));
      weatherRisks.push(
        isKn
          ? `${effectiveWind} km/h ವೇಗದ ಬಿರುಸಿನ ಗಾಳಿಯು ${cropLabel} ಬೆಳೆಯ ಸುರಕ್ಷಿತ ಮಿತಿ (${profile.windCautionKmh} km/h)ಗಿಂತ ಹೆಚ್ಚಾಗಿದೆ.`
          : `Gusty wind forecasts up to ${effectiveWind} km/h exceed ${profile.windCautionKmh} km/h caution threshold for ${crop}.`
      );
    } else {
      reasons.push(
        isKn
          ? `ಗಾಳಿಯ ವೇಗ (${effectiveWind} km/h ವರೆಗೆ) ಶಾಂತವಾಗಿದ್ದು ಗಿಡ ಮತ್ತು ಎಲೆಗಳಿಗೆ ಹಾನಿಯಾಗುವ ಸಾಧ್ಯತೆ ಕಡಿಮೆ.`
          : `Wind speeds (up to ${effectiveWind} km/h) remain calm enough to avoid canopy or stem damage.`
      );
    }
    weightedDimensions.push({ weight: 0.15, score: windScore });
  } else {
    missingMetrics.push('windSpeed');
  }

  // Compute weighted score cleanly without fabricating values for missing metrics
  let suitabilityScore = 50;
  if (weightedDimensions.length > 0) {
    const totalWeight = weightedDimensions.reduce((sum, d) => sum + d.weight, 0);
    const weightedSum = weightedDimensions.reduce((sum, d) => sum + d.weight * d.score, 0);
    suitabilityScore = Math.min(100, Math.max(0, Math.round(weightedSum / totalWeight)));
  }

  // Combined fungal wet-humidity interaction check
  if (
    isNum(effectiveHumidity) &&
    effectiveHumidity >= 85 &&
    isNum(rain5Day) &&
    rain5Day >= 20
  ) {
    weatherRisks.push(
      isKn
        ? `ನಿರಂತರ ತೇವಾಂಶ (${effectiveHumidity}% ಆರ್ದ್ರತೆ + ${rain5Day} mm 5-ದಿನದ ಮಳೆ) ${profile.diseaseRiskLabelKn} ಹರಡುವಿಕೆಗೆ ಅನುಕೂಲಕರವಾಗಿದೆ.`
        : `Persistent moisture (humidity ${effectiveHumidity}% + ${rain5Day} mm 5-day rain) favors ${profile.diseaseRiskLabel}.`
    );
    recommendations.push(
      isKn
        ? 'ಮಳೆ ಬಿಡುವು ನೀಡಿದ ತಕ್ಷಣ ಮುನ್ನೆಚ್ಚರಿಕೆ ತೋಟದ ಸ್ವಚ್ಛತೆ ಕೈಗೊಳ್ಳಿ ಮತ್ತು ಎಲೆಗಳ ಕೆಳಭಾಗ ಹಾಗೂ ಬಸಿಗಾಲುವೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.'
        : 'Schedule preventive field sanitation and check underside foliage/drainage immediately after showers pause.'
    );
  }

  if (isNum(summary.forecastTempMaxC) && summary.forecastTempMaxC > profile.tempOpt[1]) {
    recommendations.push(
      isKn
        ? `ಹಗಲಿನ ಗರಿಷ್ಠ ತಾಪಮಾನ ${summary.forecastTempMaxC}°C ಹತ್ತಿರವಿರುವುದರಿಂದ ನೆರಳು ಮತ್ತು ಒಣ ಎಲೆ ಮಲ್ಚಿಂಗ್ ಕಾಪಾಡಿ.`
        : `Retain shade canopy or leaf litter mulch to buffer daytime peaks near ${summary.forecastTempMaxC}°C.`
    );
  }

  if (isNum(effectiveWind) && effectiveWind > profile.windCautionKmh) {
    recommendations.push(
      isKn
        ? `${effectiveWind} km/h ಗಾಳಿಯ ಮುನ್ಸೂಚನೆ ಇರುವುದರಿಂದ ಆಧಾರ ಕಂಬಗಳು, ನೆರಳು ಮರದ ಕೊಂಬೆಗಳು ಮತ್ತು ಬೇಲಿಯನ್ನು ಪರಿಶೀಲಿಸಿ.`
        : `Check stakes, shade tree branches, and windbreak borders ahead of ${effectiveWind} km/h winds.`
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      isKn
        ? `${cropLabel} ಬೆಳೆಗೆ ಹವಾಮಾನವು ಸಾಮಾನ್ಯವಾಗಿ ಸಮತೋಲನದಲ್ಲಿದೆ; ನಿಯಮಿತ ತೋಟದ ಪರಿಶೀಲನೆ ಮತ್ತು ಸಾವಯವ ಮಲ್ಚಿಂಗ್ ಮುಂದುವರಿಸಿ.`
        : `Conditions are generally balanced for ${crop}; continue routine scouting and organic basin mulching.`
    );
  }

  let irrigationGuidance = isKn ? profile.waterNoteOptimalKn : profile.waterNoteOptimal;
  if (isNum(rain5Day) && rain5Day >= profile.rain5DayOpt[1]) {
    irrigationGuidance = isKn ? profile.waterNoteWetKn : profile.waterNoteWet;
  } else if (
    (isNum(rain5Day) && rain5Day < profile.rain5DayOpt[0]) ||
    (isNum(effectiveHumidity) && effectiveHumidity < profile.humidityLowRisk)
  ) {
    irrigationGuidance = isKn ? profile.waterNoteDryKn : profile.waterNoteDry;
  }

  if (weatherRisks.length === 0) {
    weatherRisks.push(
      isKn
        ? '5 ದಿನಗಳ ಹವಾಮಾನ ಅವಧಿಯಲ್ಲಿ ತೀವ್ರ ಹವಾಮಾನ ಒತ್ತಡ ಕಂಡುಬಂದಿಲ್ಲ.'
        : 'No acute meteorological stress flagged in the 5-day window.'
    );
  }

  return {
    crop,
    scientificName: profile.scientificName,
    suitabilityScore,
    suitabilityCategory: getSuitabilityCategory(suitabilityScore),
    reasons,
    weatherRisks,
    recommendations,
    irrigationGuidance,
    relevantConditions: {
      temperatureC: summary.currentTempC,
      forecastTempMinC: summary.forecastTempMinC,
      forecastTempMaxC: summary.forecastTempMaxC,
      humidityPercent: effectiveHumidity,
      rainfall5DayMm: rain5Day,
      maxRainProbabilityPercent: maxRainProb,
      windSpeedKmh: effectiveWind,
    },
    missingMetrics,
  };
};

const buildOverallWeatherInsights = (summary, language = 'en') => {
  const isKn = normalizeLanguage(language) === 'kn';
  const riskAlerts = [];

  if (isNum(summary.rainfall5DayMm) && summary.rainfall5DayMm >= 80) {
    riskAlerts.push({
      level: 'high',
      title: isKn ? '5 ದಿನಗಳ ಭಾರೀ ಮಳೆ ಸಂಗ್ರಹ' : 'Heavy 5-Day Rainfall Accumulation',
      detail: isKn
        ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಸುಮಾರು ${summary.rainfall5DayMm} mm ಮಳೆ ನಿರೀಕ್ಷಿಸಲಾಗಿದೆ. ಆಳವಿಲ್ಲದ ಬೇರುಗಳ ಮಸಾಲೆ ಬೆಳೆಗಳನ್ನು (ವಿಶೇಷವಾಗಿ ಶುಂಠಿ ಮತ್ತು ಏಲಕ್ಕಿ) ರಕ್ಷಿಸಲು ಬಸಿಗಾಲುವೆಗಳನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ.`
        : `Cumulative 5-day rainfall is projected at ${summary.rainfall5DayMm} mm. Prioritize trench/bed drainage to protect shallow-rooted spice crops (especially Ginger and Cardamom).`,
    });
  } else if (isNum(summary.rainfall5DayMm) && summary.rainfall5DayMm >= 25) {
    riskAlerts.push({
      level: 'moderate',
      title: isKn ? 'ಸಕ್ರಿಯ ಮಳೆ ನಿರೀಕ್ಷೆ' : 'Active Showers Expected',
      detail: isKn
        ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಸುಮಾರು ${summary.rainfall5DayMm} mm ಮಳೆ ಬರುವ ನಿರೀಕ್ಷೆಯಿದೆ (ಗರಿಷ್ಠ ಮಳೆ ಸಾಧ್ಯತೆ ${summary.maxRainProbabilityPercent ?? 'N/A'}%). ಒಣ ಸಮಯ ನೋಡಿಕೊಂಡು ಸಿಂಪಡಣೆ ಕೈಗೊಳ್ಳಿ.`
        : `Approximately ${summary.rainfall5DayMm} mm of rain is forecast across the next 5 days (peak rain probability ${summary.maxRainProbabilityPercent ?? 'N/A'}%). Plan foliar sprays around dry gaps.`,
    });
  }

  if (isNum(summary.effectiveHumidityPercent) && summary.effectiveHumidityPercent >= 88) {
    riskAlerts.push({
      level: 'high',
      title: isKn ? 'ಹೆಚ್ಚಿನ ಶಿಲೀಂಧ್ರ ಮತ್ತು ಕೊಳೆ ರೋಗ ಆರ್ದ್ರತೆ' : 'High Fungal & Rot Humidity Window',
      detail: isKn
        ? `ಸಾಪೇಕ್ಷ ಆರ್ದ್ರತೆ (${summary.effectiveHumidityPercent}%) ಕಾಫಿ ಎಲೆ ತುಕ್ಕು ರೋಗ, ಕರಿಮೆಣಸು ಶೀಘ್ರ ಸೊರಗು ರೋಗ, ಶುಂಠಿ ಮೃದು ಕೊಳೆ ಮತ್ತು ಏಲಕ್ಕಿ ಕಾಯಿ ಕೊಳೆ ರೋಗಗಳಿಗೆ ಅನುಕೂಲಕರವಾಗಿದೆ.`
        : `Relative humidity (${summary.effectiveHumidityPercent}%) favors fungal diseases such as Coffee Leaf Rust, Phytophthora Quick Wilt, Soft Rot, and Capsule Rot.`,
    });
  } else if (isNum(summary.effectiveHumidityPercent) && summary.effectiveHumidityPercent < 45) {
    riskAlerts.push({
      level: 'moderate',
      title: isKn ? 'ಒಣ ಗಾಳಿ ಮತ್ತು ತೇವಾಂಶ ಕೊರತೆ' : 'Dry Air Moisture Deficit',
      detail: isKn
        ? `ಕಡಿಮೆ ಆರ್ದ್ರತೆ (${summary.effectiveHumidityPercent}%) ನೆರಳು ಪ್ರಿಯ ಏಲಕ್ಕಿ ಮತ್ತು ಕರಿಮೆಣಸು ಬೆಳೆಗಳಲ್ಲಿ ಒಣಗುವ ಒತ್ತಡವನ್ನು ಹೆಚ್ಚಿಸುತ್ತದೆ.`
        : `Low humidity (${summary.effectiveHumidityPercent}%) elevates crop transpiration and dry-stress risk for shade-loving Cardamom and Black Pepper.`,
    });
  }

  if (isNum(summary.forecastTempMaxC) && summary.forecastTempMaxC >= 34) {
    riskAlerts.push({
      level: 'high',
      title: isKn ? 'ಹಗಲಿನ ಹೆಚ್ಚಿನ ಬಿಸಿಲು' : 'Elevated Daytime Heat',
      detail: isKn
        ? `5 ದಿನಗಳ ಮುನ್ಸೂಚನೆಯಲ್ಲಿ ಹಗಲಿನ ತಾಪಮಾನ ${summary.forecastTempMaxC}°C ತಲುಪಲಿದೆ; ತಂಪು ಪ್ರದೇಶದ ಏಲಕ್ಕಿ ಮತ್ತು ಎಳೆಯ ಕಾಫಿ ಗಿಡಗಳಿಗೆ ಹೆಚ್ಚಿನ ನೆರಳು ಹಾಗೂ ಮಲ್ಚಿಂಗ್ ನೀಡಿ.`
        : `Daytime temperatures reach ${summary.forecastTempMaxC}°C in the 5-day forecast; cool-climate Cardamom and young Coffee plants may require extra shade and mulch.`,
    });
  }

  if (isNum(summary.maxWindKmh) && summary.maxWindKmh >= 30) {
    riskAlerts.push({
      level: 'moderate',
      title: isKn ? 'ಬಲವಾದ ಗಾಳಿ ನಿರೀಕ್ಷೆ' : 'Strong Wind Gusts Expected',
      detail: isKn
        ? `ಮುನ್ಸೂಚನೆಯ ಗಾಳಿಯ ವೇಗ ${summary.maxWindKmh} km/h ತಲುಪಬಹುದು. ಅಡಿಕೆ ಮರಗಳು, ಕರಿಮೆಣಸು ಆಧಾರ ಕಂಬಗಳು ಮತ್ತು ನೆರಳು ಮರದ ಕೊಂಬೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.`
        : `Forecast wind speeds reach ${summary.maxWindKmh} km/h. Inspect Arecanut palms, pepper standards, and shade-tree limbs.`,
    });
  }

  if (riskAlerts.length === 0) {
    riskAlerts.push({
      level: 'low',
      title: isKn ? 'ಸ್ಥಿರ ಕೃಷಿ ಹವಾಮಾನ ಅವಧಿ' : 'Stable Agronomic Weather Window',
      detail: isKn
        ? '5 ದಿನಗಳ ಹವಾಮಾನ ಮುನ್ಸೂಚನೆಯಲ್ಲಿ ತೀವ್ರ ತಾಪಮಾನ, ಗಾಳಿ ಅಥವಾ ಭಾರೀ ಮಳೆಯ ಎಚ್ಚರಿಕೆಗಳಿಲ್ಲ.'
        : 'No extreme temperature, wind, or flood alerts detected across the 5-day forecast window.',
    });
  }

  let moistureAndSoilSummary = isKn
    ? 'ಮಳೆ ಮತ್ತು ಆರ್ದ್ರತೆಯ ಅಳತೆಗಳು ಲಭ್ಯವಿಲ್ಲದ ಕಾರಣ ಮೇಲ್ಮೈ ತೇವಾಂಶವನ್ನು ಸಂಪೂರ್ಣವಾಗಿ ಅಂದಾಜಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
    : 'Weather-derived surface moisture cannot be fully estimated because rainfall and humidity metrics were unavailable from the weather provider.';
  if (isNum(summary.rainfall5DayMm) && isNum(summary.effectiveHumidityPercent)) {
    if (summary.rainfall5DayMm >= 40 && summary.effectiveHumidityPercent >= 80) {
      moistureAndSoilSummary = isKn
        ? `ಹವಾಮಾನ ಆಧಾರಿತ ಅಂದಾಜಿನ ಪ್ರಕಾರ ಮೇಲ್ಮೈ ಮಣ್ಣಿನಲ್ಲಿ ಹೆಚ್ಚಿನ ತೇವಾಂಶ ಉಳಿದಿದೆ (${summary.rainfall5DayMm} mm 5-ದಿನದ ಮಳೆ, ${summary.effectiveHumidityPercent}% ಆರ್ದ್ರತೆ). ಹೆಚ್ಚುವರಿ ನೀರಾವರಿ ತಪ್ಪಿಸಿ ಮತ್ತು ಬಸಿಗಾಲುವೆ ಸರಿಪಡಿಸಿ.`
        : `Weather-derived estimate indicates high topsoil moisture retention and low evaporation (${summary.rainfall5DayMm} mm 5-day rain, ${summary.effectiveHumidityPercent}% humidity). Avoid over-irrigating and verify drainage flow.`;
    } else if (summary.rainfall5DayMm >= 10 || summary.effectiveHumidityPercent >= 65) {
      moistureAndSoilSummary = isKn
        ? `ಹವಾಮಾನ ಆಧಾರಿತ ಅಂದಾಜಿನ ಪ್ರಕಾರ ಮಧ್ಯಮ ಮಟ್ಟದ ಮಣ್ಣಿನ ತೇವಾಂಶ ಲಭ್ಯವಿದೆ (${summary.rainfall5DayMm} mm 5-ದಿನದ ಮಳೆ, ${summary.effectiveHumidityPercent}% ಆರ್ದ್ರತೆ). ಸಾವಯವ ಮಲ್ಚಿಂಗ್ ತೇವಾಂಶವನ್ನು ಸಮತೋಲನದಲ್ಲಿಡಲು ಸಹಾಯ ಮಾಡುತ್ತದೆ.`
        : `Weather-derived estimate indicates moderate surface moisture availability (${summary.rainfall5DayMm} mm 5-day rain, ${summary.effectiveHumidityPercent}% humidity). Organic mulch helps stabilize moisture evenly.`;
    } else {
      moistureAndSoilSummary = isKn
        ? `ಹವಾಮಾನ ಆಧಾರಿತ ಅಂದಾಜಿನ ಪ್ರಕಾರ ಮೇಲ್ಮೈ ಮಣ್ಣು ಒಣಗುತ್ತಿದೆ (${summary.rainfall5DayMm} mm 5-ದಿನದ ಮಳೆ, ${summary.effectiveHumidityPercent}% ಆರ್ದ್ರತೆ). ಬೇರಿನ ತೇವಾಂಶ ಗಮನಿಸಿ ಹಗುರ ನೀರಾವರಿ ನೀಡಿ.`
        : `Weather-derived estimate indicates drying topsoil conditions (${summary.rainfall5DayMm} mm 5-day rain, ${summary.effectiveHumidityPercent}% humidity). Monitor root-zone moisture closely and irrigate gently.`;
    }
  } else if (isNum(summary.effectiveHumidityPercent)) {
    moistureAndSoilSummary = isKn
      ? `ಹವಾಮಾನ ಆಧಾರಿತ ಆರ್ದ್ರತೆ ${summary.effectiveHumidityPercent}% ಇದೆ (ಮಳೆ ವಿವರ ಲಭ್ಯವಿಲ್ಲ). ನೀರಾವರಿ ನೀಡುವ ಮೊದಲು ತೋಟದ ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸಿ.`
      : `Weather-derived humidity stands at ${summary.effectiveHumidityPercent}% (rainfall total unavailable). Check field topsoil before scheduling irrigation.`;
  }

  const drainageAndIrrigationOutlook =
    isNum(summary.rainfall5DayMm) && summary.rainfall5DayMm >= 50
      ? isKn
        ? `ಮುಂದಿನ ${summary.rainfall5DayMm} mm ಮಳೆಯ ಮುನ್ಸೂಚನೆಯ ಕಾರಣ ನಿಯಮಿತ ನೀರಾವರಿಯನ್ನು ನಿಲ್ಲಿಸಿ ಮತ್ತು ತೋಟದ ಬಸಿಗಾಲುವೆಗಳನ್ನು ಸ್ವಚ್ಛಗೊಳಿಸಿ.`
        : `Hold regular irrigation and clear estate/bed drainage channels ahead of ${summary.rainfall5DayMm} mm forecast rain.`
      : isNum(summary.rainfall5DayMm) && summary.rainfall5DayMm >= 10
        ? isKn
          ? `ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ನಿರೀಕ್ಷಿತ ${summary.rainfall5DayMm} mm ನೈಸರ್ಗಿಕ ಮಳೆಯು ಮಲ್ಚಿಂಗ್ ಮಾಡಿದ ತೋಟಗಳ ಬಹುತೇಕ ನೀರಿನ ಅಗತ್ಯವನ್ನು ಪೂರೈಸುತ್ತದೆ.`
          : `Natural rainfall (${summary.rainfall5DayMm} mm over 5 days) should meet most baseline crop water needs on well-mulched plots.`
        : isKn
          ? 'ಮುಂದಿನ 5 ದಿನಗಳಲ್ಲಿ ಕಡಿಮೆ ಮಳೆ ನಿರೀಕ್ಷೆಯಿರುವುದರಿಂದ ಬೆಳಿಗ್ಗೆ ಅಥವಾ ಸಂಜೆ ವೇಳೆ ಹನಿ/ಪಾತಿ ನೀರಾವರಿ ಯೋಜಿಸಿ.'
          : 'Limited rainfall expected over the next 5 days; schedule targeted drip or basin irrigation early in the morning or evening.';

  const pestAndDiseaseWeatherRisk =
    isNum(summary.effectiveHumidityPercent) && summary.effectiveHumidityPercent >= 85
      ? isKn
        ? `ಶಿಲೀಂಧ್ರ ರೋಗ ಹರಡುವ ಸಾಧ್ಯತೆ ಹೆಚ್ಚಿದೆ (${summary.effectiveHumidityPercent}% ಆರ್ದ್ರತೆ${isNum(summary.rainfall5DayMm) ? `, ${summary.rainfall5DayMm} mm 5-ದಿನದ ಮಳೆ` : ''}). ಕೆಳಗಿನ ಎಲೆಗಳು ಮತ್ತು ಕಾಯಿಗಳನ್ನು ಆರಂಭಿಕ ಕೊಳೆ ಅಥವಾ ಚುಕ್ಕೆಗಳಿಗಾಗಿ ಪರಿಶೀಲಿಸಿ.`
        : `Elevated fungal pressure (${summary.effectiveHumidityPercent}% humidity${isNum(summary.rainfall5DayMm) ? `, ${summary.rainfall5DayMm} mm 5-day rainfall` : ''}). Inspect lower foliage and fruits for early lesions or rot.`
      : isKn
        ? 'ಪ್ರಸ್ತುತ ಆರ್ದ್ರತೆ ಮತ್ತು ತಾಪಮಾನದ ಆಧಾರದಲ್ಲಿ ಶಿಲೀಂಧ್ರ ಹರಡುವಿಕೆ ಕಡಿಮೆಯಿಂದ ಮಧ್ಯಮ ಮಟ್ಟದಲ್ಲಿದೆ; ನಿಯಮಿತ ತೋಟದ ಪರಿಶೀಲನೆ ಮುಂದುವರಿಸಿ.'
        : 'Moderate-to-low fungal spread conditions based on retrieved humidity and temperature levels; continue periodic crop scouting.';

  const dryWindows = summary.forecast.filter(
    (d) => (d.rainProbabilityPercent === null || d.rainProbabilityPercent < 40) &&
      (d.rainfallMm === null || d.rainfallMm < 2)
  );
  const fieldworkAdvisory =
    dryWindows.length > 0
      ? isKn
        ? `${dryWindows.slice(0, 2).map((d) => d.date).join(' ಮತ್ತು ')} ರ ಆಸುಪಾಸಿನಲ್ಲಿ ಮಳೆ ಸಾಧ್ಯತೆ ಕಡಿಮೆಯಿರುವುದರಿಂದ ತೋಟದ ಕೆಲಸ ಮತ್ತು ಸಿಂಪಡಣೆಗೆ ಉತ್ತಮ ಒಣ ಸಮಯವಿದೆ.`
        : `Better dry fieldwork/spraying windows appear around ${dryWindows
            .slice(0, 2)
            .map((d) => d.date)
            .join(' and ')} when rain probability is lower.`
      : isKn
        ? '5 ದಿನಗಳಲ್ಲೂ ಮಳೆ ಸಾಧ್ಯತೆ ಹೆಚ್ಚು ಇರುವುದರಿಂದ ಸಿಂಪಡಣೆಗೆ ಅವಕಾಶ ಕಡಿಮೆ; ಬಸಿಗಾಲುವೆ ಸ್ವಚ್ಛತೆಗೆ ಆದ್ಯತೆ ನೀಡಿ.'
        : 'Frequent rain chances across the 5-day window limit foliar spraying windows; prioritize drainage checks and rain-fast organic practices.';

  const tempPhrase = isNum(summary.currentTempC)
    ? isKn
      ? `ಪ್ರಸ್ತುತ ${summary.currentTempC}°C ತಾಪಮಾನ`
      : `${summary.currentTempC}°C currently`
    : isKn
      ? 'ತಾಪಮಾನ ಲಭ್ಯವಿಲ್ಲ'
      : 'temperature unavailable';
  const humPhrase = isNum(summary.effectiveHumidityPercent)
    ? isKn
      ? `${summary.effectiveHumidityPercent}% ಆರ್ದ್ರತೆ`
      : `${summary.effectiveHumidityPercent}% humidity`
    : isKn
      ? 'ಆರ್ದ್ರತೆ ಲಭ್ಯವಿಲ್ಲ'
      : 'humidity unavailable';
  const rainPhrase = isNum(summary.rainfall5DayMm)
    ? isKn
      ? `5 ದಿನಗಳಲ್ಲಿ ${summary.rainfall5DayMm} mm ಮಳೆ ಮುನ್ಸೂಚನೆ`
      : `${summary.rainfall5DayMm} mm 5-day rain forecast`
    : isKn
      ? '5 ದಿನಗಳ ಮಳೆ ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ'
      : '5-day rainfall unavailable';

  return {
    summary: isKn
      ? `ಪಡೆದ ಹವಾಮಾನದ ಪ್ರಕಾರ ${tempPhrase}, ${humPhrase}, ಮತ್ತು ${rainPhrase} ಕಂಡುಬಂದಿದೆ. ಕೆಳಗಿನ ಬೆಳೆ ಅಂಕಗಳು 5 ದಿನಗಳ ಹವಾಮಾನ ಸೂಕ್ತತೆಯನ್ನು ತೋರಿಸುತ್ತವೆ.`
      : `Retrieved conditions show ${tempPhrase}, ${humPhrase}, and ${rainPhrase}. Crop scores below reflect weather suitability over the current 5-day horizon.`,
    moistureAndSoilSummary,
    drainageAndIrrigationOutlook,
    pestAndDiseaseWeatherRisk,
    fieldworkAdvisory,
    riskAlerts,
    suitabilityScopeNotice: isKn
      ? 'ಹವಾಮಾನ ಸೂಕ್ತತೆ ಅಂಕಗಳು ಮತ್ತು ತೇವಾಂಶ ಸಲಹೆಗಳು ನೇರ ಹವಾಮಾನ ಹಾಗೂ 5 ದಿನಗಳ ಮುನ್ಸೂಚನೆಯ ಅಳತೆಗಳನ್ನು ಆಧರಿಸಿವೆ — ಇವು ಮಣ್ಣಿನ ಸೆನ್ಸರ್‌ಗಳಲ್ಲ ಮತ್ತು ಮಣ್ಣಿನ pH, ಎತ್ತರ, ಬಸಿಗಾಲುವೆ ಅಥವಾ ನೆರಳಿನ ಪ್ರಮಾಣದ ಬದಲಿಯಲ್ಲ.'
      : 'Weather suitability scores and moisture insights are derived strictly from live weather and 5-day forecast measurements — not physical soil sensors — and do not replace soil pH, elevation, drainage, or shade-cover assessments.',
  };
};

/**
 * Weather Intelligence Agent:
 * Computes deterministic, transparent crop suitability scores and actionable insights
 * strictly for Coffee, Black Pepper, Ginger, Cardamom, and Arecanut using real weather data.
 */
export const runWeatherIntelligenceAgent = async (payload) => {
  const language = normalizeLanguage(payload?.language);
  const { current, forecast, location, targetCrops } =
    validateWeatherIntelligenceInput(payload);

  const forecastMins = forecast.map((d) => d.tempMinC).filter(isNum);
  const forecastMaxs = forecast.map((d) => d.tempMaxC).filter(isNum);
  const forecastAvgs = forecast
    .map((d) => (isNum(d.tempMinC) && isNum(d.tempMaxC) ? (d.tempMinC + d.tempMaxC) / 2 : null))
    .filter(isNum);
  const forecastWinds = forecast.map((d) => d.windSpeedMaxKmh).filter(isNum);
  const forecastRainProbs = forecast.map((d) => d.rainProbabilityPercent).filter(isNum);

  const summary = {
    location,
    forecast,
    currentTempC: isNum(current.temperatureC) ? current.temperatureC : null,
    avgForecastTempC: round1(avgNums(forecastAvgs)),
    forecastTempMinC: forecastMins.length > 0 ? Math.min(...forecastMins) : null,
    forecastTempMaxC: forecastMaxs.length > 0 ? Math.max(...forecastMaxs) : null,
    effectiveHumidityPercent: isNum(current.humidityPercent)
      ? current.humidityPercent
      : round1(avgNums(forecast.map((d) => d.humidityAvgPercent))) !== null
        ? Math.round(avgNums(forecast.map((d) => d.humidityAvgPercent)))
        : null,
    rainfall5DayMm: sumNums(forecast.map((d) => d.rainfallMm)),
    maxRainProbabilityPercent:
      forecastRainProbs.length > 0 ? Math.max(...forecastRainProbs) : null,
    currentWindKmh: isNum(current.windSpeedKmh) ? current.windSpeedKmh : null,
    maxWindKmh: forecastWinds.length > 0 ? Math.max(...forecastWinds) : null,
  };

  const cropRecommendations = targetCrops
    .map((crop) => evaluateCropSuitability(crop, summary, language))
    .sort((a, b) => b.suitabilityScore - a.suitabilityScore);

  const weatherInsights = buildOverallWeatherInsights(summary, language);

  return validateWeatherIntelligenceOutput({
    agent: 'WEATHER_INTELLIGENCE_AGENT',
    evaluationMode: 'DETERMINISTIC_AGRONOMIC_MODEL',
    generatedAt: new Date().toISOString(),
    cropRecommendations,
    weatherInsights,
  });
};
