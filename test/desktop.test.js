import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createApplication } from '../src/application.js';

test('桌面宿主：预览不落盘，确认后由 Settings 按 pi-ai 配置写回四个字段', {
  skip: !process.versions.electron || !process.env.DSH_INSTALL_DIR,
}, async t => {
  const load = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  const { Context } = load('@deepseek-ai/cordis');
  const { Config } = load('@deepseek-ai/dsh-llm-pi-ai');
  const { SettingsForms } = load('@deepseek-ai/dsh-settings');
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  // 不启动真实加载器及旧配置导入，配置编辑器仅操作内存中的模拟条目。
  ctx.provide('loader', { await: () => new Promise(() => {}) });
  const provider = { api: 'openai-responses', apiKeyEnv: 'TEST_KEY', models: [{ id: 'other' }, { id: 'gpt-test', name: '本地名称' }] };
  const config = { providers: { relay: provider } };
  const entry = {
    id: 'llm-pi-ai', options: { id: 'llm-pi-ai', config: structuredClone(config) },
    fiber: { ctx, uid: 1, state: ctx.fiber.state, runtime: { Config }, effectiveConfig: Config(structuredClone(config)) },
  };
  ctx.provide('configEditor', {
    entries: () => [entry],
    configuration: () => [{ entry, inherited: {}, override: entry.options.config }],
    edit(target, change) {
      assert.equal(target, entry);
      const next = change(structuredClone(entry.options.config), {});
      entry.fiber.effectiveConfig = Config(structuredClone(next));
      entry.options.config = next;
    },
  });
  const settings = new SettingsForms(ctx);
  const describeModels = () => settings.describe({ redactSecrets: true })[0];
  const id = 'openai/gpt-test';
  const models = { [id]: { id, limit: { context: 100000, output: 8000 }, modalities: { input: ['text', 'image'] }, reasoning: true } };
  const source = { id: 'gpt-test', canonical_model_id: id, reasoning: true, reasoning_options: [{ type: 'effort', values: ['low', 'high'] }] };
  const api = { openai: { models: { 'gpt-test': source } } };
  const app = createApplication({
    cache: { models, api, version: 'v1', updatedAt: new Date().toISOString() },
    readRelations: () => ({ bodies: {}, sources: {} }),
    describeModels,
    mutateModels: (ns, ops, revision) => settings.mutate(ns, ops, revision),
  });
  const preview = { action: 'preview', provider: 'relay', mode: 'missing' };
  const plan = await app.execute(preview);
  assert.equal(plan.fieldCount, 4);
  assert.deepEqual(entry.options.config, config);
  assert.deepEqual(await app.execute({ action: 'apply', token: plan.token }), { models: 1, fields: 4 });
  const expected = structuredClone(config);
  Object.assign(expected.providers.relay.models[1], {
    contextWindow: 100000, maxTokens: 8000, input: ['text', 'image'], reasoningEfforts: { low: 'low', high: 'high' },
  });
  assert.deepEqual(entry.options.config, expected);
  assert.equal(describeModels().revision, 1);
  assert.equal((await app.execute(preview)).fieldCount, 0);
});
