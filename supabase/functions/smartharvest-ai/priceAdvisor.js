import { URGENCY_LEVELS } from "./constants.js";

const CONTAMINATION_PATTERNS =
  /\b(mould|mold|aflatoxin|mycotoxin|rotten|rot|contaminated|contamination|spoilage|spoiled|fungal|fungus|musty|sour smell|foul smell|caking|weevil outbreak|ikigage|uruhumbu|ubukoko|wangiritse)\b/i;

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const roundPrice = (value) => (value === null || value === undefined ? null : Math.round(Number(value)));

export function detectFoodSafetyConcern({ batchSummary, inspections = [], userMessage = "", userPriceContext = {} }) {
  const texts = [
    batchSummary?.notes,
    batchSummary?.latestInspection?.note,
    ...inspections.slice(0, 5).map((i) => i.note),
    userMessage,
    userPriceContext?.buyerDemandNote
  ]
    .filter(Boolean)
    .join(" ");

  if (CONTAMINATION_PATTERNS.test(texts)) {
    return {
      flagged: true,
      reason:
        "Notes, inspection records, or the conversation mention potential spoilage, visible mould, odour, or contamination risk."
    };
  }
  const latestMoisture =
    toNumber(batchSummary?.latestInspection?.grainMoisturePercent) ??
    toNumber(batchSummary?.sensorAnalysis?.latestMeasurement?.grainMoisturePercent) ??
    toNumber(inspections?.[0]?.grain_moisture_percent);
  if (latestMoisture !== null && latestMoisture > 16.5) {
    return {
      flagged: true,
      reason: `Recorded grain moisture (${latestMoisture}%) significantly exceeds EAC EAS 2 / RSB safe storage limits (13.5%), creating elevated mould/mycotoxin risk that must be inspected before any sale decision.`
    };
  }
  return { flagged: false, reason: null };
}

export function matchMarketPriceReferences(batchSummary, marketPriceRefs = []) {
  if (!Array.isArray(marketPriceRefs) || !marketPriceRefs.length) return null;
  const crop = String(batchSummary?.cropType ?? "Maize").toLowerCase();
  const location = String(batchSummary?.facilityLocation ?? "").toLowerCase();

  const cropMatches = marketPriceRefs.filter((row) => String(row.crop_type ?? "").toLowerCase() === crop);
  if (!cropMatches.length) return null;

  const sorted = [...cropMatches].sort((a, b) => {
    const aLocScore =
      location && ((a.district && location.includes(a.district.toLowerCase())) || (a.region && location.includes(a.region.toLowerCase()))) ? 2 : 0;
    const bLocScore =
      location && ((b.district && location.includes(b.district.toLowerCase())) || (b.region && location.includes(b.region.toLowerCase()))) ? 2 : 0;
    const aVer = a.is_verified ? 1 : 0;
    const bVer = b.is_verified ? 1 : 0;
    if (bLocScore !== aLocScore) return bLocScore - aLocScore;
    if (bVer !== aVer) return bVer - aVer;
    return Date.parse(b.observed_at || b.created_at || 0) - Date.parse(a.observed_at || a.created_at || 0);
  });

  const best = sorted[0];
  return {
    id: best.id,
    cropType: best.crop_type,
    region: best.region ?? null,
    district: best.district ?? null,
    marketName: best.market_name ?? null,
    currency: best.currency ?? "RWF",
    priceMinPerKg: toNumber(best.price_min_per_kg),
    priceMaxPerKg: toNumber(best.price_max_per_kg),
    priceAvgPerKg: toNumber(best.price_avg_per_kg),
    source: best.source,
    isVerified: Boolean(best.is_verified),
    observedAt: best.observed_at ?? null
  };
}

export function evaluatePriceRecommendation({
  batchSummary,
  inspections = [],
  marketPriceRefs = [],
  userPriceContext = {},
  userMessage = ""
}) {
  if (!batchSummary) return null;

  const foodSafety = detectFoodSafetyConcern({ batchSummary, inspections, userMessage, userPriceContext });
  const askingPrice = toNumber(userPriceContext?.askingPriceRwf) ?? toNumber(batchSummary.askingPriceRwf);
  const askingPriceSource =
    toNumber(userPriceContext?.askingPriceRwf) !== null
      ? "farmer_supplied_in_chat"
      : toNumber(batchSummary.askingPriceRwf) !== null
        ? "batch_record"
        : "unavailable";

  const matchedMarketRef = matchMarketPriceReferences(batchSummary, marketPriceRefs);
  const userObservedMarketPrice = toNumber(userPriceContext?.observedMarketPriceRwf);

  const longStorage = batchSummary.storageDurationDays !== null && batchSummary.storageDurationDays >= 60;
  const extendedStorage = batchSummary.storageDurationDays !== null && batchSummary.storageDurationDays >= 90;
  const unfavourableTrend =
    batchSummary.sensorAnalysis.calculatedStats.environmentDirection === "becoming_less_favourable" ||
    batchSummary.sensorAnalysis.anomalies.prolongedUnfavourable ||
    batchSummary.urgency !== URGENCY_LEVELS.INFORMATIONAL;

  const uncertainties = [];
  if (!matchedMarketRef && userObservedMarketPrice === null) {
    uncertainties.push("Verified local market-price data is not currently available in SmartHarvest 360.");
  }
  if (askingPrice === null) {
    uncertainties.push("No current asking price per kg was found on the batch or provided in your message.");
  }
  if (!batchSummary.latestInspection && !batchSummary.sensorAnalysis.dataQuality.hasGrainMoisture) {
    uncertainties.push("Direct grain moisture and physical quality inspection records are missing.");
  }
  if (!userPriceContext?.buyerDemandNote) {
    uncertainties.push("Verified buyer demand volume for your district is unavailable.");
  }

  // Safeguard 1: Food safety overrides any price or sale optimization.
  if (foodSafety.flagged) {
    return {
      facilityId: batchSummary.facilityId,
      batchId: batchSummary.batchId,
      batchName: batchSummary.batchName,
      cropType: batchSummary.cropType,
      quantityKg: batchSummary.quantityKg,
      storageDurationDays: batchSummary.storageDurationDays,
      advisoryOnly: true,
      autoMutationAllowed: false,
      autoPublishAllowed: false,
      autoAcceptOfferAllowed: false,
      foodSafetyHold: true,
      foodSafetyReason: foodSafety.reason,
      urgency: URGENCY_LEVELS.URGENT_INSPECTION,
      recommendedAction: "HOLD_AND_INSPECT_FOOD_SAFETY",
      title: `Pause selling decisions & inspect food safety for ${batchSummary.batchName}`,
      currentAskingPriceRwf: askingPrice,
      askingPriceSource,
      verifiedMarketReference: matchedMarketRef,
      userObservedMarketPriceRwf: userObservedMarketPrice,
      indicativeRangeAvailable: false,
      suggestedRangeRwfPerKg: null,
      detectedSummary: foodSafety.reason,
      whyItMatters:
        "Food safety takes priority over recovering financial value. Selling contaminated or mould-affected maize can harm consumers and violate Rwanda Standards Board (RSB) / EAS 2 limits.",
      suggestedActions: [
        "Do NOT offer or discount this batch for sale until it is physically inspected.",
        "Consult an agricultural officer, Rwanda Agriculture Board (RAB) / RSB inspector, or accredited lab if mould or aflatoxin risk is suspected.",
        "Measure moisture and isolate any damaged bags from healthy stock."
      ],
      missingInformation: uncertainties,
      supportingData: {
        facility_id: batchSummary.facilityId,
        batch_id: batchSummary.batchId,
        food_safety_hold: true,
        storage_duration_days: batchSummary.storageDurationDays
      }
    };
  }

  // Determine market baseline ONLY from verified/farmer-supplied data (never invented).
  let baselineLow = null;
  let baselineHigh = null;
  let baselineSource = null;

  if (matchedMarketRef) {
    baselineLow = matchedMarketRef.priceMinPerKg;
    baselineHigh = matchedMarketRef.priceMaxPerKg;
    baselineSource = matchedMarketRef.isVerified
      ? `Verified market reference (${matchedMarketRef.source})`
      : `Unverified market reference (${matchedMarketRef.source})`;
  } else if (userObservedMarketPrice !== null) {
    baselineLow = roundPrice(userObservedMarketPrice * 0.95);
    baselineHigh = roundPrice(userObservedMarketPrice * 1.05);
    baselineSource = "Farmer-supplied observed local market price (estimate +/- 5%)";
  }

  let recommendedAction = "MAINTAIN_OR_MONITOR";
  let urgency = URGENCY_LEVELS.INFORMATIONAL;
  let title = `Maintain & monitor pricing posture for ${batchSummary.batchName}`;
  let detectedSummary = `Batch ${batchSummary.batchName} (${batchSummary.quantityKg ?? "unknown"} kg ${batchSummary.cropType})`;

  if (unfavourableTrend || extendedStorage) {
    recommendedAction = "INSPECT_THEN_CONSIDER_PRICE_REVIEW";
    urgency = batchSummary.urgency === URGENCY_LEVELS.URGENT_INSPECTION
      ? URGENCY_LEVELS.URGENT_INSPECTION
      : URGENCY_LEVELS.ATTENTION_REQUIRED;
    title = `Inspect quality & review asking price for ${batchSummary.batchName}`;
    const factors = [];
    if (extendedStorage) factors.push(`stored for ${batchSummary.storageDurationDays} days`);
    else if (longStorage) factors.push(`stored for ${batchSummary.storageDurationDays} days`);
    if (unfavourableTrend) factors.push("storage sensors show unfavourable conditions or elevated attention score");
    detectedSummary = `${batchSummary.batchName} (${batchSummary.quantityKg ?? "unknown"} kg ${batchSummary.cropType}): ${factors.join(" and ")}.`;
  } else if (askingPrice !== null && baselineHigh !== null && askingPrice < baselineLow) {
    recommendedAction = "CONSIDER_HOLD_OR_MODEST_INCREASE";
    title = `Review asking price alignment for ${batchSummary.batchName}`;
    detectedSummary = `Storage conditions are currently stable and current asking price (${askingPrice} RWF/kg) is below the reference band (${baselineLow}-${baselineHigh} RWF/kg).`;
  } else {
    detectedSummary = `Storage conditions show no active deterioration indicators${batchSummary.storageDurationDays !== null ? ` after ${batchSummary.storageDurationDays} day(s) in storage` : ""}.`;
  }

  // Calculate an indicative range ONLY when baseline exists.
  let suggestedRangeRwfPerKg = null;
  if (baselineLow !== null && baselineHigh !== null) {
    if (recommendedAction === "INSPECT_THEN_CONSIDER_PRICE_REVIEW") {
      // Conservative 3-8% advisory range adjustment ONLY if confirmed suitable for sale after inspection.
      suggestedRangeRwfPerKg = {
        min: roundPrice(baselineLow * 0.92),
        max: roundPrice(baselineHigh * 0.97),
        currency: matchedMarketRef?.currency ?? "RWF",
        basis: `${baselineSource}; conservative advisory band if physical inspection confirms grade suitability`,
        isEstimate: true
      };
    } else {
      suggestedRangeRwfPerKg = {
        min: roundPrice(baselineLow),
        max: roundPrice(baselineHigh),
        currency: matchedMarketRef?.currency ?? "RWF",
        basis: baselineSource,
        isEstimate: !(matchedMarketRef?.isVerified)
      };
    }
  } else if (askingPrice !== null && recommendedAction === "INSPECT_THEN_CONSIDER_PRICE_REVIEW") {
    // Asking price only without verified market reference: show clearly as an unverified scenario estimate, NOT a market price.
    suggestedRangeRwfPerKg = {
      min: roundPrice(askingPrice * 0.92),
      max: roundPrice(askingPrice * 0.97),
      currency: "RWF",
      basis: "Scenario band relative to your current asking price only (no verified market price available; confirm quality first)",
      isEstimate: true
    };
  }

  const suggestedActions = [];
  if (recommendedAction === "INSPECT_THEN_CONSIDER_PRICE_REVIEW") {
    suggestedActions.push(
      "Inspect the batch physically and verify grain moisture with a calibrated meter before changing any price.",
      "If produce is confirmed suitable for sale, consider adjusting your asking price in the marketplace to attract buyers while conditions remain acceptable.",
      "Any price update or marketplace listing remains your manual decision."
    );
  } else if (recommendedAction === "CONSIDER_HOLD_OR_MODEST_INCREASE") {
    suggestedActions.push(
      "Verify local buyer demand in your district before raising your asking price.",
      "Continue routine monitoring so quality stays within EAC EAS 2 / RSB standards."
    );
  } else {
    suggestedActions.push(
      "Keep monitoring temperature, relative humidity, and periodic grain moisture checks.",
      "Verify current local market prices before adjusting your asking price."
    );
  }

  return {
    facilityId: batchSummary.facilityId,
    batchId: batchSummary.batchId,
    batchName: batchSummary.batchName,
    cropType: batchSummary.cropType,
    quantityKg: batchSummary.quantityKg,
    storageDurationDays: batchSummary.storageDurationDays,
    advisoryOnly: true,
    autoMutationAllowed: false,
    autoPublishAllowed: false,
    autoAcceptOfferAllowed: false,
    foodSafetyHold: false,
    foodSafetyReason: null,
    urgency,
    recommendedAction,
    title,
    currentAskingPriceRwf: askingPrice,
    askingPriceSource,
    verifiedMarketReference: matchedMarketRef,
    userObservedMarketPriceRwf: userObservedMarketPrice,
    indicativeRangeAvailable: suggestedRangeRwfPerKg !== null,
    suggestedRangeRwfPerKg,
    detectedSummary,
    whyItMatters:
      recommendedAction === "INSPECT_THEN_CONSIDER_PRICE_REVIEW"
        ? "Extended storage or unfavourable storage trends increase deterioration risk over time; checking quality first prevents unsafe sales while helping you decide whether to adjust pricing."
        : "Aligning pricing decisions with verified stock quality and real market references protects farm income without compromising food safety.",
    suggestedActions,
    missingInformation: uncertainties,
    supportingData: {
      facility_id: batchSummary.facilityId,
      batch_id: batchSummary.batchId,
      quantity_kg: batchSummary.quantityKg,
      storage_duration_days: batchSummary.storageDurationDays,
      urgency: batchSummary.urgency,
      asking_price_rwf: askingPrice,
      asking_price_source: askingPriceSource,
      market_reference_id: matchedMarketRef?.id ?? null,
      market_reference_verified: matchedMarketRef?.isVerified ?? false,
      user_observed_market_price_rwf: userObservedMarketPrice
    }
  };
}
