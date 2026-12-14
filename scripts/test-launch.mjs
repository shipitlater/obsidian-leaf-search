import { _electron as electron } from 'playwright';
import path from 'path';
import fs from 'fs';
import os from 'os';

/** Launches Obsidian with a temporary vault and checks basic app access. */
async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-test-launch-'));
  const obsidianDir = path.join(tempDir, '.obsidian');
  fs.mkdirSync(obsidianDir, { recursive: true });
  fs.writeFileSync(path.join(tempDir, 'test.md'), '# Test Note\nHello world');

  console.log('Temporary vault created at:', tempDir);

  try {
    const electronApp = await electron.launch({
      executablePath: '/Applications/Obsidian.app/Contents/MacOS/Obsidian',
      args: [tempDir],
      timeout: 15000,
    });

    console.log('Electron launched successfully');
    const window = await electronApp.firstWindow({ timeout: 15000 });
    console.log('First window title:', await window.title());

    // Confirm that the renderer exposes Obsidian's application object.
    const hasApp = await window.evaluate(() => typeof window.app !== 'undefined');
    console.log('window.app exists:', hasApp);

    await electronApp.close();
    console.log('Electron closed cleanly');
  } catch (err) {
    console.error('Launch test failed:', err);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
