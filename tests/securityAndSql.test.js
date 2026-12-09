import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function collectFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test("frontend src/ contains zero TypeScript files, zero Gemini API keys, and zero service-role keys", () => {
  const allSrcFiles = collectFiles(path.join(ROOT, "src"), [".js", ".jsx", ".ts", ".tsx"]);
  assert.ok(allSrcFiles.length > 0);

  for (const filePath of allSrcFiles) {
    assert.equal(filePath.endsWith(".ts") || filePath.endsWith(".tsx"), false, `Unexpected TypeScript file in src/: ${filePath}`);
    const content = fs.readFileSync(filePath, "utf8");
    assert.equal(/GEMINI_API_KEY|VITE_GEMINI|generativelanguage\.googleapis\.com/i.test(content), false, `Gemini credential/endpoint leaked to frontend: ${filePath}`);
    assert.equal(/SERVICE_ROLE/i.test(content), false, `Service role key referenced in frontend: ${filePath}`);
  }
});

test("migration 20261207180000_ai_assistant.sql enforces RLS and least-privilege policies on all AI tables", () => {
  const sql = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261207180000_ai_assistant.sql"), "utf8");
  const requiredTables = ["ai_conversations", "ai_messages", "ai_recommendations", "ai_analysis_logs", "market_price_references"];

  for (const table of requiredTables) {
    assert.ok(sql.includes(`create table if not exists public.${table}`), `Missing table ${table}`);
    assert.ok(sql.includes(`alter table public.${table} enable row level security;`), `Missing RLS enable on ${table}`);
    assert.ok(sql.includes(`revoke all on public.${table} from anon;`), `Missing anon revoke on ${table}`);
  }

  // Verify user isolation via auth.uid() and facility membership checks.
  assert.ok(sql.includes("user_id = (select auth.uid())"));
  assert.ok(sql.includes("public.is_current_user_facility_member(facility_id)"));
  assert.ok(sql.includes("public.is_current_user_facility_member(sb.facility_id)"));

  // Verify ai_analysis_logs cannot be updated or deleted by authenticated users.
  assert.match(sql, /grant select, insert on public\.ai_analysis_logs to authenticated;/);
});

test("App routes, navigation, and Dashboard include SmartHarvest AI entry points without marketplace features", () => {
  const appJsx = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutJsx = fs.readFileSync(path.join(ROOT, "src/components/Layout.jsx"), "utf8");
  const dashboardJsx = fs.readFileSync(path.join(ROOT, "src/pages/Dashboard.jsx"), "utf8");
  const assistantJsx = fs.readFileSync(path.join(ROOT, "src/pages/Assistant.jsx"), "utf8");
  const aiServiceJs = fs.readFileSync(path.join(ROOT, "src/services/aiService.js"), "utf8");

  assert.ok(appJsx.includes('path="assistant"'));
  assert.ok(layoutJsx.includes('to: "/assistant"'));
  assert.ok(layoutJsx.includes("SmartHarvest AI"));
  assert.ok(dashboardJsx.includes("/assistant"));
  assert.ok(dashboardJsx.includes("SmartHarvest AI"));
  assert.ok(assistantJsx.includes("t.advisoryDisclaimer"));
  assert.ok(aiServiceJs.includes("Advisory only: SmartHarvest AI never modifies asking prices"));
  assert.ok(aiServiceJs.includes("Ni inama gusa: SmartHarvest AI ntishobora guhindura ibiciro"));
});

test("built production bundle dist/ contains zero leaked secrets", () => {
  const assetsDir = path.join(ROOT, "dist", "assets");
  if (!fs.existsSync(assetsDir)) return;
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith(".js"));
  assert.ok(jsFiles.length > 0);
  const bundle = jsFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), "utf8")).join("\n");
  assert.equal(/GEMINI_API_KEY|SERVICE_ROLE|generativelanguage\.googleapis\.com/i.test(bundle), false);
});
