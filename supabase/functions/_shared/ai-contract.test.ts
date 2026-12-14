import {
  minimizeArtistContext,
  planMission,
  validateMissionPlan,
  type AIProvider,
} from "./ai-contract.ts";

Deno.test("provider context excludes artist identifiers and source URLs", () => {
  const bundle = minimizeArtistContext({
    id: "12345678-aaaa-bbbb-cccc-123456789012",
    artist_name: "CONFIDENTIAL STAGE NAME",
    email: "private@example.test",
    phone: "+33000000000",
    biography: "Private biography",
    spotify_url: "https://open.spotify.com/artist/private-id",
    genre: "rap",
    country: "France",
  }, [{
    platform: "spotify",
    metric_name: "monthly_listeners",
    metric_value: 12345,
    source_url: "https://private-source.test/artist/123456",
    recorded_at: "2026-12-14T10:00:00Z",
    confidence: "high",
  }]);

  const serializedContext = JSON.stringify(bundle.context);
  if (serializedContext.includes("CONFIDENTIAL") ||
      serializedContext.includes("private@example.test") ||
      serializedContext.includes("private-id") ||
      serializedContext.includes("private-source.test") ||
      serializedContext.includes("12345678")) {
    throw new Error("Sensitive identity or source URL leaked into provider context.");
  }
  if (bundle.evidenceRegistry["evidence-1"]?.sourceUrl !== "https://private-source.test/artist/123456") {
    throw new Error("Local evidence registry did not preserve the source mapping.");
  }
});

Deno.test("mission plan rejects evidence references not present in context", () => {
  let rejected = false;
  try {
    validateMissionPlan({
      version: "1.0",
      summary: "Analyse audience and booking readiness.",
      tasks: [{
        specialist: "GLOBAL_SCOUT",
        objective: "Check audience signals.",
        requiredEvidence: ["evidence-999"],
        forbiddenActions: ["Do not contact promoters."],
      }],
      founderApprovalRequired: [],
      unresolvedQuestions: [],
    }, ["evidence-1"]);
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Unknown evidence reference was accepted.");
});

Deno.test("provider is not called without explicit data-processing consent", async () => {
  let called = false;
  const provider: AIProvider = {
    providerId: "test-provider",
    async generateStructured() {
      called = true;
      return {};
    },
  };
  const bundle = minimizeArtistContext({ id: "test", genre: "rap" }, []);
  let rejected = false;
  try {
    await planMission(
      provider,
      "Prepare a safe analysis plan for this artist.",
      bundle.context,
      { approved: true, dataProcessingConsent: false, providerId: "test-provider", termsReviewedAt: "2026-12-14T00:00:00Z" },
    );
  } catch {
    rejected = true;
  }
  if (!rejected || called) throw new Error("Provider ran without explicit approval.");
});
