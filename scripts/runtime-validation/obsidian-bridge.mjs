import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { chromium } from 'playwright';
import { resolveActiveVaultPath, validateObsidianVaultPath } from './runtime-validation-utils.mjs';

const PLUGIN_ID = 'leaf-search';
const SCENARIOS_PATH = path.join(process.cwd(), 'scripts/runtime-validation/in-vault-scenarios.cjs');
const DEFAULT_CLI_CWD = os.tmpdir();
const pendingObsidianProcesses = new Set();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Runs one Obsidian CLI command and tracks it for cancellation. */
export function execObsidian(args, { cwd = DEFAULT_CLI_CWD, timeout = 30000 } = {}) {
  const obsidianCli = process.env.OBSIDIAN_CLI || 'obsidian';
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = execFile(obsidianCli, args, { cwd, timeout }, (err, stdout, stderr) => {
        pendingObsidianProcesses.delete(child);
        if (err) {
          reject(new Error(`Obsidian CLI error: ${err.message} (stderr: ${stderr})`));
        } else {
          resolve(stdout.trim());
        }
      });
      pendingObsidianProcesses.add(child);
    } catch (err) {
      reject(err);
    }
  });
}

/** Stops every CLI process still owned by the current validation run. */
export function cancelPendingObsidianCommands() {
  for (const child of pendingObsidianProcesses) {
    try {
      child.kill('SIGKILL');
    } catch {}
  }
  pendingObsidianProcesses.clear();
}

/** Returns the validated path of the vault active in Obsidian. */
export async function getActiveVaultPath(runCommand = execObsidian) {
  const output = await runCommand(['vault', 'info=path']);
  return validateObsidianVaultPath(resolveActiveVaultPath(output));
}

/** Binds CLI commands to one validated vault directory. */
export function createVaultCommandRunner(vaultPath, execute = execObsidian) {
  const runner = (args, timeout = 30000) => execute(args, { cwd: vaultPath, timeout });
  if (execute === execObsidian) {
    runner.cancelPending = cancelPendingObsidianCommands;
  }
  return runner;
}

/** Enables and reloads LeafSearch before runtime scenarios begin. */
export async function prepareRuntimePlugin(runCommand = execObsidian) {
  await runCommand(['plugins:restrict', 'off']);
  await runCommand(['plugin:enable', `id=${PLUGIN_ID}`]);
  await runCommand(['plugin:reload', `id=${PLUGIN_ID}`]);
}

let taskCounter = 0;

/** Runs an in-window scenario through temporary task and result files. */
export async function dispatchScenario(runCommand, methodName, ...args) {
  const taskId = `${Date.now()}_${++taskCounter}_${Math.random().toString(36).slice(2, 7)}`;
  const taskFile = `/tmp/ls_task_${taskId}.json`;
  const resultFile = `/tmp/ls_result_${taskId}.json`;

  const taskPayload = {
    methodName,
    args,
    resultPath: resultFile,
  };

  fs.writeFileSync(taskFile, JSON.stringify(taskPayload), 'utf8');

  const inWindowCode = `(() => {
    try {
      const fs = require('fs');
      const content = fs.readFileSync(${JSON.stringify(SCENARIOS_PATH)}, 'utf8');
      const fn = new Function('require', 'module', 'exports', 'window', 'document', 'process', content);
      const m = { exports: {} };
      fn(require, m, m.exports, window, document, process);
      void m.exports.executeTask(${JSON.stringify(taskFile)});
    } catch(e) {
      require('fs').writeFileSync(${JSON.stringify(resultFile)}, JSON.stringify({ ok: false, error: e.message, stack: e.stack }), 'utf8');
    }
  })()`;

  const sendDispatch = async () => {
    try {
      const dispatchPromise = runCommand(['eval', `code=${inWindowCode}`], 10000);
      void Promise.resolve(dispatchPromise).catch(() => {});
    } catch {}
  };

  const cancelPendingCommands = () => {
    if (typeof runCommand.cancelPending === 'function') {
      runCommand.cancelPending();
    }
  };

  await sendDispatch();

  // Redispatch periodically because an Obsidian reload can drop the first request.
  const start = Date.now();
  const timeoutMs = 600000;
  let lastDispatchTime = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(resultFile)) {
      await sleep(50);
      const raw = fs.readFileSync(resultFile, 'utf8');
      try {
        const result = JSON.parse(raw);
        cancelPendingCommands();
        fs.rmSync(taskFile, { force: true });
        fs.rmSync(resultFile, { force: true });

        if (!result.ok) {
          throw new Error(`Scenario ${methodName} failed: ${result.error}\n${result.stack}`);
        }
        return result.res;
      } catch (err) {
        if (err.message.startsWith('Scenario')) throw err;
      }
    }

    if (Date.now() - lastDispatchTime >= 2500) {
      lastDispatchTime = Date.now();
      await sendDispatch();
    }

    await sleep(200);
  }

  fs.rmSync(taskFile, { force: true });
  fs.rmSync(resultFile, { force: true });
  cancelPendingCommands();
  throw new Error(`Scenario ${methodName} timed out after ${timeoutMs}ms waiting for ${resultFile}`);
}

/** Captures a heap snapshot through the in-window file bridge. */
export async function takeHeapSnapshot(runCommand, outputPath) {
  console.log(`[Bridge] Taking heap snapshot via file bridge to: ${outputPath}...`);
  const snapInfo = await dispatchScenario(runCommand, 'takeSnapshot', outputPath);
  return snapInfo;
}

/**
 * Connects to Obsidian over Chrome DevTools Protocol using Playwright.
 *
 * @param {number} port
 * @param {{
 *   timeout?: number;
 *   chromiumModule?: typeof chromium;
 * }} [options]
 * @returns {Promise<{
 *   browser: import('playwright').Browser;
 *   page: import('playwright').Page;
 *   client: import('playwright').CDPSession;
 *   dispatch: (methodName: string, ...args: unknown[]) => Promise<unknown>;
 *   collectGarbage: () => Promise<void>;
 *   takeSnapshot: (outputPath: string) => Promise<unknown>;
 *   close: () => Promise<void>;
 * }>}
 */
export async function connectCdpBridge(port, { timeout = 30000, chromiumModule = null } = {}) {
  const launcher = chromiumModule || chromium;
  const browser = await launcher.connectOverCDP(`http://127.0.0.1:${port}`);
  const contexts = browser.contexts();
  let page = contexts[0]?.pages()?.[0];
  if (!page) {
    page = await contexts[0]?.waitForEvent('page', { timeout });
  }
  if (!page) {
    throw new Error('Obsidian 렌더러 페이지를 찾을 수 없습니다.');
  }

  // Ensure window.app is ready before dispatching scenarios
  await page.waitForFunction(() => typeof window.app !== 'undefined', { timeout });

  // Ensure LeafSearch plugin is loaded and enabled in isolated vault
  await page.evaluate(async (pluginId) => {
    try {
      const plugins = window.app?.plugins;
      if (plugins) {
        if (typeof plugins.loadManifests === 'function') {
          await plugins.loadManifests();
        }
        if (typeof plugins.setEnable === 'function') {
          await plugins.setEnable(true);
        }
        if (typeof plugins.enablePluginAndSave === 'function' && !plugins.enabledPlugins?.has?.(pluginId)) {
          await plugins.enablePluginAndSave(pluginId);
        }
      }
    } catch {}
  }, PLUGIN_ID);

  // Pre-load scenarios script in the renderer
  await page.evaluate(({ scenariosPath }) => {
    try {
      let loaded = null;
      try {
        loaded = require(scenariosPath);
      } catch {}

      if (!loaded || Object.keys(loaded).length === 0) {
        const fs = require('fs');
        const content = fs.readFileSync(scenariosPath, 'utf8');
        const fn = new Function('require', 'module', 'exports', 'window', 'document', 'process', content);
        const m = { exports: {} };
        fn(require, m, m.exports, window, document, process);
        loaded = m.exports;
      }
      window.__leafSearchScenarios = loaded || {};
    } catch {}
  }, { scenariosPath: SCENARIOS_PATH });

  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.enable');

  const dispatch = async (methodName, ...args) => {
    return await page.evaluate(async ({ methodName, args, scenariosPath }) => {
      function getScenarios() {
        if (!window.__leafSearchScenarios || Object.keys(window.__leafSearchScenarios).length === 0) {
          let loaded = null;
          try {
            loaded = require(scenariosPath);
          } catch {}

          if (!loaded || Object.keys(loaded).length === 0) {
            try {
              const fs = require('fs');
              const content = fs.readFileSync(scenariosPath, 'utf8');
              const fn = new Function('require', 'module', 'exports', 'window', 'document', 'process', content);
              const m = { exports: {} };
              fn(require, m, m.exports, window, document, process);
              loaded = m.exports;
            } catch {}
          }
          window.__leafSearchScenarios = loaded || {};
        }
        return window.__leafSearchScenarios;
      }

      const mod = getScenarios();
      const fn = mod[methodName];
      if (!fn) {
        throw new Error(
          `Method ${methodName} not found in scenarios (available: ${Object.keys(mod).join(', ')})`
        );
      }
      return await fn(...args);
    }, { methodName, args, scenariosPath: SCENARIOS_PATH });
  };

  const collectGarbage = async () => {
    await client.send('HeapProfiler.collectGarbage');
  };

  const takeSnapshot = async (outputPath) => {
    console.log(`[CDP Bridge] Taking heap snapshot via CDP/scenarios to: ${outputPath}...`);
    await collectGarbage();
    const snapInfo = await dispatch('takeSnapshot', outputPath);
    return snapInfo;
  };

  const close = async () => {
    try {
      await browser.close();
    } catch {}
  };

  return {
    browser,
    page,
    client,
    dispatch,
    collectGarbage,
    takeSnapshot,
    close,
  };
}
