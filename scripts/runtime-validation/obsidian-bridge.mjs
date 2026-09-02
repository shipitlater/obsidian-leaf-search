import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { resolveActiveVaultPath, validateObsidianVaultPath } from './runtime-validation-utils.mjs';

const PLUGIN_ID = 'leaf-search';
const SCENARIOS_PATH = path.join(process.cwd(), 'scripts/runtime-validation/in-vault-scenarios.js');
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
