# AI Hybrid Team Generator

## Scope

This is an additive, read-only team-selection feature for Cricket Performance Manager. It does not modify BA-MACR calculations, rating benchmarks, rating snapshots, Cricket Score Bug, or match scoring.

The existing Teams page calls `POST /api/ai-teams/generate`. The API reads active players and format-specific, tracked career evidence from Neon, creates a provisional team-balancing estimate, and uses a deterministic optimizer to allocate two teams. If a free AI provider is configured, the provider reviews the two candidate teams and returns a structured explanation. AI never assigns players or writes to the database.

## Data integrity

- Player identity is always the database UUID.
- Format is selected explicitly (T10, T20, ODI, TEST or CUSTOM).
- Only rows with the corresponding BA-MACR tracking flag set to TRUE contribute to verified component statistics.
- Missing values remain NULL; they are not converted into zero.
- Official BA-MACR snapshots are read-only inputs and are never changed.
- Provisional team estimates are not official ratings and must not be displayed as BA-MACR scores.
- All-rounder confidence requires both batting and bowling coverage. Wicketkeeper confidence considers batting and keeping/fielding coverage.
- No player names, database UUIDs, birth dates, profile notes or other personal profile fields are sent to the external AI provider. The provider receives pseudonymous team labels and aggregate cricket evidence only.

## Free AI configuration

### Groq (preferred)

Set these backend environment variables:

```env
AI_PROVIDER=groq
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-20b
AI_TIMEOUT_MS=25000
```

Create the key in the Groq developer console and remain within the free developer-tier quota. Provider quotas and model availability can change. The application does not contain a paid-model fallback.

### OpenRouter (alternative)

```env
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your_openrouter_api_key
OPENROUTER_MODEL=provider/model-name:free
AI_TIMEOUT_MS=25000
```

The application rejects OpenRouter model IDs that do not end in `:free`. Select a currently available free model that supports structured JSON output. Free model availability and limits can change.

Do not commit API keys to Git. Add them to the Vercel backend project's server-side Production and Preview environment variables. Redeploy after setting them. Never add them to frontend environment variables or `frontend/assets/js/config.js`.

If no key is configured, the mathematical optimizer still returns teams and the API reports that AI analysis is not configured. If the provider is unavailable, times out, rate-limits, or returns invalid structured data, the optimizer result remains available.

## API

`POST /api/ai-teams/generate`

Request:

```json
{
  "format": "T20"
}
```

Optional `playerIds` can restrict the selection to 2–60 active player UUIDs.

The endpoint is read-only. It returns two team allocations, provisional estimated strengths, evidence-confidence indicators, role/evidence warnings, and optional AI analysis. The endpoint currently supports two teams because the existing Teams page renders two squads.

A basic in-memory per-IP limit allows 10 generation requests per minute per running API instance. For a multi-instance production deployment, replace this with a shared rate limiter before opening the endpoint to wider public traffic. The existing application currently has no authentication middleware; do not treat the rate limiter as user authentication.

## Database prerequisites

The endpoint expects the additive BA-MACR migrations 005 and 006 to be applied because it reads the tracking columns and latest rating snapshots. It does not add or modify database tables.

## Local checks

From the backend directory:

```bash
npm test
npm start
```

Then test the endpoint with:

```bash
curl -X POST http://localhost:4000/api/ai-teams/generate \
  -H "Content-Type: application/json" \
  -d '{"format":"T20"}'
```

## Known prototype boundaries

- Two teams only; multi-team generation is not implemented in this prototype.
- The optimizer is deterministic in its rules but uses randomized candidate order; repeated runs can produce different equally valid allocations.
- Strength estimates are provisional heuristics for team balancing, not scientifically validated predictions.
- The AI provides analysis only. It cannot change team allocation, player data, or official ratings.
- The generated teams are suggestions and are not automatically saved into the existing team membership tables.
- If historical performance rows are not marked as tracked, the optimizer will treat their evidence as unavailable rather than infer validity from nonzero legacy values.
