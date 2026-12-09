import { supabase } from "./supabase.js";
import { consumeAiSseStream, sendAssistantMessageWithClient } from "./aiClient.js";

export { consumeAiSseStream };

export const AI_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "rw", label: "Kinyarwanda" }
];

export const AI_I18N = {
  en: {
    title: "SmartHarvest AI",
    subtitle: "Agricultural intelligence for your storage facilities, maize batches, sensor trends, and farming decisions.",
    eyebrow: "Agricultural intelligence",
    newChat: "New conversation",
    historyTab: "Conversations",
    recommendationsTab: "Action plans",
    noConversations: "No saved conversations yet",
    noConversationsHint: "Start by asking about your stored maize, sensor trends, or post-harvest practices.",
    noRecommendations: "No saved recommendations yet",
    noRecommendationsHint: "Action plans generated during storage or price analysis will appear here.",
    facilityScope: "Facility scope",
    currentFacility: "Selected facility",
    allFacilities: "Compare all authorized facilities",
    generalOnly: "General farming only (no facility data)",
    batchScope: "Batch focus",
    allBatches: "All batches in scope",
    timeRange: "Sensor window",
    ranges: {
      "1h": "Last 1 hour",
      "24h": "Last 24 hours",
      "7d": "Last 7 days",
      "30d": "Last 30 days",
      custom: "Custom dates"
    },
    language: "Language",
    priceContextToggle: "Price & market inputs (optional)",
    askingPriceLabel: "Current asking price (RWF/kg)",
    observedMarketLabel: "Observed local market price (RWF/kg)",
    marketNoteLabel: "Buyer demand / physical quality note",
    advisoryDisclaimer:
      "Advisory only: SmartHarvest AI never modifies asking prices, publishes stock, or executes marketplace sales.",
    placeholder: "Ask about your stored maize, last 7 days of readings, batch risks, pricing, or storage advice…",
    send: "Send",
    stop: "Stop",
    copy: "Copy",
    copied: "Copied",
    rename: "Rename",
    delete: "Delete",
    thinking: "Analysing your data and preparing advice…",
    noDeviceBanner: "No IoT sensor device or facility selected — general maize farming advisor mode is active.",
    suggestedTitle: "Suggested questions",
    suggestedPrompts: [
      { label: "Analyse my current stock", prompt: "Analyse my current stock. How much maize do I currently have in storage and which batch needs the most attention?" },
      { label: "Check my storage conditions", prompt: "Check my current storage conditions and explain whether temperature and humidity are favourable or risky." },
      { label: "Which batch needs attention?", prompt: "Which batch needs the most attention or should be inspected first, and which batches have incomplete monitoring data?" },
      { label: "Analyse last 7 days", prompt: "Analyse my last 7 days of sensor readings. How have conditions changed and were there sudden shifts or missing readings?" },
      { label: "Review my maize selling price", prompt: "Should I review my maize selling price based on my stored stock duration, storage risks, and available price information?" },
      { label: "Maize storage best practices", prompt: "How can I dry and store maize properly to reduce post-harvest losses and mould risk?" }
    ],
    urgencyLabels: {
      informational: "Informational",
      attention_required: "Attention required",
      urgent_inspection_recommended: "Urgent inspection recommended"
    }
  },
  rw: {
    title: "SmartHarvest AI",
    subtitle: "Umujyanama w'ubuhinzi mu ikoranabuhanga ufasha gusesengura ububiko, ibigori, ibipimo n'ibiciro.",
    eyebrow: "Ubushobozi bw'ubuhinzi",
    newChat: "Ikiganiro gishya",
    historyTab: "Ibiganiro",
    recommendationsTab: "Inama z'ibikorwa",
    noConversations: "Nta biganiro birabikwa",
    noConversationsHint: "Tangira ubaza ibyerekeye ibigori bibitse, ibipimo by'ububiko, cyangwa ubuhinzi.",
    noRecommendations: "Nta nama zirabikwa",
    noRecommendationsHint: "Inama zikozwe mu isesengura ry'ububiko cyangwa igiciro zizagaragara hano.",
    facilityScope: "Ububiko bwitabwaho",
    currentFacility: "Ububiko buhitamo",
    allFacilities: "Gereranya ububiko bwanjye bwose",
    generalOnly: "Inama rusange z'ubuhinzi gusa",
    batchScope: "Icyiciro cy'umusaruro (Batch)",
    allBatches: "Ibyiciro byose biri mu bubiko",
    timeRange: "Igihe cy'ibipimo",
    ranges: {
      "1h": "Isaha 1 ishize",
      "24h": "Amasaha 24 ashize",
      "7d": "Iminsi 7 ishize",
      "30d": "Iminsi 30 ishize",
      custom: "Hitamo amatariki"
    },
    language: "Ururimi",
    priceContextToggle: "Amakuru y'igiciro n'isoko (bitari ngombwa)",
    askingPriceLabel: "Igiciro usaba ubu (RWF/kg)",
    observedMarketLabel: "Igiciro ubona ku isoko (RWF/kg)",
    marketNoteLabel: "Uko abaguzi bameze / imiterere y'ibigori",
    advisoryDisclaimer:
      "Ni inama gusa: SmartHarvest AI ntishobora guhindura ibiciro byawe cyangwa kugurisha umusaruro mu buryo bwikora.",
    placeholder: "Baza ibyerekeye ibigori bibitse, ibipimo by'iminsi 7, ibyiciro bikeneye ubugenzuzi, cyangwa igiciro…",
    send: "Ohereza",
    stop: "Hagarika",
    copy: "Koporora",
    copied: "Byakoporowe",
    rename: "Hindura izina",
    delete: "Siba",
    thinking: "Turimo gusesengura amakuru yawe…",
    noDeviceBanner: "Nta gikoresho cya IoT gihujwe — uburyo bw'inama rusange z'ubuhinzi burakora.",
    suggestedTitle: "Ibibazo byagufasha gutangira",
    suggestedPrompts: [
      { label: "Sesengura umusaruro wanjye", prompt: "Sesengura umusaruro mfite mu bubiko. Mfite ibigori bingana iki kandi ni iyihe lot ikeneye kwitabwaho cyane?" },
      { label: "Reba uko ububiko bwifashe", prompt: "Reba uko ubushyuhe n'ubuhehere mu bubiko bwanjye byifashe ubu, unsobanurire niba ari byiza cyangwa biteye impungenge." },
      { label: "Ni iyihe lot yagenzurwa mbere?", prompt: "Ni iyihe lot y'ibigori nkwiriye kugenzura mbere kandi ni izihe zifite ibipimo bituzuye?" },
      { label: "Sesengura iminsi 7 ishize", prompt: "Sesengura ibipimo by'ubushyuhe n'ubuhehere mu minsi 7 ishize. Ese imiterere iragenda iba myiza cyangwa mbi?" },
      { label: "Ese nsubiremo igiciro?", prompt: "Ese nkwiriye gusubiramo igiciro cy'ibigori byanjye dukurikije igihe bimaze mu bubiko n'imiterere y'ibipimo?" },
      { label: "Uburyo bwiza bwo kubika ibigori", prompt: "Nakora iki kugira ngo numishe kandi mbike ibigori neza, ngabanye ibihombo n'uruhumbu?" }
    ],
    urgencyLabels: {
      informational: "Amakuru",
      attention_required: "Bisaba kwitabwaho",
      urgent_inspection_recommended: "Igenzura ryihutirwa rirasabwa"
    }
  }
};

const client = () => {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
};

export async function fetchConversations(limit = 40) {
  const { data, error } = await client()
    .from("ai_conversations")
    .select("*")
    .order("last_message_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function fetchConversationMessages(conversationId) {
  if (!conversationId) return [];
  const { data, error } = await client()
    .from("ai_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function renameConversation(conversationId, title) {
  const cleanTitle = String(title ?? "").trim();
  if (!cleanTitle) throw new Error("Conversation title cannot be empty.");
  const { data, error } = await client()
    .from("ai_conversations")
    .update({ title: cleanTitle.slice(0, 120) })
    .eq("id", conversationId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteConversation(conversationId) {
  const { error } = await client().from("ai_conversations").delete().eq("id", conversationId);
  if (error) throw error;
}

export async function fetchRecommendations(facilityId = null, limit = 30) {
  let query = client()
    .from("ai_recommendations")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (facilityId) query = query.eq("facility_id", facilityId);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function updateRecommendationStatus(id, status) {
  const { data, error } = await client()
    .from("ai_recommendations")
    .update({ status })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function sendAssistantMessage(params) {
  return sendAssistantMessageWithClient({
    ...params,
    supabaseClient: supabase,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY
  });
}
