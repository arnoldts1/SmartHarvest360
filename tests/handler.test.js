import test from "node:test";
import assert from "node:assert/strict";
import { createAiHandler } from "../supabase/functions/smartharvest-ai/handler.js";

function createMockSupabase({
  user = { id: "user-1", email: "farmer@example.com" },
  authError = null,
  tables = {},
  onInsert = null
} = {}) {
  const inserted = [];

  class QueryBuilder {
    constructor(tableName) {
      this.tableName = tableName;
      this.filters = [];
      this.op = "select";
      this.payload = null;
      this.maxRows = null;
      this.singleMode = null;
    }
    select() {
      return this;
    }
    insert(payload) {
      this.op = "insert";
      this.payload = payload;
      return this;
    }
    update(payload) {
      this.op = "update";
      this.payload = payload;
      return this;
    }
    eq(col, val) {
      this.filters.push((row) => row[col] === val);
      return this;
    }
    neq(col, val) {
      this.filters.push((row) => row[col] !== val);
      return this;
    }
    in(col, vals) {
      this.filters.push((row) => vals.includes(row[col]));
      return this;
    }
    gte(col, val) {
      this.filters.push((row) => Date.parse(row[col]) >= Date.parse(val));
      return this;
    }
    lt(col, val) {
      this.filters.push((row) => Date.parse(row[col]) < Date.parse(val));
      return this;
    }
    order() {
      return this;
    }
    limit(n) {
      this.maxRows = n;
      return this;
    }
    maybeSingle() {
      this.singleMode = "maybe";
      return this.execute();
    }
    single() {
      this.singleMode = "single";
      return this.execute();
    }
    then(resolve, reject) {
      return this.execute().then(resolve, reject);
    }
    async execute() {
      if (this.op === "insert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        const saved = rows.map((r, i) => ({
          id: r.id ?? `${this.tableName}-${inserted.length + i + 1}`,
          created_at: r.created_at ?? "2026-12-07T12:00:00.000Z",
          ...r
        }));
        inserted.push({ table: this.tableName, rows: saved });
        if (!tables[this.tableName]) tables[this.tableName] = [];
        tables[this.tableName].push(...saved);
        onInsert?.(this.tableName, saved);
        if (this.singleMode) {
          return { data: saved[0] ?? null, error: null };
        }
        return { data: saved, error: null };
      }

      const source = tables[this.tableName] ?? [];
      let rows = source.filter((row) => this.filters.every((fn) => fn(row)));
      if (this.maxRows !== null) rows = rows.slice(0, this.maxRows);

      if (this.singleMode === "maybe") {
        return { data: rows[0] ?? null, error: null };
      }
      if (this.singleMode === "single") {
        return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: "Not found" } };
      }
      return { data: rows, error: null };
    }
  }

  return {
    inserted,
    auth: {
      async getUser(token) {
        if (authError || !token || token === "bad-token") {
          return { data: { user: null }, error: authError ?? { message: "Invalid JWT" } };
        }
        return { data: { user }, error: null };
      }
    },
    from(tableName) {
      return new QueryBuilder(tableName);
    }
  };
}

function makeReq(body, { token = "valid-jwt", method = "POST" } = {}) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return new Request("https://example.supabase.co/functions/v1/smartharvest-ai", {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body) : undefined
  });
}

test("handler rejects unauthenticated and invalid-JWT requests with 401", async () => {
  const db = createMockSupabase();
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "test-key" })
  });

  const resNoAuth = await handler(makeReq({ message: "Hello" }, { token: null }));
  assert.equal(resNoAuth.status, 401);

  const resBadAuth = await handler(makeReq({ message: "Hello" }, { token: "bad-token" }));
  assert.equal(resBadAuth.status, 401);
});

test("handler blocks unauthorized access to another farmer's facility, batch, or conversation", async () => {
  const db = createMockSupabase({
    user: { id: "user-1" },
    tables: {
      facilities: [{ id: "11111111-1111-4111-8111-111111111111", name: "User 1 Store" }],
      storage_batches: [{ id: "22222222-2222-4222-8222-222222222222", facility_id: "99999999-9999-4999-8999-999999999999", batch_name: "Other Lot" }],
      ai_conversations: [{ id: "33333333-3333-4333-8333-333333333333", user_id: "user-2", title: "Secret chat" }]
    }
  });
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "test-key" })
  });

  const facRes = await handler(
    makeReq({ message: "Check store", facilityId: "99999999-9999-4999-8999-999999999999", stream: false })
  );
  assert.equal(facRes.status, 403);

  const batchRes = await handler(
    makeReq({ message: "Check batch", batchId: "22222222-2222-4222-8222-222222222222", stream: false })
  );
  assert.equal(batchRes.status, 403);

  const convRes = await handler(
    makeReq({ message: "Continue", conversationId: "33333333-3333-4333-8333-333333333333", stream: false })
  );
  assert.equal(convRes.status, 403);
});

test("handler enforces rate limiting and request validation", async () => {
  const recentLogs = Array.from({ length: 20 }, (_, i) => ({
    id: `log-${i}`,
    user_id: "user-1",
    status: "SUCCESS",
    created_at: "2026-12-07T11:55:00.000Z"
  }));
  const db = createMockSupabase({
    tables: { ai_analysis_logs: recentLogs }
  });
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "test-key", AI_RATE_LIMIT_WINDOW_MAX: "20" }),
    nowFn: () => new Date("2026-12-07T12:00:00.000Z")
  });

  const resEmpty = await handler(makeReq({ message: "   ", stream: false }));
  assert.equal(resEmpty.status, 400);

  const resRate = await handler(makeReq({ message: "How much maize do I have?", stream: false }));
  assert.equal(resRate.status, 429);
  assert.ok(resRate.headers.get("Retry-After"));
});

test("handler handles missing GEMINI_API_KEY, Gemini API auth failure, upstream 429, and model fallback", async () => {
  const db = createMockSupabase({
    tables: {
      facilities: [{ id: "11111111-1111-4111-8111-111111111111", name: "Kigali Store", location: "Gasabo" }]
    }
  });

  // 1. Missing API key
  const noKeyHandler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "" })
  });
  const resMissing = await noKeyHandler(makeReq({ message: "How can I store maize?", stream: false }));
  assert.equal(resMissing.status, 503);

  // 2. Upstream 403 auth error
  const badKeyHandler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "invalid" }),
    fetchFn: async () => new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 403 })
  });
  const resAuthErr = await badKeyHandler(makeReq({ message: "How can I store maize?", stream: false }));
  assert.equal(resAuthErr.status, 502);

  // 3. Model 404 fallback to gemini-3.8-flash succeeds and sends x-goog-api-key header
  const calledUrls = [];
  const calledHeaders = [];
  const fallbackHandler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "secret-gemini-key", GEMINI_MODEL: "gemini-4-hydrogen" }),
    fetchFn: async (url, init) => {
      calledUrls.push(url);
      calledHeaders.push(init.headers);
      if (url.includes("gemini-4-hydrogen")) {
        return new Response(JSON.stringify({ error: { message: "Model not found" } }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Informational: Keep maize dry at or below 13.5% moisture (EAC EAS 2)." }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 40 }
        }),
        { status: 200 }
      );
    }
  });

  const resFallback = await fallbackHandler(makeReq({ message: "How can I store maize?", stream: false }));
  assert.equal(resFallback.status, 200);
  const json = await resFallback.json();
  assert.equal(json.model, "gemini-3.8-flash");
  assert.equal(calledHeaders[0]["x-goog-api-key"], "secret-gemini-key");
  assert.ok(!calledUrls[0].includes("secret-gemini-key"));
});

test("handler supports farmers with no IoT devices, Kinyarwanda, SSE streaming, and sanitizes prohibited wording", async () => {
  const db = createMockSupabase({
    tables: {
      facilities: [],
      storage_batches: [],
      devices: []
    }
  });

  let capturedPayload = null;
  const encoder = new TextEncoder();
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "secret-key" }),
    fetchFn: async (_url, init) => {
      capturedPayload = JSON.parse(init.body);
      const sseBody = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Amakuru: Kubika ibigori bisaba ko byuma neza, ni crit"}]}}]}\n\n')
          );
          controller.enqueue(
            encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"ical ko ubugenzuzi bukorwa kandi ntugire 13.5% urenga."}]}}],"usageMetadata":{"promptTokenCount":50,"candidatesTokenCount":25}}\n\n')
          );
          controller.close();
        }
      });
      return new Response(sseBody, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
  });

  const res = await handler(
    makeReq({
      message: "Nakora iki kugira ngo mbike ibigori neza nta byuma bya IoT mfite?",
      language: "rw",
      stream: true
    })
  );
  assert.equal(res.status, 200);
  assert.ok(res.headers.get("content-type").includes("text/event-stream"));

  const rawStream = await res.text();
  assert.ok(rawStream.includes("event: meta"));
  assert.ok(rawStream.includes("event: delta"));
  assert.ok(rawStream.includes("event: done"));
  // Verify split-token "crit"+"ical" was sanitized before reaching client or DB.
  assert.equal(/\bcritical\b/i.test(rawStream), false);
  assert.ok(capturedPayload.system_instruction.parts[0].text.includes("Kinyarwanda"));

  const savedMsgs = db.inserted.filter((x) => x.table === "ai_messages").flatMap((x) => x.rows);
  assert.equal(savedMsgs.length, 2);
  assert.equal(savedMsgs[0].role, "user");
  assert.equal(savedMsgs[1].role, "assistant");
  assert.equal(/\bcritical\b/i.test(savedMsgs[1].content), false);
});

test("handler persists conversation history and includes prior turns safely without treating them as verified sensor data", async () => {
  const convId = "44444444-4444-4444-8444-444444444444";
  const facId = "11111111-1111-4111-8111-111111111111";
  const db = createMockSupabase({
    tables: {
      facilities: [{ id: facId, name: "Huye Store", location: "Huye" }],
      storage_batches: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          facility_id: facId,
          batch_name: "Huye Maize 1",
          crop_type: "Maize",
          quantity_kg: 1200,
          storage_start_date: "2026-11-01",
          batch_status: "ACTIVE"
        }
      ],
      ai_conversations: [{ id: convId, user_id: "user-1", facility_id: facId, title: "Stock check", language: "en" }],
      ai_messages: [
        { id: "m1", conversation_id: convId, user_id: "user-1", role: "user", content: "How much maize do I have?" },
        { id: "m2", conversation_id: convId, user_id: "user-1", role: "assistant", content: "You have 1,200 kg in Huye Maize 1." }
      ]
    }
  });

  let capturedPayload = null;
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "secret-key" }),
    fetchFn: async (_url, init) => {
      capturedPayload = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Attention required: Huye Maize 1 has 1,200 kg and needs direct grain moisture checks." }] } }]
        }),
        { status: 200 }
      );
    }
  });

  const res = await handler(
    makeReq({
      conversationId: convId,
      facilityId: facId,
      message: "What actions should I take to protect it?",
      stream: false
    })
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.conversationId, convId);
  assert.ok(data.recommendations.length > 0);
  // History turns (2) + current prompt turn (1)
  assert.equal(capturedPayload.contents.length, 3);
  assert.ok(capturedPayload.system_instruction.parts[0].text.includes("NEVER treat previous assistant chat messages"));
});

test("handler supports multi-facility comparison, custom date ranges, incomplete readings, price advisory, and network failures", async () => {
  const fac1 = "11111111-1111-4111-8111-111111111111";
  const fac2 = "22222222-2222-4222-8222-222222222222";
  const db = createMockSupabase({
    tables: {
      facilities: [
        { id: fac1, name: "Kigali Store", location: "Gasabo" },
        { id: fac2, name: "Musanze Store", location: "Musanze" }
      ],
      storage_batches: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          facility_id: fac1,
          batch_name: "Lot Kigali",
          crop_type: "Maize",
          quantity_kg: 500,
          storage_start_date: "2026-08-01",
          batch_status: "ACTIVE"
        },
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          facility_id: fac2,
          batch_name: "Lot Musanze",
          crop_type: "Maize",
          quantity_kg: 800,
          storage_start_date: "2026-11-20",
          batch_status: "ACTIVE"
        }
      ],
      devices: [
        {
          id: "d1",
          device_id: "esp-kigali",
          facility_id: fac1,
          batch_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          device_name: "Kigali Node",
          device_status: "OFFLINE",
          is_active: true,
          last_seen_at: "2026-12-06T08:00:00.000Z"
        }
      ],
      storage_readings: [
        {
          id: "r1",
          device_id: "esp-kigali",
          facility_id: fac1,
          batch_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          air_temperature_c: 29.8,
          relative_humidity_percent: 71.0,
          grain_temperature_c: null,
          grain_moisture_percent: null,
          sensor_status: "OK",
          measured_at: "2026-12-06T08:00:00.000Z"
        }
      ]
    }
  });

  let capturedDossierText = "";
  const handler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "secret-key" }),
    nowFn: () => new Date("2026-12-07T12:00:00.000Z"),
    fetchFn: async (_url, init) => {
      const payload = JSON.parse(init.body);
      capturedDossierText = payload.contents[0].parts[0].text;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "Attention required: Inspect Lot Kigali before adjusting price; verified market prices are unavailable."
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
  });

  const res = await handler(
    makeReq({
      message: "Should I review my maize selling price and compare my two facilities?",
      compareAllFacilities: true,
      timeRange: { preset: "custom", from: "2026-12-01", to: "2026-12-07" },
      priceContext: { askingPriceRwf: 430 },
      stream: false
    })
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.contextSummary.facilitiesAnalyzed, 2);
  assert.equal(data.contextSummary.batchesAnalyzed, 2);
  assert.ok(capturedDossierText.includes("Kigali Store"));
  assert.ok(capturedDossierText.includes("Musanze Store"));
  assert.ok(capturedDossierText.includes("priceEvaluations"));
  assert.ok(capturedDossierText.includes('"indicativeRangeAvailable":true'));

  // Network failure test
  const netErrHandler = createAiHandler({
    createUserClient: () => db,
    getEnv: () => ({ GEMINI_API_KEY: "secret-key" }),
    fetchFn: async () => {
      throw new Error("ECONNRESET");
    }
  });
  const netRes = await netErrHandler(makeReq({ message: "Check stock", stream: false }));
  assert.equal(netRes.status, 502);
  const netJson = await netRes.json();
  assert.equal(netJson.code, "AI_NETWORK_ERROR");
});
