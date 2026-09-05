import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { deployPluginBundle } from './runtime-validation-utils.mjs';

/**
 * Searches for the Obsidian executable on the local platform.
 *
 * @param {{
 *   env?: Record<string, string | undefined>;
 *   platform?: NodeJS.Platform;
 *   existsSync?: (p: string) => boolean;
 * }} [options]
 * @returns {string}
 */
export function findObsidianBinary({
  env = process.env,
  platform = process.platform,
  existsSync = fs.existsSync,
} = {}) {
  if (env.OBSIDIAN_PATH) {
    if (existsSync(env.OBSIDIAN_PATH)) {
      return env.OBSIDIAN_PATH;
    }
  }

  const candidates = [];

  if (platform === 'darwin') {
    candidates.push('/Applications/Obsidian.app/Contents/MacOS/Obsidian');
    try {
      candidates.push(path.join(os.homedir(), 'Applications/Obsidian.app/Contents/MacOS/Obsidian'));
    } catch {}
  } else if (platform === 'win32') {
    if (env.LOCALAPPDATA) {
      candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'Obsidian', 'Obsidian.exe'));
    }
    if (env.ProgramFiles) {
      candidates.push(path.join(env.ProgramFiles, 'Obsidian', 'Obsidian.exe'));
    }
    if (env['ProgramFiles(x86)']) {
      candidates.push(path.join(env['ProgramFiles(x86)'], 'Obsidian', 'Obsidian.exe'));
    }
  } else if (platform === 'linux') {
    candidates.push(
      '/usr/bin/obsidian',
      '/usr/local/bin/obsidian',
      '/opt/Obsidian/obsidian'
    );
    try {
      candidates.push(path.join(os.homedir(), '.local/bin/obsidian'));
    } catch {}
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Obsidian 실행 바이너리를 찾을 수 없습니다. OBSIDIAN_PATH 환경 변수로 실행 파일 경로를 지정해 주세요. (플랫폼: ${platform})`
  );
}

/**
 * Prepares isolated vault and user-data directories with LeafSearch pre-enabled.
 *
 * @param {string} snapshotsDir
 * @param {string} projectRoot
 * @returns {{ vaultPath: string; userDataPath: string; pluginPath: string }}
 */
export function prepareIsolatedSandbox(snapshotsDir, projectRoot) {
  const vaultPath = path.join(snapshotsDir, 'vault');
  const userDataPath = path.join(snapshotsDir, 'user-data');

  fs.mkdirSync(vaultPath, { recursive: true });
  fs.mkdirSync(userDataPath, { recursive: true });

  const obsidianDir = path.join(vaultPath, '.obsidian');
  fs.mkdirSync(obsidianDir, { recursive: true });

  const communityPluginsPath = path.join(obsidianDir, 'community-plugins.json');
  fs.writeFileSync(communityPluginsPath, JSON.stringify(['leaf-search'], null, 2), 'utf8');

  const pluginPath = deployPluginBundle(projectRoot, vaultPath);

  const userObsidianJsonPath = path.join(userDataPath, 'obsidian.json');
  const userConfig = {
    vaults: {
      isolated_test_vault: {
        path: vaultPath,
        ts: Date.now(),
        open: true,
      },
    },
  };
  fs.writeFileSync(userObsidianJsonPath, JSON.stringify(userConfig, null, 2), 'utf8');

  return { vaultPath, userDataPath, pluginPath };
}

/**
 * Builds CLI argument list for spawning Obsidian in isolated debugging mode.
 *
 * @param {{ userDataPath: string; port: number; vaultPath: string }} options
 * @returns {string[]}
 */
export function buildLaunchArguments({ userDataPath, port, vaultPath }) {
  return [
    `--user-data-dir=${userDataPath}`,
    `--remote-debugging-port=${port}`,
    vaultPath,
  ];
}

/**
 * Polls the CDP HTTP endpoint until it returns HTTP 200.
 *
 * @param {number} port
 * @param {{ retries?: number; delay?: number; httpGet?: typeof http.get }} [options]
 * @returns {Promise<boolean>}
 */
export function waitForCdpPort(port, { retries = 30, delay = 500, httpGet = http.get } = {}) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      attempts++;
      const req = httpGet(`http://127.0.0.1:${port}/json/version`, (res) => {
        if (res.statusCode === 200) {
          resolve(true);
        } else if (attempts < retries) {
          setTimeout(check, delay);
        } else {
          reject(new Error(`CDP 포트 ${port}가 상태 코드 ${res.statusCode}를 반환했습니다.`));
        }
      });
      req.on('error', () => {
        if (attempts < retries) {
          setTimeout(check, delay);
        } else {
          reject(
            new Error(`CDP 포트 ${port}에 ${retries}회 시도 후 연결하지 못했습니다.`)
          );
        }
      });
      req.end();
    };
    check();
  });
}

/**
 * Spawns Obsidian as an isolated child process with remote debugging enabled.
 *
 * @param {{
 *   binaryPath: string;
 *   vaultPath: string;
 *   userDataPath: string;
 *   port?: number;
 *   spawnFn?: typeof spawn;
 * }} options
 * @returns {Promise<{ process: import('child_process').ChildProcess; port: number; close: () => Promise<void> }>}
 */
export async function launchIsolatedObsidian({
  binaryPath,
  vaultPath,
  userDataPath,
  port = 9222,
  spawnFn = spawn,
}) {
  const args = buildLaunchArguments({ userDataPath, port, vaultPath });
  const proc = spawnFn(binaryPath, args, {
    stdio: 'ignore',
    detached: false,
  });

  try {
    await waitForCdpPort(port);
  } catch (err) {
    try {
      proc.kill('SIGKILL');
    } catch {}
    throw err;
  }

  const close = async () => {
    return new Promise((resolve) => {
      let isSettled = false;
      const finish = () => {
        if (!isSettled) {
          isSettled = true;
          resolve();
        }
      };

      proc.once('exit', finish);
      try {
        proc.kill('SIGTERM');
      } catch {
        finish();
      }

      setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {}
        finish();
      }, 5000);
    });
  };

  return { process: proc, port, close };
}
