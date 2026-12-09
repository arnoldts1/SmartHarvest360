import { DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODELS } from "./constants.js";
import { sanitizeAssistantText } from "./prompts.js";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiApiError extends Error {
  constructor(code, message, status = 502, retryable = false) {
    super(message);
    this.name = "GeminiApiError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export function buildModelOrder(preferredModel) {
  const cleanPreferred = String(preferredModel ?? "").trim().replace(/^models\//, "");
  const list = cleanPreferred ? [cleanPreferred, ...FALLBACK_GEMINI_MODELS] : [DEFAULT_GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS];
  return [...new Set(list.filter(Boolean))];
}

function classifyHttpError(status, bodyText) {
  let upstreamMessage = "";
  try {
    const parsed = JSON.parse(bodyText);
    upstreamMessage = parsed?.error?.message ?? "";
  } catch {
    upstreamMessage = bodyText?.slice(0, 200) ?? "";
  }

  if (status === 400) {
    return new GeminiApiError("AI_BAD_REQUEST", upstreamMessage || "Invalid request sent to Gemini API.", 502, false);
  }
  if (status === 401 || status === 403) {
    return new GeminiApiError(
      "AI_AUTH_ERROR",
      "The Gemini API credentials were rejected by Google AI. Verify GEMINI_API_KEY on the server.",
      502,
      false
    );
  }
  if (status === 404) {
    return new GeminiApiError(
      "MODEL_UNAVAILABLE",
      `Requested Gemini model is unavailable (${upstreamMessage || "404"}).`,
      502,
      true
    );
  }
  if (status === 429) {
    return new GeminiApiError(
      "UPSTREAM_RATE_LIMIT",
      "The AI service is currently busy (rate limit reached). Please wait a moment and try again.",
      429,
      true
    );
  }
  if (status >= 500) {
    return new GeminiApiError(
      "AI_UPSTREAM_ERROR",
      "The AI service encountered a temporary upstream error. Please try again shortly.",
      502,
      true
    );
  }
  return new GeminiApiError("AI_UPSTREAM_ERROR", upstreamMessage || `Gemini API returned HTTP ${status}.`, 502, false);
}

function extractCandidateText(payload) {
  const candidates = payload?.candidates;
  if (!Array.isArray(candidates) || !candidates.length) {
    const blockReason = payload?.promptFeedback?.blockReason;
    if (blockReason) {
      throw new GeminiApiError(
        "SAFETY_BLOCKED",
        "The request could not be answered due to safety filtering. Please rephrase your agricultural question.",
        422,
        false
      );
    }
    return "";
  }
  const candidate = candidates[0];
  if (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "RECITATION") {
    throw new GeminiApiError(
      "SAFETY_BLOCKED",
      "The AI response was filtered by safety safeguards. Please ask a focused storage or farming question.",
      422,
      false
    );
  }
  const parts = candidate?.content?.parts ?? [];
  return parts.map((p) => p?.text ?? "").join("");
}

function buildRequestBody({ systemInstruction, contents, maxOutputTokens = 2048 }) {
  return {
    system_instruction: {
      parts: [{ text: systemInstruction }]
    },
    contents,
    generationConfig: {
      maxOutputTokens
    }
  };
}

export async function generateGeminiContent({
  apiKey,
  preferredModel,
  systemInstruction,
  contents,
  maxOutputTokens = 2048,
  timeoutMs = 45000,
  fetchFn = fetch
}) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new GeminiApiError(
      "API_KEY_MISSING",
      "SmartHarvest AI is not configured yet: GEMINI_API_KEY is missing from server secrets.",
      503,
      false
    );
  }

  const models = buildModelOrder(preferredModel);
  const body = JSON.stringify(buildRequestBody({ systemInstruction, contents, maxOutputTokens }));
  let lastError = null;

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": String(apiKey).trim()
        },
        body,
        signal: controller.signal
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        const err = classifyHttpError(response.status, text);
        lastError = err;
        if (err.code === "MODEL_UNAVAILABLE" || err.status >= 500) {
          continue;
        }
        throw err;
      }

      const payload = await response.json();
      const rawText = extractCandidateText(payload);
      const cleanText = sanitizeAssistantText(rawText);
      if (!cleanText) {
        throw new GeminiApiError("EMPTY_RESPONSE", "The AI model returned an empty response. Please try again.", 502, true);
      }

      return {
        model,
        text: cleanText,
        usage: {
          promptTokens: payload?.usageMetadata?.promptTokenCount ?? null,
          completionTokens: payload?.usageMetadata?.candidatesTokenCount ?? null
        }
      };
    } catch (error) {
      if (error instanceof GeminiApiError) {
        lastError = error;
        if (!error.retryable) throw error;
        continue;
      }
      if (error?.name === "AbortError") {
        lastError = new GeminiApiError("AI_TIMEOUT", "The AI request timed out. Please try again.", 504, true);
        continue;
      }
      lastError = new GeminiApiError(
        "AI_NETWORK_ERROR",
        "Unable to reach the Gemini API due to a network error.",
        502,
        true
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new GeminiApiError("MODEL_UNAVAILABLE", "No configured Gemini model could respond.", 502, false);
}

export async function streamGeminiContent({
  apiKey,
  preferredModel,
  systemInstruction,
  contents,
  maxOutputTokens = 2048,
  timeoutMs = 55000,
  fetchFn = fetch,
  onDelta
}) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new GeminiApiError(
      "API_KEY_MISSING",
      "SmartHarvest AI is not configured yet: GEMINI_API_KEY is missing from server secrets.",
      503,
      false
    );
  }

  const models = buildModelOrder(preferredModel);
  const body = JSON.stringify(buildRequestBody({ systemInstruction, contents, maxOutputTokens }));
  let lastError = null;

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const response = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": String(apiKey).trim()
        },
        body,
        signal: controller.signal
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        const err = classifyHttpError(response.status, text);
        lastError = err;
        if (err.code === "MODEL_UNAVAILABLE" || err.status >= 500) {
          continue;
        }
        throw err;
      }

      if (!response.body) {
        // Fallback if runtime returns non-stream body.
        const payload = await response.json();
        const text = sanitizeAssistantText(extractCandidateText(payload));
        if (text && onDelta) onDelta(text);
        return {
          model,
          text,
          usage: {
            promptTokens: payload?.usageMetadata?.promptTokenCount ?? null,
            completionTokens: payload?.usageMetadata?.candidatesTokenCount ?? null
          }
        };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let pendingTail = "";
      let fullText = "";
      let usage = { promptTokens: null, completionTokens: null };

      // Hold back the final trailing word token so split-chunk "crit"+"ical" is sanitized cleanly.
      const flushSafeChunk = (incoming, finalFlush = false) => {
        const combined = pendingTail + incoming;
        if (finalFlush) {
          pendingTail = "";
          const cleaned = sanitizeAssistantText(combined, { trim: false });
          if (cleaned) {
            fullText += cleaned;
            if (onDelta) onDelta(cleaned);
          }
          return;
        }
        const match = /([A-Za-z]{1,12})$/.exec(combined);
        const holdLen = match ? match[1].length : 0;
        const emitPart = holdLen ? combined.slice(0, -holdLen) : combined;
        pendingTail = holdLen ? combined.slice(-holdLen) : "";
        if (emitPart) {
          const cleaned = sanitizeAssistantText(emitPart, { trim: false });
          if (cleaned) {
            fullText += cleaned;
            if (onDelta) onDelta(cleaned);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;
          let parsed;
          try {
            parsed = JSON.parse(jsonStr);
          } catch {
            continue;
          }
          if (parsed?.usageMetadata) {
            usage = {
              promptTokens: parsed.usageMetadata.promptTokenCount ?? usage.promptTokens,
              completionTokens: parsed.usageMetadata.candidatesTokenCount ?? usage.completionTokens
            };
          }
          const deltaRaw = extractCandidateText(parsed);
          if (deltaRaw) {
            flushSafeChunk(deltaRaw, false);
          }
        }
      }
      flushSafeChunk("", true);

      const finalSafeText = sanitizeAssistantText(fullText);
      if (!finalSafeText) {
        throw new GeminiApiError("EMPTY_RESPONSE", "The AI model returned an empty stream. Please try again.", 502, true);
      }

      return {
        model,
        text: finalSafeText,
        usage
      };
    } catch (error) {
      if (error instanceof GeminiApiError) {
        lastError = error;
        if (!error.retryable) throw error;
        continue;
      }
      if (error?.name === "AbortError") {
        lastError = new GeminiApiError("AI_TIMEOUT", "The AI stream timed out. Please try again.", 504, true);
        continue;
      }
      lastError = new GeminiApiError(
        "AI_NETWORK_ERROR",
        "Unable to reach the Gemini API due to a network error.",
        502,
        true
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new GeminiApiError("MODEL_UNAVAILABLE", "No configured Gemini model could respond.", 502, false);
}
