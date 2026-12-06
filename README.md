# Mehran AI Builder — Railway Gateway v0.3.3

Railway-hosted Gemini gateway with coordinated ten-worker team runs, a persistent shared workspace, background Interactions, Computer Use, and structured diagnostics.

## Why upgrade

Older clients could submit one Planner task, so only Worker 1 ran. Gateway v0.3.3 adds a Team Run endpoint that creates ten distinct, pinned specialist tasks in parallel. After all first-wave tasks reach a final state, Worker 10 receives a separate integration task with the specialist handoffs. Windows Client v0.3.8 upgrades legacy Worker-1-only projects when the user presses Resume.

## Worker key map

| Environment variable | Worker responsibility |
|---|---|
| `GEMINI_API_KEY_1` | Planner / architecture |
| `GEMINI_API_KEY_2` | World builder / environment |
| `GEMINI_API_KEY_3` | Luau programmer |
| `GEMINI_API_KEY_4` | Gameplay mechanics |
| `GEMINI_API_KEY_5` | UI / localization |
| `GEMINI_API_KEY_6` | Visual effects / assets |
| `GEMINI_API_KEY_7` | Economy / progression |
| `GEMINI_API_KEY_8` | QA / testing |
| `GEMINI_API_KEY_9` | Debugging / optimization |
| `GEMINI_API_KEY_10` | Integration / reserve |

## Railway Variables

Configure all ten API keys in Railway Variables. Also preserve:

```env
I_GATEWAY_SECRET=your-existing-secret
GEMINI_MODEL=gemini-3.8-flash
GEMINI_COMPUTER_MODEL=gemini-3.8-flash
DATA_DIR=/data
WORKER_MAX_CONCURRENCY=1
WORKER_MAX_FAILOVERS=9
WORKER_POLL_INTERVAL_MS=5000
ALLOWED_ORIGINS=*
```

`APP_ACCESS_TOKEN` and `AI_GATEWAY_SECRET` remain accepted as backward-compatible secret names. Preserve the existing Railway Volume mounted at `/data`. Never commit API keys to Git or place them in the Windows client.

Ten keys do not multiply a shared Google project's quota. Each worker sends a separate request, but project/model quotas may still be shared. Rate-limit errors are tracked per worker.

## Deploy

1. Replace the repository contents with `Railway-Gateway/` from this archive.
2. Preserve all ten keys, the gateway secret, model variables, and `/data` volume.
3. Deploy.
4. `GET /health` should report `version: 0.3.3`.
5. Connect Windows Client v0.3.8 and use **Test Railway Connection**.

Railway injects `PORT`; the server binds to `0.0.0.0`. Use one replica for this file-backed queue.

## Team Run lifecycle

1. The Windows client uploads the project snapshot once to `PUT /api/v1/workspaces/:id`.
2. `POST /api/v1/workspaces/:id/team-runs` creates ten tasks with `assignedWorkerId` 1 through 10.
3. The scheduler dispatches the ten independent Gemini requests concurrently and polls each background Interaction separately.
4. Once every first-wave task is completed, failed, or cancelled, Worker 10 receives a final integration task containing the specialist handoffs.
5. The client polls `GET /api/v1/workspaces/:id/team-runs?id=<teamRunId>` and does not start the local Studio agent until integration is complete.

A completed Gemini task means only that the model response completed. It does not mean code ran in Studio or that the game was tested/saved. Those actions require the local Windows Desktop Agent.

## API routes

- `POST /api/v1/workspaces/:id/team-runs` — create a ten-worker coordinated run.
- `GET /api/v1/workspaces/:id/team-runs?id=<teamRunId>` — inspect run, tasks, handoffs, and integration output.
- `GET /api/v1/workspaces/:id/board` — inspect workers, queued/active tasks, and shared handoffs.

All protected routes require `Authorization: Bearer <I_GATEWAY_SECRET>`.

## Diagnostics

Each failure is recorded with code, stage, HTTP/upstream status, request ID, worker ID, model, task ID, workspace ID, and a recovery hint. Common codes include `WORKER_KEY_MISSING`, `GEMINI_KEY_REJECTED`, `GEMINI_RATE_LIMIT`, `GEMINI_MODEL_NOT_FOUND`, `GEMINI_TIMEOUT`, and `PROJECT_CONTEXT_TOO_LONG`.

If only Worker 1 appears active, inspect the POST Team Run response: it must contain ten `assignedWorkers` with IDs 1–10. Then check the Worker Board for a common `teamRunId` and distinct `assignedWorkerId` values.

## Tests

```bash
npm test
```

The parallel Team Run test uses a mocked Gemini API and verifies that all ten distinct keys are called and Worker 10 integrates after the first wave. This does not verify live key validity or real Gemini quota.
