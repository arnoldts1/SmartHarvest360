import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  History,
  Languages,
  Leaf,
  MessageSquarePlus,
  Package,
  PanelLeft,
  Radio,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Wifi,
  X
} from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { useReadings } from "../hooks/useReadings.js";
import { ConfirmDialog, EmptyState, ErrorNotice, LoadingBlock, PageHeading } from "../components/ui.jsx";
import AiMessageContent from "../components/AiMessageContent.jsx";
import { describeError } from "../services/dataService.js";
import { addDaysToKey, dateKeyInKigali, formatKigaliTime } from "../services/monitoringService.js";
import {
  AI_I18N,
  AI_LANGUAGES,
  deleteConversation,
  fetchConversationMessages,
  fetchConversations,
  fetchRecommendations,
  renameConversation,
  sendAssistantMessage,
  updateRecommendationStatus
} from "../services/aiService.js";

function urgencyClass(urgency) {
  if (urgency === "urgent_inspection_recommended") return "urgent";
  if (urgency === "attention_required") return "attention";
  return "informational";
}

export default function Assistant() {
  const { facilities, facility, facilityId, devices, batches, pushToast } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const { latest: latestFacilityReading } = useReadings({ facilityId, limit: 1, realtime: false });

  const todayKey = dateKeyInKigali(new Date());
  const [language, setLanguage] = useState(() => (localStorage.getItem("smartharvest-ai-lang") === "rw" ? "rw" : "en"));
  const t = AI_I18N[language] ?? AI_I18N.en;

  const [scopeMode, setScopeMode] = useState("facility"); // 'facility' | 'all' | 'general'
  const [selectedBatchId, setSelectedBatchId] = useState(() => searchParams.get("batchId") ?? "");
  const [rangePreset, setRangePreset] = useState(() => searchParams.get("range") || "7d");
  const [customFrom, setCustomFrom] = useState(() => addDaysToKey(todayKey, -7));
  const [customTo, setCustomTo] = useState(() => todayKey);
  const [pricePanelOpen, setPricePanelOpen] = useState(false);
  const [priceContext, setPriceContext] = useState({
    askingPriceRwf: "",
    observedMarketPriceRwf: "",
    buyerDemandNote: ""
  });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [railTab, setRailTab] = useState("history"); // 'history' | 'recommendations'
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [sidebarLoading, setSidebarLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sidebarError, setSidebarError] = useState("");

  const [editingConvId, setEditingConvId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [deletingConv, setDeletingConv] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const [input, setInput] = useState(() => searchParams.get("prompt") ?? "");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingMeta, setStreamingMeta] = useState(null);
  const [chatError, setChatError] = useState("");
  const [lastFailedPrompt, setLastFailedPrompt] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const abortRef = useRef(null);
  const threadEndRef = useRef(null);
  const autoPromptHandledRef = useRef(false);

  useEffect(() => {
    localStorage.setItem("smartharvest-ai-lang", language);
  }, [language]);

  useEffect(() => {
    if (!facilityId && scopeMode === "facility") {
      // Keep cleanly aware when user has no facility yet.
    }
  }, [facilityId, scopeMode]);

  useEffect(() => {
    if (selectedBatchId && !batches.some((b) => b.id === selectedBatchId)) {
      setSelectedBatchId("");
    }
  }, [batches, selectedBatchId]);

  const loadSidebarData = useCallback(async () => {
    setSidebarLoading(true);
    setSidebarError("");
    try {
      const [convRows, recRows] = await Promise.all([
        fetchConversations(40),
        fetchRecommendations(scopeMode === "facility" && facilityId ? facilityId : null, 30)
      ]);
      setConversations(convRows);
      setRecommendations(recRows);
    } catch (err) {
      setSidebarError(describeError(err));
    } finally {
      setSidebarLoading(false);
    }
  }, [facilityId, scopeMode]);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData]);

  const openConversation = useCallback(async (conv) => {
    if (!conv?.id) return;
    setActiveConversationId(conv.id);
    setChatError("");
    setMessagesLoading(true);
    setDrawerOpen(false);
    try {
      const rows = await fetchConversationMessages(conv.id);
      setMessages(rows);
      if (conv.language === "rw" || conv.language === "en") setLanguage(conv.language);
      if (conv.batch_id) setSelectedBatchId(conv.batch_id);
    } catch (err) {
      setChatError(describeError(err));
    } finally {
      setMessagesLoading(false);
    }
  }, []);

  const startNewConversation = useCallback(() => {
    abortRef.current?.abort();
    setSending(false);
    setStreamingText("");
    setStreamingMeta(null);
    setActiveConversationId(null);
    setMessages([]);
    setChatError("");
    setDrawerOpen(false);
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText, sending]);

  const handleSend = useCallback(
    async (overridePrompt) => {
      const text = String(overridePrompt ?? input).trim();
      if (!text || sending) return;

      setChatError("");
      setLastFailedPrompt("");
      if (!overridePrompt) setInput("");

      const optimisticUserMsg = {
        id: `local-user-${Date.now()}`,
        role: "user",
        content: text,
        language,
        created_at: new Date().toISOString()
      };
      setMessages((prev) => [...prev, optimisticUserMsg]);
      setSending(true);
      setStreamingText("");
      setStreamingMeta(null);

      const controller = new AbortController();
      abortRef.current = controller;

      const resolvedFacilityId =
        scopeMode === "general" || scopeMode === "all" ? null : facilityId || null;
      const resolvedBatchId =
        scopeMode === "facility" && selectedBatchId ? selectedBatchId : null;

      try {
        const timeRange =
          rangePreset === "custom"
            ? { preset: "custom", from: customFrom, to: customTo }
            : { preset: rangePreset };

        const cleanPriceContext = {};
        if (priceContext.askingPriceRwf !== "") cleanPriceContext.askingPriceRwf = Number(priceContext.askingPriceRwf);
        if (priceContext.observedMarketPriceRwf !== "") cleanPriceContext.observedMarketPriceRwf = Number(priceContext.observedMarketPriceRwf);
        if (priceContext.buyerDemandNote.trim()) cleanPriceContext.buyerDemandNote = priceContext.buyerDemandNote.trim();

        const result = await sendAssistantMessage({
          message: text,
          conversationId: activeConversationId,
          facilityId: resolvedFacilityId,
          batchId: resolvedBatchId,
          compareAllFacilities: scopeMode === "all",
          generalOnly: scopeMode === "general",
          timeRange,
          language,
          priceContext: cleanPriceContext,
          stream: true,
          signal: controller.signal,
          onMeta: (meta) => {
            setStreamingMeta(meta);
            if (meta?.conversationId && !activeConversationId) {
              setActiveConversationId(meta.conversationId);
            }
          },
          onDelta: (delta) => {
            if (delta) setStreamingText((prev) => prev + delta);
          }
        });

        const finalConversationId = result?.conversationId ?? activeConversationId;
        if (finalConversationId) {
          setActiveConversationId(finalConversationId);
        }

        const assistantContent = result?.text ?? result?.message?.content ?? streamingText;
        const assistantMsg = {
          id: result?.messageId ?? result?.message?.id ?? `assistant-${Date.now()}`,
          role: "assistant",
          content: assistantContent,
          language,
          urgency: result?.urgency ?? result?.message?.urgency ?? "informational",
          created_at: result?.createdAt ?? result?.message?.created_at ?? new Date().toISOString(),
          metadata: {
            model: result?.model,
            contextSummary: result?.contextSummary
          }
        };

        setMessages((prev) => [...prev, assistantMsg]);
        setStreamingText("");
        setStreamingMeta(null);
        await loadSidebarData();
      } catch (err) {
        if (err?.name === "AbortError") {
          setStreamingText("");
          setStreamingMeta(null);
          pushToast("Response stopped.", "info");
        } else {
          const messageText = err?.message || "SmartHarvest AI could not process your request.";
          setChatError(messageText);
          setLastFailedPrompt(text);
          // Remove optimistic user message if nothing was saved yet so retry doesn't duplicate it.
          setMessages((prev) => prev.filter((item) => item.id !== optimisticUserMsg.id));
          setStreamingText("");
          setStreamingMeta(null);
        }
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [
      activeConversationId,
      customFrom,
      customTo,
      facilityId,
      input,
      language,
      loadSidebarData,
      priceContext,
      pushToast,
      rangePreset,
      scopeMode,
      selectedBatchId,
      sending,
      streamingText
    ]
  );

  // Handle deep-linked prompt from Dashboard / BatchDetail / Monitoring / Analytics.
  useEffect(() => {
    if (autoPromptHandledRef.current) return;
    const urlPrompt = searchParams.get("prompt");
    const autoAsk = searchParams.get("ask") === "1";
    const urlBatch = searchParams.get("batchId");
    const urlRange = searchParams.get("range");
    if (urlBatch) setSelectedBatchId(urlBatch);
    if (urlRange && ["1h", "24h", "7d", "30d", "custom"].includes(urlRange)) setRangePreset(urlRange);
    if (urlPrompt) {
      autoPromptHandledRef.current = true;
      if (autoAsk) {
        setSearchParams({}, { replace: true });
        void handleSend(urlPrompt);
      } else {
        setInput(urlPrompt);
      }
    }
  }, [handleSend, searchParams, setSearchParams]);

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      pushToast(t.copied);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? "" : cur)), 2000);
    } catch {
      pushToast("Could not copy to clipboard.", "error");
    }
  };

  const submitRename = async (event, convId) => {
    event.preventDefault();
    try {
      const updated = await renameConversation(convId, editingTitle);
      setConversations((prev) => prev.map((c) => (c.id === convId ? updated : c)));
      setEditingConvId(null);
      pushToast("Conversation renamed.");
    } catch (err) {
      pushToast(describeError(err), "error");
    }
  };

  const confirmDeleteConversation = async () => {
    if (!deletingConv) return;
    setDeletingBusy(true);
    try {
      await deleteConversation(deletingConv.id);
      setConversations((prev) => prev.filter((c) => c.id !== deletingConv.id));
      if (activeConversationId === deletingConv.id) {
        startNewConversation();
      }
      setDeletingConv(null);
      pushToast("Conversation deleted.");
    } catch (err) {
      pushToast(describeError(err), "error");
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleRecStatus = async (recId, nextStatus) => {
    try {
      const updated = await updateRecommendationStatus(recId, nextStatus);
      setRecommendations((prev) => prev.map((r) => (r.id === recId ? updated : r)));
      pushToast(`Recommendation marked ${nextStatus.toLowerCase()}.`);
    } catch (err) {
      pushToast(describeError(err), "error");
    }
  };

  const activeBatches = useMemo(
    () => batches.filter((b) => String(b.batch_status ?? "").toUpperCase() !== "ARCHIVED"),
    [batches]
  );
  const totalActiveKg = useMemo(
    () => activeBatches.reduce((sum, b) => sum + (Number(b.quantity_kg) || 0), 0),
    [activeBatches]
  );
  const onlineDeviceCount = useMemo(
    () => devices.filter((d) => String(d.device_status ?? "").toUpperCase() === "ONLINE").length,
    [devices]
  );
  const newRecCount = useMemo(
    () => recommendations.filter((r) => r.status === "NEW").length,
    [recommendations]
  );

  return (
    <>
      <PageHeading
        eyebrow={t.eyebrow}
        title={t.title}
        description={t.subtitle}
        actions={
          <div className="heading-actions">
            <button type="button" className="secondary-button ai-mobile-history-btn" onClick={() => setDrawerOpen((v) => !v)}>
              <PanelLeft size={15} />
              {t.historyTab}
              {newRecCount > 0 && <span className="ai-badge-pill">{newRecCount}</span>}
            </button>
            <button type="button" className="primary-button compact" onClick={startNewConversation}>
              <MessageSquarePlus size={15} />
              {t.newChat}
            </button>
          </div>
        }
      />

      {/* Live Authorized Stock & Device Status Overview */}
      <section className="ai-overview-strip" aria-label="Stock and sensor overview">
        {facility && scopeMode !== "general" ? (
          <>
            <div className="ai-overview-chip">
              <Leaf size={15} />
              <span>
                <strong>{facility.name}</strong>
                {facilities.length > 1 ? ` (+${facilities.length - 1} other)` : ""}
              </span>
            </div>
            <div className="ai-overview-chip">
              <Package size={15} />
              <span>
                <strong>{totalActiveKg.toLocaleString()} kg</strong> across {activeBatches.length} active batch(es)
              </span>
            </div>
            <div className="ai-overview-chip">
              <Wifi size={15} />
              <span>
                <strong>
                  {onlineDeviceCount}/{devices.length}
                </strong>{" "}
                devices online
              </span>
            </div>
            <div className="ai-overview-chip">
              <Radio size={15} />
              <span>
                {latestFacilityReading ? (
                  <>
                    Latest:{" "}
                    <strong>
                      {latestFacilityReading.air_temperature_c !== null && latestFacilityReading.air_temperature_c !== undefined
                        ? `${Number(latestFacilityReading.air_temperature_c).toFixed(1)}°C`
                        : "—"}
                      {" · "}
                      {latestFacilityReading.relative_humidity_percent !== null &&
                      latestFacilityReading.relative_humidity_percent !== undefined
                        ? `${Number(latestFacilityReading.relative_humidity_percent).toFixed(1)}%`
                        : "—"}
                    </strong>{" "}
                    ({formatKigaliTime(latestFacilityReading.measured_at)})
                  </>
                ) : (
                  "No sensor readings recorded yet"
                )}
              </span>
            </div>
          </>
        ) : (
          <div className="ai-overview-chip">
            <Bot size={15} />
            <span>{t.noDeviceBanner}</span>
          </div>
        )}
      </section>

      <div className="ai-workspace">
        {/* Conversation History & Action Plans Rail */}
        <aside className={`ai-rail panel ${drawerOpen ? "open" : ""}`} aria-label="Assistant history and recommendations">
          <div className="ai-rail-head">
            <div className="ai-rail-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "history"}
                className={railTab === "history" ? "active" : ""}
                onClick={() => setRailTab("history")}
              >
                <History size={14} />
                {t.historyTab}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "recommendations"}
                className={railTab === "recommendations" ? "active" : ""}
                onClick={() => setRailTab("recommendations")}
              >
                <ClipboardCheck size={14} />
                {t.recommendationsTab}
                {newRecCount > 0 && <em className="ai-tab-count">{newRecCount}</em>}
              </button>
            </div>
            <button type="button" className="icon-button ai-rail-close" onClick={() => setDrawerOpen(false)} aria-label="Close panel">
              <X size={16} />
            </button>
          </div>

          {sidebarError && <ErrorNotice message={sidebarError} onRetry={loadSidebarData} title="Unable to load saved items" />}

          {sidebarLoading ? (
            <LoadingBlock rows={4} label="Loading history" />
          ) : railTab === "history" ? (
            conversations.length ? (
              <ul className="ai-conv-list">
                {conversations.map((conv) => (
                  <li key={conv.id} className={conv.id === activeConversationId ? "active" : ""}>
                    {editingConvId === conv.id ? (
                      <form className="ai-rename-form" onSubmit={(e) => submitRename(e, conv.id)}>
                        <input
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          autoFocus
                          maxLength={120}
                          aria-label="Conversation title"
                        />
                        <button type="submit" aria-label="Save title">
                          <Check size={14} />
                        </button>
                        <button type="button" onClick={() => setEditingConvId(null)} aria-label="Cancel rename">
                          <X size={14} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button type="button" className="ai-conv-select" onClick={() => openConversation(conv)}>
                          <strong>{conv.title}</strong>
                          <small>
                            {String(conv.language || "en").toUpperCase()} · {formatKigaliTime(conv.last_message_at)}
                          </small>
                        </button>
                        <div className="ai-conv-actions">
                          <button
                            type="button"
                            title={t.rename}
                            aria-label={`${t.rename} ${conv.title}`}
                            onClick={() => {
                              setEditingConvId(conv.id);
                              setEditingTitle(conv.title);
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            title={t.delete}
                            aria-label={`${t.delete} ${conv.title}`}
                            onClick={() => setDeletingConv(conv)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Bot size={20} />} title={t.noConversations} description={t.noConversationsHint} />
            )
          ) : recommendations.length ? (
            <ul className="ai-rec-list">
              {recommendations.map((rec) => (
                <li key={rec.id} className={`ai-rec-card status-${String(rec.status || "NEW").toLowerCase()}`}>
                  <div className="ai-rec-head">
                    <span className={`ai-urgency-tag ${urgencyClass(rec.urgency)}`}>
                      {t.urgencyLabels[rec.urgency] ?? t.urgencyLabels.informational}
                    </span>
                    <span className="ai-rec-status">{rec.status}</span>
                  </div>
                  <strong>{rec.title}</strong>
                  <p>{rec.detected_summary || rec.content}</p>
                  {rec.why_it_matters && <small className="ai-rec-why">{rec.why_it_matters}</small>}
                  {Array.isArray(rec.suggested_actions) && rec.suggested_actions.length > 0 && (
                    <ul className="ai-rec-actions-list">
                      {rec.suggested_actions.slice(0, 3).map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ul>
                  )}
                  <div className="ai-rec-footer">
                    {rec.batch_id && (
                      <Link className="text-link" to={`/batches/${rec.batch_id}`}>
                        Open batch
                      </Link>
                    )}
                    {rec.status === "NEW" && (
                      <button type="button" className="text-link" onClick={() => handleRecStatus(rec.id, "VIEWED")}>
                        Mark viewed
                      </button>
                    )}
                    {rec.status !== "COMPLETED" && (
                      <button type="button" className="text-link" onClick={() => handleRecStatus(rec.id, "COMPLETED")}>
                        <CheckCircle2 size={12} /> Complete
                      </button>
                    )}
                    {rec.status !== "DISMISSED" && (
                      <button type="button" className="text-link danger" onClick={() => handleRecStatus(rec.id, "DISMISSED")}>
                        Dismiss
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<ClipboardCheck size={20} />} title={t.noRecommendations} description={t.noRecommendationsHint} />
          )}
        </aside>

        {drawerOpen && <button type="button" className="menu-backdrop ai-drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-label="Close drawer" />}

        {/* Main Chat Area */}
        <section className="ai-chat-panel panel">
          {/* Context Controls */}
          <div className="ai-controls-bar">
            <label>
              {t.facilityScope}
              <select value={scopeMode} onChange={(e) => setScopeMode(e.target.value)}>
                <option value="facility" disabled={!facilityId}>
                  {facility ? `${t.currentFacility}: ${facility.name}` : t.currentFacility}
                </option>
                {facilities.length > 1 && <option value="all">{t.allFacilities}</option>}
                <option value="general">{t.generalOnly}</option>
              </select>
            </label>

            {scopeMode === "facility" && facilityId && (
              <label>
                {t.batchScope}
                <select value={selectedBatchId} onChange={(e) => setSelectedBatchId(e.target.value)}>
                  <option value="">{t.allBatches}</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_name} ({b.crop_type} · {b.quantity_kg ?? "?"} kg)
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label>
              {t.timeRange}
              <select value={rangePreset} onChange={(e) => setRangePreset(e.target.value)}>
                {Object.entries(t.ranges).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {rangePreset === "custom" && (
              <>
                <label>
                  From
                  <input type="date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} />
                </label>
                <label>
                  To
                  <input type="date" value={customTo} min={customFrom} max={todayKey} onChange={(e) => setCustomTo(e.target.value)} />
                </label>
              </>
            )}

            <label>
              <Languages size={12} style={{ display: "inline", marginRight: 4 }} />
              {t.language}
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {AI_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className={`secondary-button ai-price-toggle ${pricePanelOpen ? "active" : ""}`}
              onClick={() => setPricePanelOpen((v) => !v)}
            >
              {t.priceContextToggle}
            </button>
          </div>

          {pricePanelOpen && (
            <div className="ai-price-context-box">
              <div className="ai-price-inputs">
                <label>
                  {t.askingPriceLabel}
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 420"
                    value={priceContext.askingPriceRwf}
                    onChange={(e) => setPriceContext((p) => ({ ...p, askingPriceRwf: e.target.value }))}
                  />
                </label>
                <label>
                  {t.observedMarketLabel}
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 450"
                    value={priceContext.observedMarketPriceRwf}
                    onChange={(e) => setPriceContext((p) => ({ ...p, observedMarketPriceRwf: e.target.value }))}
                  />
                </label>
                <label>
                  {t.marketNoteLabel}
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Optional buyer demand or physical condition observation"
                    value={priceContext.buyerDemandNote}
                    onChange={(e) => setPriceContext((p) => ({ ...p, buyerDemandNote: e.target.value }))}
                  />
                </label>
              </div>
              <small className="ai-advisory-note">
                <ShieldAlert size={13} /> {t.advisoryDisclaimer}
              </small>
            </div>
          )}

          {/* Chat Thread */}
          <div className="ai-thread" role="log" aria-live="polite">
            {messagesLoading ? (
              <LoadingBlock rows={4} label="Loading conversation messages" />
            ) : messages.length === 0 && !sending ? (
              <div className="ai-welcome">
                <div className="ai-welcome-icon">
                  <Sparkles size={24} />
                </div>
                <h2>{t.title}</h2>
                <p>{t.subtitle}</p>
                <div className="ai-suggestions-block">
                  <span className="eyebrow">{t.suggestedTitle}</span>
                  <div className="ai-prompt-chips">
                    {t.suggestedPrompts.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="ai-prompt-chip"
                        onClick={() => void handleSend(item.prompt)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <article key={msg.id} className={`ai-bubble ${msg.role === "user" ? "user" : "assistant"}`}>
                    <header className="ai-bubble-head">
                      <span className="ai-bubble-role">
                        {msg.role === "user" ? "You" : (
                          <>
                            <Sparkles size={13} /> SmartHarvest AI
                          </>
                        )}
                      </span>
                      {msg.role === "assistant" && msg.urgency && (
                        <span className={`ai-urgency-tag ${urgencyClass(msg.urgency)}`}>
                          {t.urgencyLabels[msg.urgency] ?? t.urgencyLabels.informational}
                        </span>
                      )}
                      <small className="ai-bubble-time">{formatKigaliTime(msg.created_at)}</small>
                    </header>

                    <div className="ai-bubble-body">
                      {msg.role === "assistant" ? <AiMessageContent content={msg.content} /> : <p>{msg.content}</p>}
                    </div>

                    {msg.role === "assistant" && (
                      <footer className="ai-bubble-foot">
                        {msg.metadata?.contextSummary && (
                          <small className="ai-provenance">
                            Analysed: {msg.metadata.contextSummary.facilitiesAnalyzed ?? 0} facility(s),{" "}
                            {msg.metadata.contextSummary.batchesAnalyzed ?? 0} batch(es),{" "}
                            {msg.metadata.contextSummary.rawReadingsInWindow ?? 0} raw readings (
                            {msg.metadata.contextSummary.timeRangeLabel ?? "7d"})
                          </small>
                        )}
                        <button
                          type="button"
                          className="ai-copy-btn"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          aria-label="Copy response"
                        >
                          {copiedId === msg.id ? <Check size={13} /> : <Copy size={13} />}
                          {copiedId === msg.id ? t.copied : t.copy}
                        </button>
                      </footer>
                    )}
                  </article>
                ))}

                {sending && (
                  <article className="ai-bubble assistant streaming">
                    <header className="ai-bubble-head">
                      <span className="ai-bubble-role">
                        <Sparkles size={13} /> SmartHarvest AI
                      </span>
                      {streamingMeta?.urgency && (
                        <span className={`ai-urgency-tag ${urgencyClass(streamingMeta.urgency)}`}>
                          {t.urgencyLabels[streamingMeta.urgency] ?? t.urgencyLabels.informational}
                        </span>
                      )}
                    </header>
                    <div className="ai-bubble-body">
                      {streamingText ? (
                        <AiMessageContent content={streamingText} />
                      ) : (
                        <div className="ai-typing" role="status">
                          <span className="ai-typing-dots">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span>{t.thinking}</span>
                        </div>
                      )}
                    </div>
                  </article>
                )}
              </>
            )}
            <div ref={threadEndRef} />
          </div>

          {chatError && (
            <div className="ai-error-bar" role="alert">
              <AlertTriangle size={16} />
              <span>{chatError}</span>
              {lastFailedPrompt && (
                <button type="button" onClick={() => void handleSend(lastFailedPrompt)}>
                  <RotateCcw size={13} /> Retry
                </button>
              )}
            </div>
          )}

          {/* Quick suggested prompt strip even during active chat */}
          {messages.length > 0 && !sending && (
            <div className="ai-inline-chips">
              {t.suggestedPrompts.slice(0, 4).map((item) => (
                <button key={item.label} type="button" className="ai-prompt-chip small" onClick={() => void handleSend(item.prompt)}>
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {/* Composer */}
          <form
            className="ai-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
          >
            <textarea
              rows={2}
              value={input}
              maxLength={2000}
              placeholder={t.placeholder}
              disabled={sending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              aria-label="Ask SmartHarvest AI"
            />
            <div className="ai-composer-actions">
              <small className="ai-char-count">{input.length}/2000</small>
              {sending ? (
                <button type="button" className="secondary-button" onClick={() => abortRef.current?.abort()}>
                  <Square size={14} /> {t.stop}
                </button>
              ) : (
                <button type="submit" className="primary-button compact" disabled={!input.trim()}>
                  <Send size={14} /> {t.send}
                </button>
              )}
            </div>
          </form>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deletingConv)}
        onClose={() => setDeletingConv(null)}
        onConfirm={confirmDeleteConversation}
        busy={deletingBusy}
        title="Delete conversation"
        confirmLabel="Delete"
        description={deletingConv ? `Delete "${deletingConv.title}" and its saved messages? This cannot be undone.` : ""}
      />
    </>
  );
}
