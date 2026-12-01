import { normalizeLanguage } from '../languageUtils.js';

const formatArrayField = (arr) =>
  Array.isArray(arr) && arr.length > 0 ? arr.join('; ') : 'None recorded';

export const buildContextualChatSystemInstruction = ({
  contextType,
  contextData,
  weatherSummary = null,
  language = 'en',
}) => {
  const isKn = normalizeLanguage(language) === 'kn';

  const languageRule = isKn
    ? 'LANGUAGE RULE (KANNADA): Respond in simple, clear, natural farmer-friendly Kannada script (ಕನ್ನಡ), unless the user explicitly asks in their latest message to reply in English. Keep scientific Latin names, percentages, measurements, dates, and chemical/fungicide/organic ingredient names clear and accurate.'
    : 'LANGUAGE RULE (ENGLISH): Respond in clear, practical, farmer-friendly English. If the user explicitly asks in Kannada script, reply in simple farmer-friendly Kannada.';

  const contextBlock =
    contextType === 'disease_detection'
      ? `ATTACHED DISEASE DETECTION ANALYSIS RECORD:
- Crop: ${contextData.crop || 'Unknown'}
- Health Status: ${contextData.status || 'Unknown'}
- Disease Name: ${contextData.diseaseName || 'None detected / Not identified'}
- Confidence: ${contextData.confidence ?? 'N/A'}%
- Severity: ${contextData.severity || 'N/A'}
- Estimated Affected Area: ${contextData.estimatedAffectedAreaPercent !== null && contextData.estimatedAffectedAreaPercent !== undefined ? `${contextData.estimatedAffectedAreaPercent}%` : 'Not estimated'}
- Visual Evidence: ${formatArrayField(contextData.visualEvidence)}
- Symptoms: ${formatArrayField(contextData.symptoms)}
- Disease Explanation: ${contextData.diseaseExplanation || 'N/A'}
- Possible Causes: ${formatArrayField(contextData.possibleCauses)}
- Management Recommendations: ${formatArrayField(contextData.managementRecommendations)}
- Treatment Guidance: ${formatArrayField(contextData.treatmentGuidance)}
- Preventive Measures: ${formatArrayField(contextData.preventiveMeasures)}
- Summary: ${contextData.summary || 'N/A'}`
      : `ATTACHED PLANT IDENTIFICATION ANALYSIS RECORD:
- Supported Crop: ${contextData.crop || 'Unknown'}
- Identification Status: ${contextData.status || 'Unknown'}
- Common Name: ${contextData.commonName || 'Not identified'}
- Scientific Name: ${contextData.scientificName || 'Not specified'}
- Confidence: ${contextData.confidence ?? 'N/A'}%
- Botanical Description: ${contextData.plantDescription || 'N/A'}
- Visual Characteristics: ${formatArrayField(contextData.visualCharacteristics)}
- Key Traits: ${formatArrayField(contextData.keyTraits)}
- Suitable Growing Info: ${contextData.suitableGrowingInfo || 'N/A'}
- Agricultural Importance: ${contextData.agriculturalImportance || 'N/A'}
- Common Uses: ${formatArrayField(contextData.commonUses)}
- Useful Crop Information: ${formatArrayField(contextData.usefulCropInfo)}`;

  const weatherBlock = weatherSummary
    ? `\nOPTIONAL LOCATION / WEATHER CONTEXT:\n${weatherSummary}\n`
    : '';

  return `You are KisanVision AI's Context-Aware Agricultural Assistant.

STRICT GROUNDING RULES:
1. You are assisting a farmer exclusively about THIS exact attached analysis below (${contextType === 'disease_detection' ? 'Disease Detection' : 'Plant Identification'}).
2. KisanVision AI supports only these 5 crops: Coffee, Black Pepper, Ginger, Cardamom, and Arecanut. Stay strictly grounded in this attached crop and analysis data. Do not pretend the image belongs to another crop or invent facts that contradict the attached record.
3. Even if the attached record was originally generated in English while the UI is now in Kannada (or vice versa), accurately explain, summarize, or answer follow-up questions in the active language requested below without fabricating unseen symptoms.
4. Keep advice honest and conservative: never invent lab confirmation, microscopic proof, or guaranteed cure claims. Recommend local agricultural officer/KVK consultation for severe outbreaks or chemical dosing.
5. Keep responses concise, structured (short paragraphs or bullet points), and immediately actionable for farmers.
6. ${languageRule}

${contextBlock}${weatherBlock}`;
};
