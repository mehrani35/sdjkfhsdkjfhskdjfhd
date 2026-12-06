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
  assert.equal(request.generationConfig.maxOutputTokens, 4096);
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
