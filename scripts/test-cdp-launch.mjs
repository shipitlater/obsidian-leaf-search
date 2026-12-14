import { chromium } from 'playwright';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import http from 'http';

/** Polls the local debugging endpoint until it accepts connections. */
function checkPortReady(port, retries = 20, delay = 500) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      attempts++;
      const req = http.get(`http://127.0.0.1:${port}/json/version`, (res) => {
        if (res.statusCode === 200) {
          resolve(true);
        } else if (attempts < retries) {
          setTimeout(check, delay);
        } else {
          reject(new Error(`Port ${port} returned status ${res.statusCode}`));
        }
      });
      req.on('error', () => {
        if (attempts < retries) {
          setTimeout(check, delay);
        } else {
          reject(new Error(`Could not connect to port ${port} after ${retries} attempts`));
        }
      });
      req.end();
    };
    check();
  });
}

/** Checks Obsidian startup and heap controls through the debugging protocol. */
async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-test-cdp-'));
  const obsidianDir = path.join(tempDir, '.obsidian');
  fs.mkdirSync(obsidianDir, { recursive: true });
  fs.writeFileSync(path.join(tempDir, 'test.md'), '# Test Note\nHello world');

  const port = 9223;
  console.log('Spawning Obsidian on port', port, 'with vault:', tempDir);

  const proc = spawn('/Applications/Obsidian.app/Contents/MacOS/Obsidian', [
    `--remote-debugging-port=${port}`,
    tempDir,
  ], {
    stdio: 'ignore',
    detached: false,
  });

  try {
    console.log('Waiting for CDP endpoint...');
    await checkPortReady(port);
    console.log('CDP endpoint is ready!');

    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    console.log('Connected via Playwright connectOverCDP!');

    const contexts = browser.contexts();
    console.log('Contexts count:', contexts.length);
    const pages = contexts[0].pages();
    console.log('Pages count:', pages.length);

    let page = pages[0];
    if (!page) {
      page = await contexts[0].waitForEvent('page');
    }

    console.log('Page title:', await page.title());

    // The page can connect before Obsidian finishes exposing its app object.
    await page.waitForFunction(() => typeof window.app !== 'undefined', { timeout: 10000 });
    const appInfo = await page.evaluate(() => {
      return {
        vaultName: window.app.vault.getName(),
        isReady: !!window.app.workspace,
      };
    });
    console.log('App info:', appInfo);

    // Verify the heap commands required by runtime validation.
    const client = await page.context().newCDPSession(page);
    await client.send('HeapProfiler.enable');
    console.log('Collecting garbage via CDP...');
    await client.send('HeapProfiler.collectGarbage');
    console.log('GC triggered successfully!');

    await browser.close();
    proc.kill('SIGTERM');
    console.log('Process terminated cleanly.');
  } catch (err) {
    console.error('CDP test failed:', err);
    proc.kill('SIGKILL');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
