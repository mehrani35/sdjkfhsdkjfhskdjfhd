# Mehran AI Builder — Railway Gateway v0.2.0

Railway-hosted Gemini gateway with a ten-worker specialist pool, elastic worker borrowing, failover, and a persistent task queue. See `README-FA.md` for the full deployment guide in Persian.

Quick start:
1. Deploy this folder from GitHub to Railway.
2. Set `GEMINI_API_KEY_1` through `GEMINI_API_KEY_10` as available, plus `I_GATEWAY_SECRET` and `GEMINI_MODEL`.
3. Attach a Railway Volume at `/data` and set `DATA_DIR=/data` for persistent queue state.
4. Check `/health` and authenticated `/api/v1/workers`.
5. Run `npm test` locally before deployment.

The desktop orchestrator must split a large game request into specialist subtasks and submit each task with its `role`. The gateway schedules each submitted subtask; it does not yet split one prompt automatically. Multiple keys from the same Google project do not multiply that project's quota. Real desktop control, Windows client integration, and actual image-generation integration are not included in this gateway package.


Gateway secret compatibility: v0.2.1 accepts `I_GATEWAY_SECRET` (preferred), `AI_GATEWAY_SECRET`, and the legacy `APP_ACCESS_TOKEN`.
