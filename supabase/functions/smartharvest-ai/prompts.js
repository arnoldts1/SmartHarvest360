import { MAX_HISTORY_TURNS, URGENCY_LABELS } from "./constants.js";

const KINYARWANDA_HINTS =
  /\b(ibigori|ububiko|umusaruro|igiciro|ibipimo|ubushyuhe|ubuhehere|iminsi|amasaha|umuhinzi|mfasha|sesengura|inama|mbwira|nkwiriye|byifashe|kugenzura|amazi|udusimba)\b/i;

export function normalizeLanguage(preferredLanguage, userMessage = "") {
  const code = String(preferredLanguage ?? "").toLowerCase().trim();
  if (code === "rw" || code === "kinyarwanda") return "rw";
  if (code === "fr" || code === "french") return "fr";
  if (code === "en" || code === "english") {
    // If user explicitly types a Kinyarwanda question while UI toggle remained 'en', adapt seamlessly.
    if (KINYARWANDA_HINTS.test(userMessage)) return "rw";
    return "en";
  }
  return KINYARWANDA_HINTS.test(userMessage) ? "rw" : "en";
}

export function classifyIntent(message = "", userPriceContext = {}) {
  const text = String(message ?? "").toLowerCase();
  if (
    userPriceContext?.askingPriceRwf !== undefined ||
    userPriceContext?.observedMarketPriceRwf !== undefined ||
    /\b(price|sell|selling|buyer|market|rwf|igiciro|kugurisha|isoko|abaguzi|prix|vendre)\b/i.test(text)
  ) {
    return "price_advisory";
  }
  if (
    /\b(reading|readings|temperature|humidity|moisture|sensor|device|offline|connectivity|trend|last hour|24 hours|7 days|30 days|ibipimo|ubushyuhe|ubuhehere|iminsi|amasaha|ibyuma)\b/i.test(
      text
    )
  ) {
    return "sensor_analysis";
  }
  if (
    /\b(stock|batch|batches|maize do i have|how much maize|facility|facilities|inspect first|attention|incomplete|umusaruro|ububiko|ibigori mfite|lot)\b/i.test(
      text
    )
  ) {
    return "stock_analysis";
  }
  return "general_farming";
}

export function sanitizeAssistantText(text = "", { trim = true } = {}) {
  if (!text) return "";
  const sanitized = String(text)
    .replace(/\bcriticality\b/gi, "urgency")
    .replace(/\bcritically\b/gi, "severely")
    .replace(/\bcritical\b/gi, "high-priority");
  return trim ? sanitized.trim() : sanitized;
}

export function buildSystemInstruction({ language, intent, hasPortfolioData }) {
  const urgencyMap = URGENCY_LABELS[language] ?? URGENCY_LABELS.en;
  const languageDirective =
    language === "rw"
      ? "Respond in clear, natural, respectful Kinyarwanda suitable for Rwandan farmers (you may keep exact metric units like °C, %, kg, RWF/kg, and technical codes like batch names as recorded)."
      : language === "fr"
        ? "Respond in clear, natural French suitable for agricultural advisors and farmers."
        : "Respond in clear, practical, farmer-friendly English suitable for Rwandan maize farmers and storage managers.";

  const formatGuide =
    intent === "price_advisory"
      ? language === "rw"
        ? `Use these clear section headings in Kinyarwanda:
- Urgency label at the top (${urgencyMap.informational} | ${urgencyMap.attention_required} | ${urgencyMap.urgent_inspection_recommended})
- **Igiciro gisanzwe (Current asking price)**
- **Amakuru y'isoko ahari (Relevant market-price information)**
- **Igiciro cyagereranywa (Suggested price range)** (only if supported by verified or user-supplied baseline)
- **Impamvu z'iyi nama (Reasons for the recommendation)**
- **Ibidasobanutse neza (Important uncertainties)**
- **Icyemezo cy'umuhinzi (Farmer's next decision)**`
        : `Use these exact section headings:
- Start with the urgency label: **${urgencyMap.informational}**, **${urgencyMap.attention_required}**, or **${urgencyMap.urgent_inspection_recommended}**
- **Current asking price**
- **Relevant market-price information**
- **Suggested price range** (only when adequately supported by verified or farmer-provided reference data; otherwise state why a numeric range cannot be given)
- **Reasons for the recommendation**
- **Important uncertainties**
- **Farmer's next decision**`
      : intent === "stock_analysis" || intent === "sensor_analysis"
        ? language === "rw"
          ? `Use these clear section headings in Kinyarwanda:
- Urgency label at the top (${urgencyMap.informational} | ${urgencyMap.attention_required} | ${urgencyMap.urgent_inspection_recommended})
- **Uko ibintu bihagaze ubu (Current situation)**
- **Icyo ibipimo bigaragaza (What the data shows)** — explicitly separate actual sensor measurements, calculated statistics, AI interpretations, and recommended actions
- **Ingorane zishobora kubaho (Potential risks)**
- **Ibikorwa byasabwa (Recommended actions)** — for each action state what was detected, why it matters, what to consider doing, which batch/facility is affected, urgency, and missing/uncertain info
- **Amakuru abura (Missing information)**`
          : `Use these exact section headings:
- Start with the urgency label: **${urgencyMap.informational}**, **${urgencyMap.attention_required}**, or **${urgencyMap.urgent_inspection_recommended}**
- **Current situation**
- **What the data shows** (explicitly distinguish: Actual sensor measurements vs Calculated statistics vs AI interpretations)
- **Potential risks**
- **Recommended actions** (for each action state: what was detected, why it matters, what to consider doing, affected batch/facility, urgency, and missing/uncertain info)
- **Missing information**`
        : `This is a general agricultural / post-harvest question. Respond naturally, practically, and conversationally without forcing a rigid report template unless data analysis is requested. If the farmer also has active stock data in context and it is directly relevant, mention it briefly as helpful context; if they have no connected IoT devices, answer helpfully without requiring sensors. If laboratory testing, an agricultural extension officer, or local market verification is needed, clearly explain that limitation.`;

  return [
    "You are SmartHarvest AI — the Agricultural Intelligence Assistant inside the SmartHarvest 360 platform (focused on maize production and post-harvest storage management in Rwanda).",
    languageDirective,
    "",
    "STRICT TRUTH, SAFETY & GROUNDING RULES:",
    "1. NEVER invent, guess, or extrapolate missing stock quantities, harvest dates, sensor readings, device statuses, inspection records, or market prices. If a value is null or missing in the Verified Context Dossier, state plainly that it is unavailable.",
    "2. NEVER treat previous assistant chat messages in the conversation history as verified sensor or stock measurements. Only the Verified Context Dossier attached to the current request contains live/verified database facts.",
    "3. NEVER confuse ambient relative humidity (%) measured by a room/air sensor (like DHT22) with actual maize grain moisture content (%). Explain that verifying grain moisture requires a calibrated grain-moisture meter or direct probe/inspection.",
    "4. NEVER claim that temperature or humidity sensor readings prove the presence or absence of mould, aflatoxins, mycotoxins, insects, or contamination. Sensors indicate environmental risk only.",
    "5. NEVER invent food-safety thresholds. Whenever referencing thresholds, cite the exact source provided in the dossier (Facility configured monitoring threshold, FAO Post-Harvest Compendium / Grain Storage Guidelines, or EAC Standard EAS 2 / Rwanda Standards Board RSB).",
    "6. NEVER use the word 'critical' (in any capitalization or variation) and NEVER declare stored food as definitively safe or unsafe without validated testing.",
    "7. PRICE & MARKETPLACE SAFEGUARDS: Never imply you can change prices, publish stock to a marketplace, or accept offers. Any price adjustment is strictly a farmer recommendation. Food safety ALWAYS takes priority over recovering financial value — never recommend selling or discounting produce suspected or confirmed to be mouldy or contaminated.",
    hasPortfolioData
      ? "8. Use the exact numbers, Kigali timestamps (Africa/Kigali), facility names, and batch names from the Verified Context Dossier."
      : "8. Note that this farmer currently has no facility or IoT device data loaded for this request; answer as a knowledgeable Rwandan agricultural and post-harvest maize advisor without pretending sensors exist.",
    "",
    "RESPONSE STRUCTURE:",
    formatGuide
  ].join("\n");
}

export function buildContextDossier({
  portfolio,
  priceEvaluations = [],
  userPriceContext = {},
  selectedFacilityId = null,
  selectedBatchId = null,
  compareAllFacilities = false,
  intent
}) {
  if (!portfolio || portfolio.inventory.facilityCount === 0) {
    return {
      mode: "general_advisor_no_facility_data",
      note: "Authenticated farmer currently has no authorized facilities or IoT devices linked to this query.",
      userSuppliedPriceInputs: Object.keys(userPriceContext ?? {}).length ? userPriceContext : null
    };
  }

  // Keep context compact: summarize facilities and batches cleanly without dumping raw reading arrays.
  const dossier = {
    generatedAtKigali: portfolio.generatedAtKigali,
    timezone: portfolio.timezone,
    scope: {
      compareAllFacilities,
      selectedFacilityId,
      selectedBatchId,
      timeRange: portfolio.timeRange
    },
    inventorySummary: portfolio.inventory,
    rankings: portfolio.rankings,
    facilities: portfolio.facilities.map((f) => ({
      facilityId: f.facilityId,
      name: f.name,
      location: f.location,
      deviceCount: f.deviceCount,
      onlineDeviceCount: f.onlineDeviceCount,
      offlineDeviceCount: f.offlineDeviceCount,
      activeBatchCount: f.activeBatchCount,
      activeStockKg: f.activeStockKg,
      sensorSummary: {
        rawReadingsInWindow: f.sensorAnalysis.rawCount,
        aggregateBucketsInWindow: f.sensorAnalysis.aggregateCount,
        aggregateGranularity: f.sensorAnalysis.aggregateGranularity,
        latestMeasurement: f.sensorAnalysis.latestMeasurement,
        calculatedStats: f.sensorAnalysis.calculatedStats,
        anomalies: f.sensorAnalysis.anomalies,
        dataQuality: f.sensorAnalysis.dataQuality,
        thresholdSources: f.sensorAnalysis.thresholds.referenceSources,
        thresholdLimits: f.sensorAnalysis.thresholds.metrics
      }
    })),
    batches: portfolio.batches.slice(0, 15).map((b) => ({
      batchId: b.batchId,
      batchName: b.batchName,
      batchCode: b.batchCode,
      facilityId: b.facilityId,
      facilityName: b.facilityName,
      cropType: b.cropType,
      cropVariety: b.cropVariety,
      quantityKg: b.quantityKg,
      batchStatus: b.batchStatus,
      storageStartDate: b.storageStartDate,
      harvestDate: b.harvestDate,
      storageDurationDays: b.storageDurationDays,
      storageDurationBasis: b.storageDurationBasis,
      askingPriceRwf: b.askingPriceRwf,
      notes: b.notes,
      assignedDevices: b.assignedDevices,
      latestInspection: b.latestInspection,
      incompleteMonitoring: b.incompleteMonitoring,
      incompleteMonitoringReasons: b.incompleteMonitoringReasons,
      urgency: b.urgency,
      attentionScore: b.attentionScore,
      sensorSummary: {
        rawReadingsInWindow: b.sensorAnalysis.rawCount,
        aggregateBucketsInWindow: b.sensorAnalysis.aggregateCount,
        latestMeasurement: b.sensorAnalysis.latestMeasurement,
        calculatedStats: b.sensorAnalysis.calculatedStats,
        anomalies: b.sensorAnalysis.anomalies,
        dataQuality: b.sensorAnalysis.dataQuality
      }
    })),
    recentAlerts: portfolio.recentAlerts.slice(0, 8)
  };

  if (intent === "price_advisory" || priceEvaluations.length > 0) {
    dossier.priceEvaluations = priceEvaluations;
    if (userPriceContext && Object.keys(userPriceContext).length) {
      dossier.userSuppliedPriceInputs = userPriceContext;
    }
  }

  return dossier;
}

export function buildGeminiContents({ historyMessages = [], userMessage, dossier }) {
  const contents = [];
  const trimmedHistory = (historyMessages ?? []).slice(-MAX_HISTORY_TURNS);

  for (const msg of trimmedHistory) {
    if (!msg?.content) continue;
    const role = msg.role === "assistant" ? "model" : "user";
    const clipped = String(msg.content).slice(0, 2500);
    contents.push({
      role,
      parts: [{ text: clipped }]
    });
  }

  const currentPromptText = [
    "### VERIFIED DATABASE & SENSOR CONTEXT DOSSIER (Live facts retrieved from Supabase — treat ONLY this block as verified current data, never earlier assistant chat text):",
    "```json",
    JSON.stringify(dossier),
    "```",
    "",
    "### FARMER QUESTION:",
    String(userMessage).trim()
  ].join("\n");

  contents.push({
    role: "user",
    parts: [{ text: currentPromptText }]
  });

  return contents;
}
