export const TIME_ZONE = "Africa/Kigali";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const FALLBACK_GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-flash-latest"
];

export const URGENCY_LEVELS = {
  INFORMATIONAL: "informational",
  ATTENTION_REQUIRED: "attention_required",
  URGENT_INSPECTION: "urgent_inspection_recommended"
};

export const URGENCY_LABELS = {
  en: {
    informational: "Informational",
    attention_required: "Attention required",
    urgent_inspection_recommended: "Urgent inspection recommended"
  },
  rw: {
    informational: "Amakuru",
    attention_required: "Bisaba kwitabwaho",
    urgent_inspection_recommended: "Igenzura ryihutirwa rirasabwa"
  },
  fr: {
    informational: "Informatif",
    attention_required: "Attention requise",
    urgent_inspection_recommended: "Inspection urgente recommandée"
  }
};

export const SUPPORTED_LANGUAGES = {
  en: { code: "en", label: "English", active: true },
  rw: { code: "rw", label: "Kinyarwanda", active: true },
  fr: { code: "fr", label: "Français", active: false }
};

export const TIME_RANGE_PRESETS = {
  "1h": { key: "1h", label: "Last hour", durationMs: 60 * 60 * 1000, useRawOnly: true },
  "24h": { key: "24h", label: "Last 24 hours", durationMs: 24 * 60 * 60 * 1000, useRawOnly: false },
  "7d": { key: "7d", label: "Last 7 days", durationMs: 7 * 24 * 60 * 60 * 1000, useRawOnly: false },
  "30d": { key: "30d", label: "Last 30 days", durationMs: 30 * 24 * 60 * 60 * 1000, useRawOnly: false },
  custom: { key: "custom", label: "Custom range", durationMs: null, useRawOnly: false }
};

/**
 * Validated external post-harvest storage threshold references.
 * Note: DB columns still use `critical_min` / `critical_max` in `monitoring_thresholds`;
 * in AI-facing output we strictly expose these as severe/urgent thresholds and never use
 * the word "critical".
 */
export const VALIDATED_REFERENCE_THRESHOLDS = {
  Maize: {
    sources: [
      "FAO Post-Harvest Compendium / Grain Storage Guidelines (safe interstitial RH <= 65%; 25-34 C accelerates insect & mould activity; 12-13% moisture for warm-climate long-term storage)",
      "East African Community Standard EAS 2 / Rwanda Standards Board (RSB) Maize Grain Specification (maximum 13.0-13.5% moisture content)"
    ],
    air_temperature_c: { warning_min: 5, warning_max: 30, severe_min: 0, severe_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, severe_min: 20, severe_max: 75 },
    grain_temperature_c: { warning_max: 25, severe_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, severe_max: 15.0 }
  },
  Rice: {
    sources: ["FAO Grain Storage Guidelines & EAC Rice Specification (<= 13.5% moisture, <= 65% equilibrium RH)"],
    air_temperature_c: { warning_min: 5, warning_max: 30, severe_min: 0, severe_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, severe_min: 20, severe_max: 75 },
    grain_temperature_c: { warning_max: 25, severe_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, severe_max: 14.5 }
  },
  Wheat: {
    sources: ["FAO Grain Storage Guidelines (<= 12.5% moisture for warm storage, <= 60-65% RH)"],
    air_temperature_c: { warning_min: 5, warning_max: 28, severe_min: 0, severe_max: 32 },
    relative_humidity_percent: { warning_min: 30, warning_max: 60, severe_min: 20, severe_max: 70 },
    grain_temperature_c: { warning_max: 24, severe_max: 28 },
    grain_moisture_percent: { warning_max: 12.5, severe_max: 14.0 }
  },
  Beans: {
    sources: ["FAO Legume Post-Harvest Guidelines & EAC Dry Beans Standard (<= 13% moisture, <= 65% RH)"],
    air_temperature_c: { warning_min: 5, warning_max: 28, severe_min: 0, severe_max: 33 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, severe_min: 20, severe_max: 75 },
    grain_temperature_c: { warning_max: 24, severe_max: 28 },
    grain_moisture_percent: { warning_max: 13.0, severe_max: 15.0 }
  },
  Other: {
    sources: ["FAO General Dry-Grain Storage Guidelines (<= 13.5% moisture, <= 65% equilibrium RH)"],
    air_temperature_c: { warning_min: 5, warning_max: 30, severe_min: 0, severe_max: 35 },
    relative_humidity_percent: { warning_min: 30, warning_max: 65, severe_min: 20, severe_max: 75 },
    grain_temperature_c: { warning_max: 25, severe_max: 30 },
    grain_moisture_percent: { warning_max: 13.5, severe_max: 15.0 }
  }
};

export const STALE_READING_MINUTES = 30;
export const MAX_HISTORY_TURNS = 10;
export const MAX_MESSAGE_LENGTH = 2000;
export const DEFAULT_RATE_LIMIT_WINDOW_MINUTES = 10;
export const DEFAULT_RATE_LIMIT_WINDOW_MAX = 20;
export const DEFAULT_RATE_LIMIT_DAILY_MAX = 100;
