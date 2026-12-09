import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFacilityPortfolio, resolveTimeRange } from "../supabase/functions/smartharvest-ai/analyzer.js";
import { evaluatePriceRecommendation } from "../supabase/functions/smartharvest-ai/priceAdvisor.js";

const NOW = new Date("2026-12-07T12:00:00.000Z");

function makeBatchSummary(overrides = {}) {
  const portfolio = analyzeFacilityPortfolio({
    facilities: [{ id: "fac-1", name: "Kigali Store", location: "Gasabo, Kigali" }],
    batches: [
      {
        id: "batch-1",
        facility_id: "fac-1",
        batch_name: "Maize Lot 1",
        crop_type: "Maize",
        quantity_kg: 500,
        storage_start_date: overrides.storage_start_date ?? "2026-08-15",
        asking_price_rwf: overrides.asking_price_rwf ?? null,
        notes: overrides.notes ?? null,
        batch_status: "ACTIVE"
      }
    ],
    devices: [
      {
        id: "d1",
        device_id: "esp-1",
        facility_id: "fac-1",
        batch_id: "batch-1",
        device_name: "Sensor 1",
        device_status: "ONLINE",
        is_active: true
      }
    ],
    readings: overrides.readings ?? [
      {
        id: "r1",
        device_id: "esp-1",
        facility_id: "fac-1",
        batch_id: "batch-1",
        air_temperature_c: 29.0,
        relative_humidity_percent: 72.0,
        sensor_status: "OK",
        measured_at: "2026-12-07T11:30:00.000Z"
      }
    ],
    averages: [],
    thresholds: [],
    inspections: overrides.inspections ?? [],
    notifications: [],
    timeRange: resolveTimeRange({ preset: "7d" }, "", NOW),
    now: NOW
  });
  return portfolio.batches[0];
}

test("priceAdvisor refuses to invent market prices when market reference and user prices are absent", () => {
  const batchSummary = makeBatchSummary();
  const evalResult = evaluatePriceRecommendation({
    batchSummary,
    inspections: [],
    marketPriceRefs: [],
    userPriceContext: {}
  });

  assert.equal(evalResult.advisoryOnly, true);
  assert.equal(evalResult.autoMutationAllowed, false);
  assert.equal(evalResult.autoPublishAllowed, false);
  assert.equal(evalResult.indicativeRangeAvailable, false);
  assert.equal(evalResult.suggestedRangeRwfPerKg, null);
  assert.equal(evalResult.recommendedAction, "INSPECT_THEN_CONSIDER_PRICE_REVIEW");
  assert.ok(evalResult.missingInformation.some((m) => m.includes("Verified local market-price data")));
});

test("priceAdvisor uses verified market prices and marks range as advisory estimate when risk exists", () => {
  const batchSummary = makeBatchSummary({ asking_price_rwf: 450 });
  const evalResult = evaluatePriceRecommendation({
    batchSummary,
    inspections: [{ grain_moisture_percent: 13.2, note: "Dry grain checked" }],
    marketPriceRefs: [
      {
        id: "mp-1",
        crop_type: "Maize",
        district: "Gasabo",
        region: "Kigali",
        price_min_per_kg: 400,
        price_max_per_kg: 440,
        source: "RAB / e-Soko Kigali Wholesale Reference",
        is_verified: true,
        observed_at: "2026-12-06T08:00:00.000Z"
      }
    ],
    userPriceContext: {}
  });

  assert.equal(evalResult.foodSafetyHold, false);
  assert.equal(evalResult.indicativeRangeAvailable, true);
  assert.equal(evalResult.verifiedMarketReference.isVerified, true);
  assert.ok(evalResult.suggestedRangeRwfPerKg.min < 400);
  assert.ok(evalResult.suggestedRangeRwfPerKg.max < 440);
  assert.equal(evalResult.suggestedRangeRwfPerKg.isEstimate, true);
  assert.ok(evalResult.suggestedActions.some((a) => a.includes("Inspect the batch physically")));
});

test("priceAdvisor enforces food-safety priority hold on suspected mould or excessive moisture", () => {
  const mouldyBatch = makeBatchSummary({ notes: "Visible mould observed on top sacks" });
  const hold1 = evaluatePriceRecommendation({
    batchSummary: mouldyBatch,
    marketPriceRefs: [
      { id: "mp-1", crop_type: "Maize", price_min_per_kg: 400, price_max_per_kg: 440, source: "e-Soko", is_verified: true }
    ]
  });

  assert.equal(hold1.foodSafetyHold, true);
  assert.equal(hold1.recommendedAction, "HOLD_AND_INSPECT_FOOD_SAFETY");
  assert.equal(hold1.indicativeRangeAvailable, false);
  assert.equal(hold1.suggestedRangeRwfPerKg, null);

  const wetBatch = makeBatchSummary({
    inspections: [{ batch_id: "batch-1", inspected_at: "2026-12-07T09:00:00.000Z", grain_moisture_percent: 17.4, note: "Meter check" }]
  });
  const hold2 = evaluatePriceRecommendation({
    batchSummary: wetBatch,
    inspections: [{ batch_id: "batch-1", inspected_at: "2026-12-07T09:00:00.000Z", grain_moisture_percent: 17.4 }]
  });
  assert.equal(hold2.foodSafetyHold, true);
});
