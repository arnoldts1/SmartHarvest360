import test from "node:test";
import assert from "node:assert/strict";
import { consumeAiSseStream, sendAssistantMessageWithClient } from "../src/services/aiClient.js";

test("consumeAiSseStream parses meta, delta, and done SSE events from Edge Function", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('event: meta\ndata: {"conversationId":"c-1","urgency":"attention_required"}\n\n'));
      controller.enqueue(encoder.encode('event: delta\ndata: {"text":"Current situation: "}\n\n'));
      controller.enqueue(encoder.encode('event: delta\ndata: {"text":"500 kg stored."}\n\n'));
      controller.enqueue(
        encoder.encode(
          'event: done\ndata: {"conversationId":"c-1","messageId":"m-1","text":"Current situation: 500 kg stored.","urgency":"attention_required"}\n\n'
        )
      );
      controller.close();
    }
  });

  const response = new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  let metaReceived = null;
  let deltas = "";
  const done = await consumeAiSseStream(response, {
    onMeta: (m) => {
      metaReceived = m;
    },
    onDelta: (d) => {
      deltas += d;
    }
  });

  assert.equal(metaReceived.conversationId, "c-1");
  assert.equal(deltas, "Current situation: 500 kg stored.");
  assert.equal(done.messageId, "m-1");
});

test("consumeAiSseStream surfaces SSE error events cleanly", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('event: error\ndata: {"code":"UPSTREAM_RATE_LIMIT","error":"Rate limit reached"}\n\n'));
      controller.close();
    }
  });

  const response = new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  await assert.rejects(() => consumeAiSseStream(response), (err) => {
    assert.equal(err.code, "UPSTREAM_RATE_LIMIT");
    assert.equal(err.message, "Rate limit reached");
    return true;
  });
});

test("sendAssistantMessageWithClient sends authenticated Bearer JWT and anon apikey to Edge Function only", async () => {
  let calledUrl = "";
  let calledHeaders = null;
  const result = await sendAssistantMessageWithClient({
    supabaseUrl: "https://proj.supabase.co",
    supabaseAnonKey: "public-anon-key",
    supabaseClient: {
      auth: {
        async getSession() {
          return { data: { session: { access_token: "user-jwt-123" } }, error: null };
        }
      }
    },
    fetchFn: async (url, init) => {
      calledUrl = url;
      calledHeaders = init.headers;
      return new Response(JSON.stringify({ conversationId: "c-2", text: "OK" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    },
    message: "Analyse my current stock",
    stream: false
  });

  assert.equal(calledUrl, "https://proj.supabase.co/functions/v1/smartharvest-ai");
  assert.equal(calledHeaders.Authorization, "Bearer user-jwt-123");
  assert.equal(calledHeaders.apikey, "public-anon-key");
  assert.equal(result.conversationId, "c-2");
});
