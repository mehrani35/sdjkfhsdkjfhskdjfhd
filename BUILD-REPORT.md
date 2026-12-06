# Build report — Railway Gateway v0.3.0

- Added authenticated `POST /api/v1/computer/step` using Gemini's `computer_use` desktop environment.
- Enabled prompt-injection detection and Deep/Ultra → HIGH thinking mapping.
- Added `computerUse: true` and `computerModel` to the authenticated config response.
- Computer Use prefers Worker 10 and fails over to other configured numbered keys for recoverable service/key failures.
- Preserved the ten-worker specialist queue, elastic task scheduling, and persistent `/data` worker state.
- Preserved `I_GATEWAY_SECRET`, `AI_GATEWAY_SECRET`, and `APP_ACCESS_TOKEN` secret compatibility.
- No Gemini API keys or gateway secret are included in this package.

## Verification

- `node --check server.js`: passed.
- `npm test`: 12/12 passed, including mocked Computer Use request and endpoint behavior.
- Live Computer Use generation, per-key access/quota, and the user's Windows Roblox Studio session were not exercised in this build environment.
