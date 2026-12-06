import test from 'node:test';
import { resolveGatewaySecret } from '../server.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import {
  buildComputerUseRequest,
  buildTaskInput,
  buildTeamWorkerPrompt,
  chooseWorker,
  createAppServer,
  getConfiguredWorkers,
  interactionText,
  normaliseRole,
  secureTokenEqual,
  WORKER_DEFINITIONS
} from '../server.js';

const originalEnv = { ...process.env };
function restoreEnv() {
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  for (const [key, value] of Object.entries(originalEnv)) process.env[key] = value;
}
function setTenKeys() {
  for (let i = 1; i <= 10; i++) process.env[`GEMINI_API_KEY_${i}`] = `test-worker-key-${i}`;
}

 test('Deep mode prompt requires small verifiable tasks and no false claims', () => {
  const prompt = buildTaskInput({ taskType: 'plan', prompt: 'Make a small obby', mode: 'deep', gameLanguage: 'en', projectContext: '', role: 'planner', workerId: 1 });
  assert.match(prompt, /small vertical slice/i);
  assert.match(prompt, /Never claim you operated Roblox Studio/i);
  assert.match(prompt, /English \(en\)/);
  assert.match(prompt, /lead game planner and architect/i);
});

test('team worker prompt gives each specialty a bounded implementation assignment', () => {
  const prompt = buildTeamWorkerPrompt({
    assignment: { id: 2, role: 'world_builder', title: 'World construction', objective: 'Build the actual environment geometry.' },
    projectName: 'Tiny Obby', projectPrompt: 'Build a five platform obby.', mode: 'deep', gameLanguage: 'en'
  });
  assert.match(prompt, /Worker 2/);
  assert.match(prompt, /actual environment geometry/i);
  assert.match(prompt, /complete, runnable Luau blocks/i);
  assert.match(prompt, /Do not claim Roblox Studio was operated/i);
});

test('Persian mode is applied to in-game text only', () => {
  const prompt = buildTaskInput({ taskType: 'plan', prompt: 'یک بازی ساده بساز', mode: 'normal', gameLanguage: 'fa', projectContext: '', role: 'ui', workerId: 5 });
  assert.match(prompt, /Persian \(fa\)/);
  assert.match(prompt, /Roblox UI\/UX/i);
});

test('continue prompt tells model not to restart completed work', () => {
  const prompt = buildTaskInput({ taskType: 'continue', prompt: 'Continue the shop system', mode: 'ultra', gameLanguage: 'en', projectContext: 'shop is half done', role: 'generalist', workerId: 10 });
  assert.match(prompt, /Do not restart completed work/i);
  assert.match(prompt, /shop is half done/);
});

test('worker role aliases route tasks to the correct specialist', () => {
  assert.equal(normaliseRole('world'), 'world_builder');
  assert.equal(normaliseRole('Luau'), 'programmer');
  assert.equal(normaliseRole('image'), 'assets');
  assert.equal(normaliseRole(undefined, 'continue'), 'generalist');
  assert.equal(normaliseRole(undefined, 'plan'), 'planner');
});

test('ten named worker slots use the requested environment variable names', () => {
  assert.equal(WORKER_DEFINITIONS.length, 10);
  assert.equal(WORKER_DEFINITIONS[0].envKey, 'GEMINI_API_KEY_1');
  assert.equal(WORKER_DEFINITIONS[9].envKey, 'GEMINI_API_KEY_10');
  setTenKeys();
  const workers = getConfiguredWorkers();
  assert.equal(workers.filter(w => w.apiKey).length, 10);
  assert.equal(workers[4].role, 'ui');
  restoreEnv();
});

test('elastic scheduler borrows an idle specialist but protects a role with queued work', () => {
  setTenKeys();
  const workers = getConfiguredWorkers();
  const tasks = {
    busyProgrammer: { status: 'in_progress', workerId: 3, role: 'programmer' },
    uiWaiting: { status: 'queued', workerId: null, role: 'ui' }
  };
  const selected = chooseWorker({ workers, role: 'programmer', tasks, workerStats: {}, now: Date.now(), maxConcurrency: 1 });
  assert.equal(selected.id, 10, 'reserve worker 10 should be used before borrowing a specialist');

  tasks.reserveBusy = { status: 'in_progress', workerId: 10, role: 'programmer' };
  const borrowed = chooseWorker({ workers, role: 'programmer', tasks, workerStats: {}, now: Date.now(), maxConcurrency: 1 });
  assert.equal(borrowed.id, 1, 'an idle planner can be borrowed when its own planner queue is empty');
  assert.notEqual(borrowed.id, 5, 'UI specialist must remain reserved while UI has queued work');
  restoreEnv();
});

test('interaction text can be extracted from REST steps', () => {
  const text = interactionText({ steps: [
    { type: 'thought', content: [{ type: 'text', text: 'hidden' }] },
    { type: 'model_output', content: [{ type: 'text', text: 'Plan part 1' }, { type: 'text', text: 'Plan part 2' }] }
  ] });
  assert.equal(text, 'Plan part 1\nPlan part 2');
});

test('access token comparison handles matching and mismatching values', () => {
  assert.equal(secureTokenEqual('alpha-secret', 'alpha-secret'), true);
  assert.equal(secureTokenEqual('alpha-secret', 'beta-secret'), false);
  assert.equal(secureTokenEqual(undefined, 'alpha-secret'), false);
});

test('HTTP API reports ten workers, assigns the specialist key, and persists queued tasks', async t => {
  restoreEnv();
  process.env.APP_ACCESS_TOKEN = 'test-app-token';
  process.env.GEMINI_API_KEY_1 = 'test-worker-key-1';
  process.env.GEMINI_API_KEY_2 = 'test-worker-key-2';
  process.env.GEMINI_API_KEY_3 = 'test-worker-key-3';
  process.env.GEMINI_API_KEY_10 = 'test-worker-key-10';
  process.env.GEMINI_MODEL = 'gemini-test-model';
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mehts-worker-pool-'));
  t.after(async () => { await rm(dataDir, { recursive: true, force: true }); restoreEnv(); });

  const originalFetch = globalThis.fetch;
  const seenKeys = [];
  globalThis.fetch = async (url, options = {}) => {
    const apiKey = options.headers['x-goog-api-key'];
    seenKeys.push(apiKey);
    assert.match(String(url), /generativelanguage\.googleapis\.com/);
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      assert.equal(body.background, true);
      assert.equal(body.model, 'gemini-test-model');
      assert.match(body.input, /worlds and maps/i);
      return new Response(JSON.stringify({ id: `v1_${apiKey.replaceAll('-', '')}_abc`, status: 'in_progress', model: body.model }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: 'v1_poll_result_123', status: 'completed', model: 'gemini-test-model',
      steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Test world plan result' }] }]
    }), { status: 200 });
  };

  const server = createAppServer({ dataDir, startScheduler: false, pollIntervalMs: 1000 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); globalThis.fetch = originalFetch; });
  const port = server.address().port;
  const request = (method, urlPath, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers: {
      ...(body ? { 'content-type': 'application/json' } : {}), ...headers
    } }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => raw += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });

  const health = await request('GET', '/health');
  assert.equal(health.data.workersTotal, 10);
  assert.equal(health.data.workersConfigured, 4);

  const noAuth = await request('GET', '/api/v1/workers');
  assert.equal(noAuth.status, 401);
  const headers = { authorization: 'Bearer test-app-token' };
  const roster = await request('GET', '/api/v1/workers', { headers });
  assert.equal(roster.data.workers.length, 10);
  assert.equal(roster.data.workers[1].envKey, 'GEMINI_API_KEY_2');
  assert.equal(JSON.stringify(roster.data).includes('test-worker-key'), false, 'API must never expose API keys');

  const created = await request('POST', '/api/v1/tasks', {
    headers,
    body: { taskType: 'plan', role: 'world', prompt: 'Build a simple green island map', mode: 'deep', gameLanguage: 'en' }
  });
  assert.equal(created.status, 202);
  assert.equal(created.data.role, 'world_builder');
  await server.gateway.scheduler.pump();
  assert.ok(seenKeys.includes('test-worker-key-2'), 'world tasks should use worker 2 specialist key');

  const stateAfterStart = await request('GET', `/api/v1/tasks/${created.data.taskId}`, { headers });
  assert.equal(stateAfterStart.data.workerId, 2);
  assert.equal(stateAfterStart.data.status, 'in_progress');

  server.gateway.store.state.tasks[created.data.taskId].nextPollAt = new Date(Date.now() - 1000).toISOString();
  await server.gateway.scheduler.pump();
  const completed = await request('GET', `/api/v1/tasks/${created.data.taskId}`, { headers });
  assert.equal(completed.data.status, 'completed');
  assert.equal(completed.data.outputText, 'Test world plan result');

  const config = await request('GET', '/api/v1/config', { headers });
  assert.equal(config.data.workersConfigured, 4);
  assert.equal(config.data.workerPoolStrategy, 'specialist-first-elastic-borrowing');
});

test('gateway secret accepts preferred and backwards-compatible variable names', () => {
  assert.equal(resolveGatewaySecret({ I_GATEWAY_SECRET: 'new-secret', APP_ACCESS_TOKEN: 'legacy' }), 'new-secret');
  assert.equal(resolveGatewaySecret({ AI_GATEWAY_SECRET: 'ai-secret' }), 'ai-secret');
  assert.equal(resolveGatewaySecret({ APP_ACCESS_TOKEN: 'legacy' }), 'legacy');
});


test('Computer Use request targets the Windows desktop with prompt-injection detection and high thinking', () => {
  const request = buildComputerUseRequest([
    { role: 'user', parts: [{ text: 'Build and test a small Roblox game.' }, { inlineData: { mimeType: 'image/jpeg', data: 'AA==' } }] }
  ], 'ultra');
  assert.equal(request.tools[0].computer_use.environment, 'ENVIRONMENT_DESKTOP');
  assert.equal(request.tools[0].computer_use.enable_prompt_injection_detection, true);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel, 'HIGH');
  assert.equal(request.generationConfig.maxOutputTokens, 8192);
  assert.equal(request.contents[0].parts[1].inlineData.mimeType, 'image/jpeg');
});

test('Computer Use endpoint sends the screen context to the reserve Worker 10 and returns a desktop action', async t => {
  restoreEnv();
  for (let i = 1; i <= 10; i++) delete process.env[`GEMINI_API_KEY_${i}`];
  process.env.APP_ACCESS_TOKEN = 'computer-test-secret';
  process.env.GEMINI_API_KEY_10 = 'computer-worker-10-key';
  process.env.GEMINI_MODEL = 'gemini-3.8-flash';
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mehran-computer-use-test-'));
  t.after(async () => { await rm(dataDir, { recursive: true, force: true }); restoreEnv(); });

  const originalFetch = globalThis.fetch;
  let capturedRequest = null;
  globalThis.fetch = async (url, options = {}) => {
    assert.match(String(url), /models\/gemini-3\.8-flash:generateContent/);
    assert.equal(options.headers['x-goog-api-key'], 'computer-worker-10-key');
    capturedRequest = JSON.parse(options.body);
    return new Response(JSON.stringify({
      candidates: [{
        content: { role: 'model', parts: [{ functionCall: { name: 'click', args: { x: 420, y: 310, intent: 'Focus the Roblox Studio viewport.' }, id: 'computer-call-1' } }] },
        finishReason: 'STOP'
      }],
      usageMetadata: { promptTokenCount: 123, candidatesTokenCount: 8, totalTokenCount: 131 }
    }), { status: 200 });
  };

  const server = createAppServer({ dataDir, startScheduler: false, pollIntervalMs: 1000 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); globalThis.fetch = originalFetch; });
  const port = server.address().port;
  const request = (method, urlPath, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers: {
      ...(body ? { 'content-type': 'application/json' } : {}), ...headers
    } }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => raw += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });

  const headers = { authorization: 'Bearer computer-test-secret' };
  const contents = [{ role: 'user', parts: [
    { text: 'Build a simple obby in Roblox Studio. Use the screenshot and perform the next UI action.' },
    { inlineData: { mimeType: 'image/jpeg', data: 'AA==' } }
  ] }];
  const result = await request('POST', '/api/v1/computer/step', { headers, body: { contents, mode: 'ultra' } });
  assert.equal(result.status, 200);
  assert.equal(result.data.workerId, 10);
  assert.equal(result.data.model, 'gemini-3.8-flash');
  assert.equal(result.data.candidate.content.parts[0].functionCall.name, 'click');
  assert.equal(capturedRequest.tools[0].computer_use.environment, 'ENVIRONMENT_DESKTOP');
  assert.equal(capturedRequest.generationConfig.thinkingConfig.thinkingLevel, 'HIGH');
  assert.equal(capturedRequest.contents[0].parts[1].inlineData.data, 'AA==');
});

test('shared worker workspace synchronizes project context, tasks, handoffs and exposes a compact team board', async t => {
  restoreEnv();
  process.env.I_GATEWAY_SECRET = 'workspace-test-secret';
  for (let i = 1; i <= 10; i++) process.env[`GEMINI_API_KEY_${i}`] = `workspace-worker-key-${i}`;
  process.env.GEMINI_MODEL = 'gemini-workspace-test';
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mehran-worker-workspace-'));
  t.after(async () => { await rm(dataDir, { recursive: true, force: true }); restoreEnv(); });

  const originalFetch = globalThis.fetch;
  const capturedInputs = [];
  let callNumber = 0;
  globalThis.fetch = async (url, options = {}) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com/);
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      capturedInputs.push({ key: options.headers['x-goog-api-key'], input: body.input });
      callNumber += 1;
      return new Response(JSON.stringify({ id: `workspace_interaction_${callNumber}`, status: 'in_progress', model: body.model }), { status: 200 });
    }
    const id = decodeURIComponent(String(url).split('/').at(-1));
    return new Response(JSON.stringify({
      id, status: 'completed', model: 'gemini-workspace-test',
      steps: [{ type: 'model_output', content: [{ type: 'text', text: `Worker completed deliverable ${id}. Shared output for the next specialist.` }] }]
    }), { status: 200 });
  };

  const server = createAppServer({ dataDir, startScheduler: false, maxConcurrency: 1 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); globalThis.fetch = originalFetch; });
  const port = server.address().port;
  const request = (method, urlPath, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers
    } }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => raw += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
  const headers = { authorization: 'Bearer workspace-test-secret' };

  const config = await request('GET', '/api/v1/config', { headers });
  assert.equal(config.data.workerWorkspaceBridge, true);
  assert.equal(config.data.structuredDiagnostics, true);
  assert.equal(config.data.workspaceContextLimit, 100000);

  const upload = await request('PUT', '/api/v1/workspaces/skybound-crystal-quest', {
    headers,
    body: {
      name: 'Skybound: Crystal Quest',
      summary: 'Four area fantasy adventure with crystals, quests and upgrades.',
      projectPrompt: 'Build a polished adventure simulator.',
      context: 'WORLD ARCHITECTURE: central hub, Emerald Island, Ember Island, Frost Island. Keep every model under Workspace.SkyboundWorld.',
      gameLanguage: 'en', thinkingMode: 'deep',
      tasks: [{ title: 'Build island geometry', status: 'pending' }, { title: 'Create crystal mechanics', status: 'pending' }]
    }
  });
  assert.equal(upload.status, 200);
  assert.equal(upload.data.workspace.revision, 1);
  assert.equal(upload.data.workspace.contextCharacters > 40, true);

  const firstTask = await request('POST', '/api/v1/workspaces/skybound-crystal-quest/tasks', {
    headers,
    body: { role: 'world_builder', prompt: 'Build the central hub and island geometry.', priority: 8 }
  });
  assert.equal(firstTask.status, 202);
  assert.equal(firstTask.data.workspaceId, 'skybound-crystal-quest');
  assert.equal(firstTask.data.workspaceRevision, 1);

  await server.gateway.scheduler.pump();
  assert.equal(capturedInputs.length, 1);
  assert.equal(capturedInputs[0].key, 'workspace-worker-key-2');
  assert.match(capturedInputs[0].input, /WORLD ARCHITECTURE/);
  const taskRecord = server.gateway.store.state.tasks[firstTask.data.taskId];
  taskRecord.nextPollAt = new Date(Date.now() - 1000).toISOString();
  await server.gateway.scheduler.pump();
  assert.equal(taskRecord.status, 'completed');
  assert.equal(server.gateway.store.state.workspaces['skybound-crystal-quest'].handoffs.length, 1);

  const secondTask = await request('POST', '/api/v1/workspaces/skybound-crystal-quest/tasks', {
    headers,
    body: { role: 'programmer', prompt: 'Implement the first world service using the worker handoff.', priority: 7 }
  });
  assert.equal(secondTask.status, 202);
  await server.gateway.scheduler.pump();
  assert.match(capturedInputs[1].input, /RECENT WORKER HANDOFFS/);
  assert.match(capturedInputs[1].input, /Worker completed deliverable/);

  const board = await request('GET', '/api/v1/workspaces/skybound-crystal-quest/board', { headers });
  assert.equal(board.status, 200);
  assert.equal(board.data.workspace.name, 'Skybound: Crystal Quest');
  assert.equal(board.data.tasks.length, 2);
  assert.equal(board.data.handoffs.length, 1);
  assert.equal(board.data.workers.length, 10);
  assert.equal(board.data.workers[1].tasks.length, 1);
});

test('team run dispatches all ten workers in parallel and Worker 10 integrates their handoffs', async t => {
  restoreEnv();
  process.env.I_GATEWAY_SECRET = 'team-run-test-secret';
  for (let i = 1; i <= 10; i++) process.env[`GEMINI_API_KEY_${i}`] = `team-worker-key-${i}`;
  process.env.GEMINI_MODEL = 'gemini-team-test';
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mehran-team-run-'));
  t.after(async () => { await rm(dataDir, { recursive: true, force: true }); restoreEnv(); });

  const originalFetch = globalThis.fetch;
  const submitted = [];
  globalThis.fetch = async (url, options = {}) => {
    const apiKey = options.headers['x-goog-api-key'];
    const workerId = Number(String(apiKey).match(/key-(\d+)$/)?.[1] || 0);
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      submitted.push({ workerId, body });
      return new Response(JSON.stringify({ id: `team_interaction_${workerId}`, status: 'in_progress', model: body.model }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: `team_interaction_${workerId}`, status: 'completed', model: 'gemini-team-test',
      steps: [{ type: 'model_output', content: [{ type: 'text', text: `Worker ${workerId} completed a concrete deliverable with Luau code and handoff.` }] }]
    }), { status: 200 });
  };

  const server = createAppServer({ dataDir, startScheduler: false, maxConcurrency: 1 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); globalThis.fetch = originalFetch; });
  const port = server.address().port;
  const request = (method, urlPath, body) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers: {
      authorization: 'Bearer team-run-test-secret', ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    } }, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
    });
    req.on('error', reject); if (body !== undefined) req.end(JSON.stringify(body)); else req.end();
  });

  const workspaceId = 'tiny-obby-team';
  const upload = await request('PUT', `/api/v1/workspaces/${workspaceId}`, {
    name: 'Tiny Obby', summary: 'A beginner obstacle course.', projectPrompt: 'Build a five platform obby.',
    context: 'Existing local project checkpoint: clean Baseplate.', gameLanguage: 'en', thinkingMode: 'deep'
  });
  assert.equal(upload.status, 200);

  const started = await request('POST', `/api/v1/workspaces/${workspaceId}/team-runs`, {
    prompt: 'Build a complete beginner Tiny Obby with five platforms, spawn and finish.', mode: 'deep', gameLanguage: 'en'
  });
  assert.equal(started.status, 202);
  assert.equal(started.data.assignedWorkers.length, 10);
  assert.deepEqual(started.data.assignedWorkers.map(item => item.assignedWorkerId), [1,2,3,4,5,6,7,8,9,10]);

  await server.gateway.scheduler.pump();
  assert.equal(submitted.length, 10, 'all ten worker interactions should be submitted during the same scheduler pump');
  assert.deepEqual(submitted.map(item => item.workerId).sort((a,b) => a-b), [1,2,3,4,5,6,7,8,9,10]);
  for (let id = 1; id <= 10; id++) {
    const task = Object.values(server.gateway.store.state.tasks).find(item => item.assignedWorkerId === id && item.teamStage === 'parallel');
    assert.equal(task.status, 'in_progress');
    assert.equal(task.workerId, id);
  }

  for (const task of Object.values(server.gateway.store.state.tasks)) task.nextPollAt = new Date(Date.now() - 1000).toISOString();
  await server.gateway.scheduler.pump();
  const batch = server.gateway.store.state.teamRuns[started.data.teamRunId];
  assert.equal(batch.stage, 'integration');
  assert.ok(batch.integrationTaskId, 'Worker 10 integration task should be created after the parallel wave');
  assert.equal(Object.keys(server.gateway.store.state.tasks).length, 11);

  await server.gateway.scheduler.pump();
  const integrationTask = server.gateway.store.state.tasks[batch.integrationTaskId];
  assert.equal(integrationTask.status, 'in_progress');
  assert.equal(integrationTask.workerId, 10);
  assert.equal(submitted.length, 11);
  assert.equal(submitted.at(-1).workerId, 10);
  assert.match(submitted.at(-1).body.input, /WORKER 1 \/ planner/i);
  assert.match(submitted.at(-1).body.input, /WORKER 9 \/ debugging/i);

  integrationTask.nextPollAt = new Date(Date.now() - 1000).toISOString();
  await server.gateway.scheduler.pump();
  assert.equal(batch.status, 'completed');
  assert.equal(batch.stage, 'finished');
  assert.match(batch.finalOutputText, /Worker 10 completed a concrete deliverable/);

  const teamStatus = await request('GET', `/api/v1/workspaces/${workspaceId}/team-runs?id=${encodeURIComponent(batch.id)}`);
  assert.equal(teamStatus.status, 200);
  assert.equal(teamStatus.data.teamRun.status, 'completed');
  assert.equal(teamStatus.data.teamRun.completedTasks, 11);
});

test('oversized workspace context returns a structured 413 diagnostic with recovery hint', async t => {
  restoreEnv();
  process.env.I_GATEWAY_SECRET = 'diagnostics-test-secret';
  process.env.GEMINI_API_KEY_1 = 'diagnostics-worker-key';
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mehran-gateway-diagnostics-'));
  t.after(async () => { await rm(dataDir, { recursive: true, force: true }); restoreEnv(); });
  const server = createAppServer({ dataDir, startScheduler: false });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); });
  const port = server.address().port;
  const request = (method, urlPath, body) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers: { authorization: 'Bearer diagnostics-test-secret', 'content-type': 'application/json' } }, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
    });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  const rejected = await request('PUT', '/api/v1/workspaces/test-workspace', { name: 'Oversized', context: 'X'.repeat(100001) });
  assert.equal(rejected.status, 413);
  assert.equal(rejected.data.code, 'WORKSPACE_CONTEXT_TOO_LONG');
  assert.equal(rejected.data.stage, 'workspace-upload');
  assert.ok(rejected.data.requestId);
  assert.match(rejected.data.hint, /store large source files locally/i);
  const diagnostics = await new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: '/api/v1/diagnostics', headers: { authorization: 'Bearer diagnostics-test-secret' } }, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve(JSON.parse(raw)));
    }).on('error', reject);
  });
  assert.equal(diagnostics.summary.byCode.WORKSPACE_CONTEXT_TOO_LONG, 1);
  assert.equal(diagnostics.summary.recent[0].requestId, rejected.data.requestId);
});
