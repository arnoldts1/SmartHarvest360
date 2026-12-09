import {
  DEFAULT_RATE_LIMIT_DAILY_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_MINUTES,
  MAX_HISTORY_TURNS,
  MAX_MESSAGE_LENGTH,
  URGENCY_LEVELS
} from "./constants.js";
import {
  analyzeFacilityPortfolio,
  buildDeterministicRecommendations,
  resolveTimeRange
} from "./analyzer.js";
import { evaluatePriceRecommendation } from "./priceAdvisor.js";
import {
  buildContextDossier,
  buildGeminiContents,
  buildSystemInstruction,
  classifyIntent,
  normalizeLanguage
} from "./prompts.js";
import {
  GeminiApiError,
  generateGeminiContent,
  streamGeminiContent
} from "./gemini.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function buildCorsHeaders(requestOrigin, allowedOriginsEnv) {
  const allowed = String(allowedOriginsEnv ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = "*";
  if (allowed.length > 0) {
    allowOrigin = requestOrigin && allowed.includes(requestOrigin) ? requestOrigin : allowed[0];
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

function jsonResponse(body, status, corsHeaders, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders,
      ...extraHeaders
    }
  });
}

function makeTitleFromMessage(message) {
  const clean = String(message ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "New conversation";
  return clean.length > 58 ? `${clean.slice(0, 55)}...` : clean;
}

function validatePriceContext(raw) {
  if (!raw || typeof raw !== "object") return {};
  const result = {};
  if (raw.askingPriceRwf !== undefined && raw.askingPriceRwf !== null && raw.askingPriceRwf !== "") {
    const num = Number(raw.askingPriceRwf);
    if (!Number.isFinite(num) || num < 0 || num > 1000000) {
      throw new ValidationError("Asking price must be a non-negative number in RWF/kg.");
    }
    result.askingPriceRwf = num;
  }
  if (raw.observedMarketPriceRwf !== undefined && raw.observedMarketPriceRwf !== null && raw.observedMarketPriceRwf !== "") {
    const num = Number(raw.observedMarketPriceRwf);
    if (!Number.isFinite(num) || num < 0 || num > 1000000) {
      throw new ValidationError("Observed market price must be a non-negative number in RWF/kg.");
    }
    result.observedMarketPriceRwf = num;
  }
  if (raw.buyerDemandNote !== undefined && raw.buyerDemandNote !== null) {
    const note = String(raw.buyerDemandNote).trim();
    if (note.length > 500) {
      throw new ValidationError("Market or condition note cannot exceed 500 characters.");
    }
    if (note) result.buyerDemandNote = note;
  }
  return result;
}

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

async function safeQuery(promiseFn, fallbackValue = []) {
  try {
    const { data, error } = await promiseFn();
    if (error) return fallbackValue;
    return data ?? fallbackValue;
  } catch {
    return fallbackValue;
  }
}

function highestUrgency(batches = [], priceEvaluations = []) {
  const levels = [
    ...batches.map((b) => b.urgency),
    ...priceEvaluations.map((p) => p?.urgency)
  ].filter(Boolean);
  if (levels.includes(URGENCY_LEVELS.URGENT_INSPECTION)) return URGENCY_LEVELS.URGENT_INSPECTION;
  if (levels.includes(URGENCY_LEVELS.ATTENTION_REQUIRED)) return URGENCY_LEVELS.ATTENTION_REQUIRED;
  return URGENCY_LEVELS.INFORMATIONAL;
}

export function createAiHandler({
  createUserClient,
  createAdminClient = null,
  getEnv = () => ({}),
  fetchFn = fetch,
  nowFn = () => new Date()
}) {
  return async function handleRequest(request) {
    const env = getEnv() ?? {};
    const requestOrigin = request.headers.get("origin");
    const corsHeaders = buildCorsHeaders(requestOrigin, env.ALLOWED_ORIGINS);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405, corsHeaders);
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match || !match[1]) {
      return jsonResponse(
        { error: "Authentication required. Please sign in to use SmartHarvest AI.", code: "UNAUTHORIZED" },
        401,
        corsHeaders
      );
    }
    const accessToken = match[1].trim();

    let userClient;
    try {
      userClient = createUserClient(authHeader);
    } catch (err) {
      return jsonResponse(
        { error: err?.message ?? "Supabase configuration is missing on the server.", code: "SERVER_MISCONFIGURED" },
        503,
        corsHeaders
      );
    }

    const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
    const user = authData?.user ?? null;
    if (authError || !user) {
      return jsonResponse(
        { error: "Your session is invalid or expired. Please sign in again.", code: "UNAUTHORIZED" },
        401,
        corsHeaders
      );
    }

    const adminClient = createAdminClient ? createAdminClient() : null;
    const logClient = adminClient ?? userClient;

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body.", code: "INVALID_JSON" }, 400, corsHeaders);
    }

    const startTimeMs = Date.now();
    const now = nowFn();

    try {
      const message = typeof body?.message === "string" ? body.message.trim() : "";
      if (!message) {
        throw new ValidationError("Please enter a question or message.");
      }
      if (message.length > MAX_MESSAGE_LENGTH) {
        throw new ValidationError(`Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).`);
      }

      const conversationId = body?.conversationId ? String(body.conversationId).trim() : null;
      if (conversationId && !isUuid(conversationId)) {
        throw new ValidationError("Invalid conversation ID format.");
      }

      const requestedFacilityId = body?.facilityId ? String(body.facilityId).trim() : null;
      if (requestedFacilityId && !isUuid(requestedFacilityId)) {
        throw new ValidationError("Invalid facility ID format.");
      }

      const requestedBatchId = body?.batchId ? String(body.batchId).trim() : null;
      if (requestedBatchId && !isUuid(requestedBatchId)) {
        throw new ValidationError("Invalid batch ID format.");
      }

      const compareAllFacilities = Boolean(body?.compareAllFacilities);
      const generalOnly = Boolean(body?.generalOnly);
      const streamRequested = body?.stream !== false;
      const language = normalizeLanguage(body?.language, message);
      const priceContext = validatePriceContext(body?.priceContext);
      const timeRange = resolveTimeRange(body?.timeRange, message, now);
      if (timeRange.error) {
        throw new ValidationError(timeRange.error);
      }

      // Rate-limit check per user via ai_analysis_logs.
      const windowMinutes = Math.max(1, Number(env.AI_RATE_LIMIT_WINDOW_MINUTES ?? DEFAULT_RATE_LIMIT_WINDOW_MINUTES));
      const windowMax = Math.max(1, Number(env.AI_RATE_LIMIT_WINDOW_MAX ?? DEFAULT_RATE_LIMIT_WINDOW_MAX));
      const dailyMax = Math.max(1, Number(env.AI_RATE_LIMIT_DAILY_MAX ?? DEFAULT_RATE_LIMIT_DAILY_MAX));

      const windowCutoffIso = new Date(now.getTime() - windowMinutes * 60 * 1000).toISOString();
      const dayCutoffIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

      const recentLogs = await safeQuery(
        () =>
          logClient
            .from("ai_analysis_logs")
            .select("id,created_at,status")
            .eq("user_id", user.id)
            .gte("created_at", dayCutoffIso)
            .neq("status", "RATE_LIMITED"),
        []
      );

      const windowCount = recentLogs.filter((l) => Date.parse(l.created_at) >= Date.parse(windowCutoffIso)).length;
      if (windowCount >= windowMax || recentLogs.length >= dailyMax) {
        await safeQuery(
          () =>
            logClient.from("ai_analysis_logs").insert({
              user_id: user.id,
              conversation_id: conversationId,
              facility_id: requestedFacilityId,
              batch_id: requestedBatchId,
              intent: classifyIntent(message, priceContext),
              status: "RATE_LIMITED",
              error_code: "RATE_LIMIT_EXCEEDED"
            }),
          null
        );
        return jsonResponse(
          {
            error: `Too many AI requests. Limit is ${windowMax} per ${windowMinutes} minutes (${dailyMax}/day). Please wait before asking another question.`,
            code: "RATE_LIMITED"
          },
          429,
          corsHeaders,
          { "Retry-After": String(windowMinutes * 60) }
        );
      }

      // Validate existing conversation ownership (via user-scoped RLS client).
      let existingConversation = null;
      if (conversationId) {
        const { data: convRow, error: convErr } = await userClient
          .from("ai_conversations")
          .select("id,user_id,facility_id,batch_id,title,language")
          .eq("id", conversationId)
          .maybeSingle();

        if (convErr) {
          if (/relation .* does not exist|schema cache/i.test(convErr.message)) {
            return jsonResponse(
              {
                error: "AI tables are not yet installed in Supabase. Apply migration 20261207180000_ai_assistant.sql.",
                code: "MIGRATION_REQUIRED"
              },
              503,
              corsHeaders
            );
          }
          throw convErr;
        }
        if (!convRow || convRow.user_id !== user.id) {
          return jsonResponse(
            { error: "Conversation not found or access denied.", code: "FORBIDDEN" },
            403,
            corsHeaders
          );
        }
        existingConversation = convRow;
      }

      // Verify authorized facilities via user-scoped RLS client.
      const { data: authorizedFacilities, error: facErr } = await userClient
        .from("facilities")
        .select("id,name,location,description,timezone")
        .order("name");
      if (facErr) throw facErr;
      const facilitiesList = authorizedFacilities ?? [];

      if (requestedFacilityId && !generalOnly) {
        const isMember = facilitiesList.some((f) => f.id === requestedFacilityId);
        if (!isMember) {
          return jsonResponse(
            { error: "You are not authorized to access the requested facility.", code: "FORBIDDEN_FACILITY" },
            403,
            corsHeaders
          );
        }
      }

      // Verify batch authorization if batchId specified.
      let verifiedBatch = null;
      if (requestedBatchId && !generalOnly) {
        const { data: batchRow, error: batchErr } = await userClient
          .from("storage_batches")
          .select("*")
          .eq("id", requestedBatchId)
          .maybeSingle();
        if (batchErr) throw batchErr;
        if (!batchRow || !facilitiesList.some((f) => f.id === batchRow.facility_id)) {
          return jsonResponse(
            { error: "You are not authorized to access the requested storage batch.", code: "FORBIDDEN_BATCH" },
            403,
            corsHeaders
          );
        }
        if (requestedFacilityId && batchRow.facility_id !== requestedFacilityId) {
          return jsonResponse(
            { error: "The selected batch does not belong to the selected facility.", code: "INVALID_SCOPE" },
            400,
            corsHeaders
          );
        }
        verifiedBatch = batchRow;
      }

      // Determine facility IDs in scope for context retrieval.
      let scopeFacilityIds = [];
      let scopedFacilities = [];
      if (!generalOnly && facilitiesList.length > 0) {
        if (compareAllFacilities) {
          scopedFacilities = facilitiesList.slice(0, 10);
          scopeFacilityIds = scopedFacilities.map((f) => f.id);
        } else if (requestedFacilityId) {
          scopedFacilities = facilitiesList.filter((f) => f.id === requestedFacilityId);
          scopeFacilityIds = scopedFacilities.map((f) => f.id);
        } else if (verifiedBatch) {
          scopedFacilities = facilitiesList.filter((f) => f.id === verifiedBatch.facility_id);
          scopeFacilityIds = scopedFacilities.map((f) => f.id);
        } else {
          scopedFacilities = facilitiesList.slice(0, 10);
          scopeFacilityIds = scopedFacilities.map((f) => f.id);
        }
      }

      const intent = classifyIntent(message, priceContext);

      // Retrieve authorized domain data via userClient (RLS strictly enforced).
      let devices = [];
      let batches = [];
      let thresholds = [];
      let readings = [];
      let averages = [];
      let inspections = [];
      let notifications = [];
      let marketPriceRefs = [];

      if (scopeFacilityIds.length > 0) {
        const [devRows, batchRows, thresholdRows, avgRows, rawWindowRows, inspRows, notifRows] = await Promise.all([
          safeQuery(
            () =>
              userClient
                .from("devices")
                .select("id,device_id,facility_id,batch_id,device_name,device_type,sensor_type,firmware_version,is_active,device_status,last_seen_at,notes,created_at")
                .in("facility_id", scopeFacilityIds)
                .order("device_name"),
            []
          ),
          safeQuery(
            () =>
              userClient
                .from("storage_batches")
                .select("*")
                .in("facility_id", scopeFacilityIds)
                .order("created_at", { ascending: false }),
            []
          ),
          safeQuery(
            () =>
              userClient
                .from("monitoring_thresholds")
                .select("*")
                .in("facility_id", scopeFacilityIds),
            []
          ),
          timeRange.useAverages
            ? safeQuery(
                () =>
                  userClient
                    .from("storage_averages")
                    .select("id,device_id,facility_id,batch_id,period_type,period_start,period_end,reading_count,avg_air_temperature_c,min_air_temperature_c,max_air_temperature_c,avg_relative_humidity_percent,min_relative_humidity_percent,max_relative_humidity_percent,avg_grain_temperature_c,min_grain_temperature_c,max_grain_temperature_c,avg_grain_moisture_percent,min_grain_moisture_percent,max_grain_moisture_percent,air_temperature_sum,air_temperature_count,relative_humidity_sum,relative_humidity_count,grain_temperature_sum,grain_temperature_count,grain_moisture_sum,grain_moisture_count")
                    .in("facility_id", scopeFacilityIds)
                    .eq("period_type", timeRange.granularity)
                    .gte("period_start", timeRange.from)
                    .lt("period_start", timeRange.to)
                    .order("period_start", { ascending: true })
                    .limit(1000),
                []
              )
            : Promise.resolve([]),
          safeQuery(
            () =>
              userClient
                .from("storage_readings")
                .select("id,device_id,facility_id,batch_id,air_temperature_c,relative_humidity_percent,grain_temperature_c,grain_moisture_percent,wifi_rssi_dbm,sensor_status,device_status,measured_at")
                .in("facility_id", scopeFacilityIds)
                .gte("measured_at", timeRange.from)
                .lt("measured_at", timeRange.to)
                .order("measured_at", { ascending: false })
                .limit(1000),
            []
          ),
          safeQuery(
            () =>
              userClient
                .from("batch_inspections")
                .select("*")
                .in("facility_id", scopeFacilityIds)
                .order("inspected_at", { ascending: false })
                .limit(30),
            []
          ),
          safeQuery(
            () =>
              userClient
                .from("notifications")
                .select("id,facility_id,device_id,batch_id,category,severity,title,description,is_read,created_at")
                .in("facility_id", scopeFacilityIds)
                .order("created_at", { ascending: false })
                .limit(20),
            []
          )
        ]);

        devices = devRows;
        batches = batchRows;
        thresholds = thresholdRows;
        averages = avgRows;
        readings = rawWindowRows;
        inspections = inspRows;
        notifications = notifRows;

        // If no raw reading fell in the requested window, fetch latest reading per facility so staleness is visible.
        if (!readings.length) {
          readings = await safeQuery(
            () =>
              userClient
                .from("storage_readings")
                .select("id,device_id,facility_id,batch_id,air_temperature_c,relative_humidity_percent,grain_temperature_c,grain_moisture_percent,wifi_rssi_dbm,sensor_status,device_status,measured_at")
                .in("facility_id", scopeFacilityIds)
                .order("measured_at", { ascending: false })
                .limit(10),
            []
          );
        }

        if (intent === "price_advisory") {
          marketPriceRefs = await safeQuery(
            () =>
              userClient
                .from("market_price_references")
                .select("*")
                .order("observed_at", { ascending: false })
                .limit(20),
            []
          );
        }
      }

      const portfolio = analyzeFacilityPortfolio({
        facilities: scopedFacilities,
        batches,
        devices,
        readings,
        averages,
        thresholds,
        inspections,
        notifications,
        timeRange,
        now
      });

      const targetBatchSummaries = requestedBatchId
        ? portfolio.batches.filter((b) => b.batchId === requestedBatchId)
        : portfolio.batches.filter((b) => b.isActive).slice(0, 3);

      const priceEvaluations =
        intent === "price_advisory"
          ? targetBatchSummaries
              .map((b) =>
                evaluatePriceRecommendation({
                  batchSummary: b,
                  inspections: inspections.filter((i) => i.batch_id === b.batchId),
                  marketPriceRefs,
                  userPriceContext: priceContext,
                  userMessage: message
                })
              )
              .filter(Boolean)
          : [];

      const deterministicRecommendations = buildDeterministicRecommendations({
        portfolio,
        targetBatchId: requestedBatchId,
        priceEvaluations
      });

      const overallUrgency = highestUrgency(
        requestedBatchId ? targetBatchSummaries : portfolio.batches,
        priceEvaluations
      );

      // Ensure conversation exists (owned by authenticated user).
      let activeConversationId = existingConversation?.id ?? null;
      if (!activeConversationId) {
        const { data: createdConv, error: createConvErr } = await userClient
          .from("ai_conversations")
          .insert({
            user_id: user.id,
            facility_id: requestedFacilityId ?? (scopeFacilityIds.length === 1 ? scopeFacilityIds[0] : null),
            batch_id: requestedBatchId ?? null,
            title: makeTitleFromMessage(message),
            language
          })
          .select("id")
          .single();
        if (createConvErr) {
          if (/relation .* does not exist|schema cache/i.test(createConvErr.message)) {
            return jsonResponse(
              {
                error: "AI tables are not yet installed in Supabase. Apply migration 20261207180000_ai_assistant.sql.",
                code: "MIGRATION_REQUIRED"
              },
              503,
              corsHeaders
            );
          }
          throw createConvErr;
        }
        activeConversationId = createdConv.id;
      }

      // Fetch prior conversation turns BEFORE persisting current message.
      const historyMessages = existingConversation
        ? await safeQuery(
            () =>
              userClient
                .from("ai_messages")
                .select("role,content,created_at")
                .eq("conversation_id", activeConversationId)
                .in("role", ["user", "assistant"])
                .order("created_at", { ascending: false })
                .limit(MAX_HISTORY_TURNS),
            []
          )
        : [];
      const orderedHistory = [...historyMessages].reverse();

      // Persist user message.
      await userClient.from("ai_messages").insert({
        conversation_id: activeConversationId,
        user_id: user.id,
        role: "user",
        content: message,
        language,
        metadata: {
          facility_id: requestedFacilityId,
          batch_id: requestedBatchId,
          compare_all_facilities: compareAllFacilities,
          time_range: timeRange.key
        }
      });

      const dossier = buildContextDossier({
        portfolio,
        priceEvaluations,
        userPriceContext: priceContext,
        selectedFacilityId: requestedFacilityId,
        selectedBatchId: requestedBatchId,
        compareAllFacilities,
        intent
      });

      const systemInstruction = buildSystemInstruction({
        language,
        intent,
        hasPortfolioData: scopeFacilityIds.length > 0
      });

      const contents = buildGeminiContents({
        historyMessages: orderedHistory,
        userMessage: message,
        dossier
      });

      const contextSummary = {
        facilitiesAnalyzed: portfolio.facilities.length,
        batchesAnalyzed: portfolio.batches.length,
        devicesAnalyzed: devices.length,
        rawReadingsInWindow: readings.length,
        aggregateBucketsInWindow: averages.length,
        timeRangeKey: timeRange.key,
        timeRangeLabel: timeRange.label
      };

      const maxOutputTokens = Math.min(4096, Math.max(512, Number(env.GEMINI_MAX_OUTPUT_TOKENS ?? 2048)));

      const persistAssistantTurn = async (aiResult) => {
        const { data: savedMsg } = await userClient
          .from("ai_messages")
          .insert({
            conversation_id: activeConversationId,
            user_id: user.id,
            role: "assistant",
            content: aiResult.text,
            language,
            urgency: overallUrgency,
            metadata: {
              model: aiResult.model,
              intent,
              contextSummary,
              usage: aiResult.usage
            }
          })
          .select("id,created_at")
          .single();

        let savedRecommendations = [];
        const recsToSave =
          intent === "general_farming" && scopeFacilityIds.length === 0
            ? []
            : deterministicRecommendations.slice(0, 3);

        if (recsToSave.length > 0) {
          const rows = recsToSave.map((rec) => ({
            user_id: user.id,
            conversation_id: activeConversationId,
            message_id: savedMsg?.id ?? null,
            facility_id: rec.facility_id ?? null,
            batch_id: rec.batch_id ?? null,
            category: rec.category,
            urgency: rec.urgency,
            title: rec.title,
            content: `${rec.detected_summary} ${rec.why_it_matters}`.trim(),
            detected_summary: rec.detected_summary,
            why_it_matters: rec.why_it_matters,
            suggested_actions: rec.suggested_actions,
            missing_information: rec.missing_information,
            supporting_data: rec.supporting_data,
            status: "NEW"
          }));
          savedRecommendations = await safeQuery(
            () => userClient.from("ai_recommendations").insert(rows).select("*"),
            []
          );
        }

        await safeQuery(
          () =>
            logClient.from("ai_analysis_logs").insert({
              user_id: user.id,
              conversation_id: activeConversationId,
              facility_id: requestedFacilityId ?? (scopeFacilityIds.length === 1 ? scopeFacilityIds[0] : null),
              batch_id: requestedBatchId ?? null,
              intent,
              model: aiResult.model,
              time_range_key: timeRange.key,
              range_start: timeRange.from,
              range_end: timeRange.to,
              status: "SUCCESS",
              prompt_tokens: aiResult.usage?.promptTokens ?? null,
              completion_tokens: aiResult.usage?.completionTokens ?? null,
              latency_ms: Date.now() - startTimeMs,
              context_summary: contextSummary
            }),
          null
        );

        return { savedMsg, savedRecommendations };
      };

      if (streamRequested) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          async start(controller) {
            const sendEvent = (event, payload) => {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
            };
            try {
              sendEvent("meta", {
                conversationId: activeConversationId,
                language,
                intent,
                urgency: overallUrgency,
                timeRange: { key: timeRange.key, label: timeRange.label },
                contextSummary
              });

              const aiResult = await streamGeminiContent({
                apiKey: env.GEMINI_API_KEY,
                preferredModel: env.GEMINI_MODEL,
                systemInstruction,
                contents,
                maxOutputTokens,
                fetchFn,
                onDelta: (delta) => {
                  sendEvent("delta", { text: delta });
                }
              });

              const { savedMsg, savedRecommendations } = await persistAssistantTurn(aiResult);
              sendEvent("done", {
                conversationId: activeConversationId,
                messageId: savedMsg?.id ?? null,
                createdAt: savedMsg?.created_at ?? now.toISOString(),
                model: aiResult.model,
                urgency: overallUrgency,
                text: aiResult.text,
                recommendations: savedRecommendations,
                usage: aiResult.usage,
                contextSummary
              });
            } catch (err) {
              const code = err instanceof GeminiApiError ? err.code : "AI_STREAM_ERROR";
              const errorMessage =
                err instanceof GeminiApiError
                  ? err.message
                  : "SmartHarvest AI could not complete this response. Please try again.";
              await safeQuery(
                () =>
                  logClient.from("ai_analysis_logs").insert({
                    user_id: user.id,
                    conversation_id: activeConversationId,
                    facility_id: requestedFacilityId,
                    batch_id: requestedBatchId,
                    intent,
                    time_range_key: timeRange.key,
                    status: "ERROR",
                    error_code: code,
                    latency_ms: Date.now() - startTimeMs
                  }),
                null
              );
              sendEvent("error", { code, error: errorMessage });
            } finally {
              controller.close();
            }
          }
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            ...corsHeaders
          }
        });
      }

      // Non-streaming JSON mode.
      const aiResult = await generateGeminiContent({
        apiKey: env.GEMINI_API_KEY,
        preferredModel: env.GEMINI_MODEL,
        systemInstruction,
        contents,
        maxOutputTokens,
        fetchFn
      });

      const { savedMsg, savedRecommendations } = await persistAssistantTurn(aiResult);
      return jsonResponse(
        {
          conversationId: activeConversationId,
          message: {
            id: savedMsg?.id ?? null,
            role: "assistant",
            content: aiResult.text,
            language,
            urgency: overallUrgency,
            created_at: savedMsg?.created_at ?? now.toISOString(),
            metadata: { model: aiResult.model, intent, contextSummary, usage: aiResult.usage }
          },
          recommendations: savedRecommendations,
          model: aiResult.model,
          urgency: overallUrgency,
          contextSummary,
          usage: aiResult.usage
        },
        200,
        corsHeaders
      );
    } catch (error) {
      if (error instanceof ValidationError) {
        return jsonResponse({ error: error.message, code: "VALIDATION_ERROR" }, 400, corsHeaders);
      }
      if (error instanceof GeminiApiError) {
        await safeQuery(
          () =>
            logClient.from("ai_analysis_logs").insert({
              user_id: user.id,
              facility_id: body?.facilityId && isUuid(body.facilityId) ? body.facilityId : null,
              batch_id: body?.batchId && isUuid(body.batchId) ? body.batchId : null,
              intent: "unknown",
              status: "ERROR",
              error_code: error.code,
              latency_ms: Date.now() - startTimeMs
            }),
          null
        );
        return jsonResponse({ error: error.message, code: error.code }, error.status, corsHeaders);
      }

      console.error("SmartHarvest AI handler error:", error?.message ?? error);
      return jsonResponse(
        { error: "An unexpected server error occurred while running SmartHarvest AI.", code: "INTERNAL_ERROR" },
        500,
        corsHeaders
      );
    }
  };
}
