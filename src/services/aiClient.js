export async function consumeAiSseStream(response, { onMeta, onDelta } = {}) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";
  let donePayload = null;
  let streamError = null;

  const processLine = (line) => {
    if (line.startsWith("event:")) {
      currentEvent = line.slice(6).trim();
      return;
    }
    if (line.startsWith("data:")) {
      const raw = line.slice(5).trim();
      if (!raw) return;
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      if (currentEvent === "meta") {
        onMeta?.(payload);
      } else if (currentEvent === "delta") {
        onDelta?.(payload?.text ?? "");
      } else if (currentEvent === "done") {
        donePayload = payload;
      } else if (currentEvent === "error") {
        const err = new Error(payload?.error || "SmartHarvest AI failed to respond.");
        err.code = payload?.code || "AI_STREAM_ERROR";
        streamError = err;
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).replace(/\r$/, "");
      buffer = buffer.slice(idx + 1);
      if (line === "") {
        currentEvent = "message";
      } else {
        processLine(line);
      }
    }
  }

  if (streamError) throw streamError;
  if (!donePayload) {
    throw new Error("The response stream ended unexpectedly before completion.");
  }
  return donePayload;
}

export async function sendAssistantMessageWithClient({
  supabaseClient,
  supabaseUrl,
  supabaseAnonKey,
  fetchFn = fetch,
  message,
  conversationId = null,
  facilityId = null,
  batchId = null,
  compareAllFacilities = false,
  generalOnly = false,
  timeRange = { preset: "7d" },
  language = "en",
  priceContext = {},
  stream = true,
  signal,
  onMeta,
  onDelta
}) {
  if (!supabaseUrl || !supabaseAnonKey || !supabaseClient) {
    throw new Error("Supabase configuration is missing.");
  }

  const { data: sessionData, error: sessionErr } = await supabaseClient.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error("You must be signed in to use SmartHarvest AI.");
  }

  const endpoint = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/smartharvest-ai`;
  const response = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({
      message,
      conversationId,
      facilityId,
      batchId,
      compareAllFacilities,
      generalOnly,
      timeRange,
      language,
      priceContext,
      stream
    }),
    signal
  });

  const contentType = response.headers.get("content-type") || "";

  if (!response.ok) {
    let errBody = null;
    try {
      errBody = await response.json();
    } catch {
      errBody = null;
    }
    const errMsg = errBody?.error || `AI assistant request failed (HTTP ${response.status}).`;
    const err = new Error(errMsg);
    err.code = errBody?.code || `HTTP_${response.status}`;
    err.status = response.status;
    throw err;
  }

  if (contentType.includes("text/event-stream") && response.body) {
    return consumeAiSseStream(response, { onMeta, onDelta });
  }

  return response.json();
}
