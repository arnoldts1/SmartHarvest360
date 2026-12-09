import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { createAiHandler } from "./handler.js";

const getEnv = () => ({
  SUPABASE_URL: Deno.env.get("SUPABASE_URL") ?? "",
  SUPABASE_ANON_KEY: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  GEMINI_API_KEY: Deno.env.get("GEMINI_API_KEY") ?? "",
  GEMINI_MODEL: Deno.env.get("GEMINI_MODEL") ?? "",
  GEMINI_MAX_OUTPUT_TOKENS: Deno.env.get("GEMINI_MAX_OUTPUT_TOKENS") ?? "",
  AI_RATE_LIMIT_WINDOW_MINUTES: Deno.env.get("AI_RATE_LIMIT_WINDOW_MINUTES") ?? "",
  AI_RATE_LIMIT_WINDOW_MAX: Deno.env.get("AI_RATE_LIMIT_WINDOW_MAX") ?? "",
  AI_RATE_LIMIT_DAILY_MAX: Deno.env.get("AI_RATE_LIMIT_DAILY_MAX") ?? "",
  ALLOWED_ORIGINS: Deno.env.get("ALLOWED_ORIGINS") ?? ""
});

const handler = createAiHandler({
  getEnv,
  createUserClient: (authHeader) => {
    const env = getEnv();
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      throw new Error("Server Supabase environment variables are missing.");
    }
    return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } }
    });
  },
  createAdminClient: () => {
    const env = getEnv();
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
    return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
});

Deno.serve(handler);
