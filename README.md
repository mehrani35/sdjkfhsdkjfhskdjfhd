# Mehran AI Builder — Railway Gateway v0.3.0

Railway-hosted Gemini gateway with ten specialist API key slots and a new authenticated Computer Use step endpoint for the Windows desktop agent.

## Required upgrade for autonomous Studio control

The Windows v0.3.0 client requires `POST /api/v1/computer/step` and `/api/v1/config` → `computerUse: true`. Those features are not present in the 0.2.x Gateway. Deploy this v0.3.0 package before starting the desktop agent.

## Variables

Keep `GEMINI_API_KEY_1` through `GEMINI_API_KEY_10`, your current shared gateway secret, and `GEMINI_MODEL=gemini-3.8-flash`. `I_GATEWAY_SECRET` is preferred; `AI_GATEWAY_SECRET` and legacy `APP_ACCESS_TOKEN` remain accepted. `GEMINI_COMPUTER_MODEL` is an optional Computer Use model override and defaults to `GEMINI_MODEL`.

Keep the Railway Volume mounted at `/data` and `DATA_DIR=/data`. Do not remove the existing volume when redeploying. Multiple keys from one Google project do not multiply that project's quota.

## Deploy

Replace the repository root with this folder's contents and redeploy. Railway injects `PORT`; `railway.json` defines the start command and `/health` check. Use one replica for the file-backed queue.

## Computer Use API

`POST /api/v1/computer/step` is authenticated with `Authorization: Bearer <gateway-secret>`. It forwards the screenshot-containing Gemini conversation to the Computer Use desktop environment, enables prompt-injection detection and returns the model candidate/function calls. The local Windows client executes each action, captures the next screenshot, and sends the result on the next step. Railway does not control the user's desktop by itself.

Worker 10 is preferred for Computer Use, with configured keys used as failovers for recoverable API errors. This is one sequential desktop agent, not ten concurrent mouse/keyboard agents. The ten specialist task queue remains available separately.

Run `npm test`. Tests mock Gemini network requests and do not verify real API quota or live Windows desktop actions.
