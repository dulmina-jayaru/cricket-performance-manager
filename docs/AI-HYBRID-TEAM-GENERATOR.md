# Independent Mathematical + AI Player Ratings

## What this adds

This feature is additive. It leaves BA-MACR calculation, BA-MACR benchmark configuration, rating snapshots, the Cricket Score Bug app, and existing manual team assignment endpoints unchanged.

Each generated player has four separate values:

1. **BA-MACR** — latest official snapshot, read-only and displayed separately.
2. **Mathematical rating** — fixed-format cricket-statistics calculation in `assessment.js`.
3. **AI rating** — independent Groq/OpenRouter assessment of raw statistics. The mathematical score is deliberately excluded from the AI request.
4. **Combined selection score** — 50% mathematical + 50% AI, only when both are valid. No fabricated 50/100 is used for missing evidence.

When AI is unavailable, teams can still be allocated using valid mathematical ratings, clearly labelled Mathematical only. When the mathematical evidence is missing or contradictory, an AI score is withheld too. This prevents a model from inventing a rating from absent evidence.

## Data integrity rules

- Player UUID is the identity key.
- Match rows are filtered by selected format and completed match status.
- Verified tracked match aggregates are reconciled against editable career profile totals.
- If profile totals disagree with match totals beyond the tolerance, the affected component is marked CONFLICTED and not scored.
- Profile-only totals are marked PROVISIONAL because career profile columns are not format-scoped. Their confidence is capped at 35 until format-specific records verify them.
- Batting needs runs and balls faced. Bowling needs wickets, runs conceded, and legal balls bowled. Bowling overs are never parsed from decimal display notation.
- All-rounder mathematical rating requires both batting and bowling evidence.
- Wicketkeeper rating requires batting plus keeping/fielding evidence.
- Missing values stay unavailable; a verified zero remains a valid zero.
- AI confidence is capped by the data-derived mathematical evidence confidence.
- AI cannot change team membership, match records, player records, BA-MACR snapshots, or benchmarks.

## Free provider setup

### Groq (recommended)

Set backend-only environment variables in the Vercel project:

```env
AI_PROVIDER=groq
GROQ_API_KEY=<your-private-key>
GROQ_MODEL=openai/gpt-oss-20b
AI_TIMEOUT_MS=25000
```

### OpenRouter (alternative)

```env
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=<your-private-key>
OPENROUTER_MODEL=<currently-available-model:free>
AI_TIMEOUT_MS=25000
```

The backend rejects OpenRouter model IDs that do not end with `:free`. There is no paid-provider fallback. Free model availability and quotas can change.

Never put either API key in frontend JavaScript, a public Vercel variable, or Git.

## Deployment

1. Review and merge the pull request after CI passes.
2. Vercel should deploy the updated backend and static frontend from the merged main branch.
3. Add the provider environment variables above to the backend's Preview environment first. Redeploy the Preview.
4. Test `POST /api/ai-teams/generate` with `{"format":"T20"}`.
5. Confirm each player object returns `mathematical_rating`, `ai_rating`, `combined_selection_score`, `official_rating`, `data_quality`, and evidence warnings.
6. Confirm BA-MACR values match the existing Ratings page and have not changed.
7. After Preview checks, add the same variables to Production and redeploy.

No new database migration is required. The endpoint uses the existing player career columns (migration 004), tracking columns (005), and BA-MACR snapshots (005/006). Ensure those migrations are already applied.

## API

`POST /api/ai-teams/generate`

```json
{ "format": "T20" }
```

Optional `playerIds` selects 2–60 active player UUIDs.

The response includes per-player ratings and evidence, two proposed teams, team averages, warnings, provider status, and the rating policy. Generation is read-only; generated teams are not automatically saved to the existing `team_members` table.

## Validation

From `backend/` run:

```bash
npm test
```

Tests cover available and missing evidence, conflicting career totals, all-rounder completeness, legal-ball bowling calculations, and exactly-once team allocation.

## Limitations

These mathematical benchmarks are transparent initial heuristics, not empirically validated player-performance predictions. AI scores are model assessments, not objective ground truth. Profile totals without format-specific match evidence remain provisional. The system should not be used to claim precise player ability when records are incomplete.
