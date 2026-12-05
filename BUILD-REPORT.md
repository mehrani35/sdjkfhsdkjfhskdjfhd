# Build report — Railway Gateway v0.2.1

- Added `I_GATEWAY_SECRET` as the preferred Authorization secret variable.
- Backward compatible with `AI_GATEWAY_SECRET` and existing `APP_ACCESS_TOKEN` deployments.
- Health `configured` flag now checks the resolved secret alias.
- Kept the 10 numbered Gemini workers, dynamic assignment, queue persistence and API routes.
- No Gemini API keys or gateway secret are included in this package.


## Windows client connection note

The matching Windows client is `MehranAIBuilder-Windows-Client-v0.2.0.zip`. It calls this gateway for health/config/workers, Planner tasks, task polling, Resume, and specialist tasks. It stores Gemini responses on the local PC. Direct Studio input automation is not included in that client milestone yet.

## Automated verification
- `node --check server.js`: passed.
- `npm test`: 10/10 tests passed, including preferred and legacy gateway-secret names.
- Tests use mocked Gemini responses and do not consume real Gemini quota.
