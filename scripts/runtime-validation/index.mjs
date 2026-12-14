import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';
import { execSync } from 'child_process';
import { generateTestDocuments } from './generate-vault.mjs';
import { parseHeapSnapshot } from './heap-parser.mjs';
import {
  connectCdpBridge,
  createVaultCommandRunner,
  dispatchScenario,
  getActiveVaultPath,
  prepareRuntimePlugin,
  takeHeapSnapshot,
} from './obsidian-bridge.mjs';
import {
  findObsidianBinary,
  launchIsolatedObsidian,
  prepareIsolatedSandbox,
} from './platform-launcher.mjs';
import {
  createRunArtifactsDirectory,
  createValidationSummary,
  deployPluginBundle,
  isIndexReady,
} from './runtime-validation-utils.mjs';

const SNAPSHOTS_ROOT = path.join(process.cwd(), '.heap-snapshots');
let progressLogPath = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findAvailablePort(startPort = 9223) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(startPort, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', () => {
      resolve(findAvailablePort(startPort + 1));
    });
  });
}

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  if (progressLogPath) {
    fs.appendFileSync(progressLogPath, line + '\n', 'utf8');
  }
}

/** Waits until the plugin reports one indexed entry for every Markdown file. */
async function waitForPluginReady(dispatch, timeoutMs = 300000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const status = await dispatch('getStatus');
      if (isIndexReady(status)) {
        return {
          ready: true,
          elapsedMs: Date.now() - start,
          fileCount: status.markdownFiles,
          noteCount: status.indexedNotesCount,
        };
      }
      log(
        `[Suite] Indexing status: ${status.indexStatus}, indexed: ${status.indexedNotesCount}/${status.markdownFiles} (${Math.round(
          (Date.now() - start) / 1000
        )}s elapsed)...`
      );
    } catch (e) {
      log(`[Suite] Polling indexing status... (${e.message})`);
    }
    await sleep(2500);
  }
  throw new Error(`Plugin did not become ready within ${timeoutMs}ms`);
}

/** Runs the full real-vault functional and memory validation suite. */
async function runValidation() {
  const isIsolated = !process.argv.includes('--active-vault');
  const snapshotsDir = createRunArtifactsDirectory(SNAPSHOTS_ROOT);
  progressLogPath = path.join(snapshotsDir, 'progress.log');
  fs.writeFileSync(progressLogPath, '', 'utf8');

  log('='.repeat(70));
  log('Obsidian Runtime and Memory Validation Suite');
  log('='.repeat(70));
  log(
    `[Suite] Execution Mode: ${isIsolated ? 'Isolated Automated Sandbox (Playwright CDP)' : 'Active Vault CLI Bridge'}`
  );

  const commitSha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  log(`[Suite] Target Commit SHA: ${commitSha}`);

  log('[Suite] Building production bundle...');
  execSync('npm run build', { stdio: 'inherit' });

  let testVaultPath;
  let dispatch;
  let takeSnapshot;
  let launcher = null;
  let cdpBridge = null;

  if (isIsolated) {
    const binaryPath = findObsidianBinary();
    log(`[Suite] Found Obsidian binary: ${binaryPath}`);
    const sandbox = prepareIsolatedSandbox(snapshotsDir, process.cwd());
    testVaultPath = sandbox.vaultPath;
    log(`[Suite] Prepared isolated vault: ${testVaultPath}`);
    log(`[Suite] Prepared isolated user-data: ${sandbox.userDataPath}`);

    const port = await findAvailablePort(9223);
    log(`[Suite] Selected CDP debugging port: ${port}`);

    launcher = await launchIsolatedObsidian({
      binaryPath,
      vaultPath: testVaultPath,
      userDataPath: sandbox.userDataPath,
      port,
    });
    log('[Suite] Obsidian isolated process spawned and CDP port ready.');

    cdpBridge = await connectCdpBridge(port);
    dispatch = cdpBridge.dispatch;
    takeSnapshot = cdpBridge.takeSnapshot;
    log('[Suite] Playwright connected to Obsidian over CDP.');
  } else {
    testVaultPath = await getActiveVaultPath();
    log(`[Suite] Active test vault: ${testVaultPath}`);
    const runInVault = createVaultCommandRunner(testVaultPath);
    dispatch = (methodName, ...args) => dispatchScenario(runInVault, methodName, ...args);
    takeSnapshot = (outputPath) => takeHeapSnapshot(runInVault, outputPath);

    const pluginPath = deployPluginBundle(process.cwd(), testVaultPath);
    log(`[Suite] Plugin bundle deployed: ${pluginPath}`);
    await prepareRuntimePlugin(runInVault);
    log('[Suite] LeafSearch plugin enabled and reloaded.');
  }

  const parseSnapshot = (snapshotPath) =>
    parseHeapSnapshot(snapshotPath, {
      onProgress: ({ bytesRead, totalBytes }) => {
        const progress = totalBytes > 0 ? Math.round((bytesRead / totalBytes) * 100) : 0;
        log(
          `[Suite] 힙 스냅샷 분석 중 (${path.basename(snapshotPath)}): ${progress}% ` +
            `(${(bytesRead / (1024 * 1024)).toFixed(0)}MB/${(totalBytes / (1024 * 1024)).toFixed(0)}MB)`
        );
      },
    });

  const testDocsDir = path.join(testVaultPath, '__runtime_test_5000');
  const docInfo = generateTestDocuments(testDocsDir, 5000);

  try {
    // Reload after corpus generation so Obsidian discovers every test file.
    log('[Suite] Reloading Obsidian vault to synchronize 5,000 documents...');
    await dispatch('reloadApp');
    await sleep(3000);

    log('[Suite] Waiting for LeafSearch plugin indexing to complete...');
    const readyStatus = await waitForPluginReady(dispatch, 600000);
    log(
      `[Suite] LeafSearch is ready! Indexed ${readyStatus.noteCount} notes in ${readyStatus.elapsedMs}ms.`
    );

    const initialStatus = await dispatch('getStatus');
    log(`[Suite] Initial status: ${JSON.stringify(initialStatus)}`);

    // Validate user-visible behavior before adding memory stress.
    log('\n' + '-'.repeat(50));
    log('Part 1: Real Obsidian Functional Validation');
    log('-'.repeat(50));

    log('1.1 Verifying Indexing CRUD & Reconciliation...');
    const crudResults = await dispatch('verifyIndexingCRUD');
    log(`  -> CRUD results: ${JSON.stringify(crudResults)}`);

    log('1.2 Verifying Delete & Immediate Recreate (ABA Protection)...');
    const abaResults = await dispatch('verifyDeleteRecreateABA');
    log(`  -> ABA results: ${JSON.stringify(abaResults)}`);

    log('1.3 Verifying Modal Single Instance (Anti-Modal Spawning)...');
    const modalSingleResults = await dispatch('verifyModalSingleInstance');
    log(`  -> Single modal results: ${JSON.stringify(modalSingleResults)}`);

    log('1.4 Verifying Navigation, Switch Tab & File Explorer Reveal...');
    const navResults = await dispatch('verifyNavigationAndReveal');
    log(`  -> Navigation results: ${JSON.stringify(navResults)}`);

    log('1.5 Verifying Plugin Disable During Operations...');
    const disableResults = await dispatch('verifyDisableDuringOperations');
    log(`  -> Disable/Enable results: ${JSON.stringify(disableResults)}`);
    await waitForPluginReady(dispatch, 600000);

    log('1.6 Verifying Light/Dark Theme & Modals...');
    const themeResults = await dispatch('verifyThemeAndPopout');
    log(`  -> Theme results: ${JSON.stringify(themeResults)}`);

    log('1.7 Verifying Query History Navigation & Restore...');
    const queryHistoryResults = await dispatch('verifyQueryHistory');
    log(`  -> Query History results: ${JSON.stringify(queryHistoryResults)}`);

    log('1.8 Verifying Recent Files On Empty Query...');
    const recentFilesResults = await dispatch('verifyRecentFiles');
    log(`  -> Recent Files results: ${JSON.stringify(recentFilesResults)}`);

    log('1.9 Verifying Folder Search Parent Path Highlight...');
    const folderHighlightResults = await dispatch('verifyFolderSearchPathHighlight');
    log(`  -> Folder Highlight results: ${JSON.stringify(folderHighlightResults)}`);

    // Compare heap snapshots before and after repeated search and lifecycle work.
    log('\n' + '-'.repeat(50));
    log('Part 2: Heap Snapshot & Memory Stress Testing');
    log('-'.repeat(50));

    log('2.1 Warm-up (50 searches, 20 tab switches)...');
    const warmup = await dispatch('runWarmup', 50, 20);

    log('2.2 Capturing Baseline Heap Snapshot...');
    const snapBaselinePath = path.join(snapshotsDir, 'baseline.heapsnapshot');
    const baselineInfo = await takeSnapshot(snapBaselinePath);
    const baselineCounts = await parseSnapshot(snapBaselinePath);

    log('\n2.3 Running Stress Round 1 (500 searches, 100 modal cycles, 100 file CRUDs)...');
    const roundRes = await dispatch('runStressRound', 1, 500, 100, 100);
    log('  -> Round 1 operations completed.');
    await waitForPluginReady(dispatch, 600000);

    const snapRoundPath = path.join(snapshotsDir, 'round-1.heapsnapshot');
    const roundSnapInfo = await takeSnapshot(snapRoundPath);
    const roundCounts = await parseSnapshot(snapRoundPath);

    log('\n2.4 Running 10 Disable-Enable Cycles...');
    const reload10Res = await dispatch('runDisableEnableCycles', 10);
    log(`  -> 10 cycles completed: ${JSON.stringify(reload10Res)}`);
    await waitForPluginReady(dispatch, 600000);

    const snapReload10Path = path.join(snapshotsDir, 'reload10.heapsnapshot');
    const reload10SnapInfo = await takeSnapshot(snapReload10Path);
    const reload10Counts = await parseSnapshot(snapReload10Path);

    // Exercise repeated index updates and MiniSearch cleanup behavior.
    log('\n' + '-'.repeat(50));
    log('Part 3: MiniSearch Memory & 20x Reindex Validation');
    log('-'.repeat(50));

    log('3.1 Reindexing 1,000 documents across 20 cycles (20,000 updates)...');
    const miniSearchRes = await dispatch('verifyMiniSearchMemory', 1000, 20);
    log(`  -> MiniSearch results: ${JSON.stringify(miniSearchRes)}`);

    const snapMiniSearchPath = path.join(snapshotsDir, 'minisearch.heapsnapshot');
    const miniSearchSnapInfo = await takeSnapshot(snapMiniSearchPath);
    const miniSearchCounts = await parseSnapshot(snapMiniSearchPath);

    // Convert collected measurements into the final acceptance result.
    log('\n' + '='.repeat(70));
    log('Evaluation of Acceptance Criteria');
    log('='.repeat(70));

    const baselineHeapMB = baselineInfo.mem.heapUsed / (1024 * 1024);
    const round1HeapMB = roundSnapInfo.mem.heapUsed / (1024 * 1024);
    const reload10HeapMB = reload10SnapInfo.mem.heapUsed / (1024 * 1024);
    const miniSearchHeapMB = miniSearchSnapInfo.mem.heapUsed / (1024 * 1024);

    const modalDelta = roundCounts.searchModal - baselineCounts.searchModal;
    const detachedDomDelta =
      roundCounts.detachedLeafSearchDom - baselineCounts.detachedLeafSearchDom;
    const heapGrowthMB = round1HeapMB - baselineHeapMB;
    const heapGrowthPct = (heapGrowthMB / baselineHeapMB) * 100;
    const isHeapStable = heapGrowthMB <= 10 || heapGrowthPct <= 10;

    const report = {
      timestamp: new Date().toISOString(),
      commitSha,
      obsidianVersion: initialStatus?.obsidianVersion || 'unknown',
      osVersion: `${process.platform} ${os.release()}`,
      vaultFiles: docInfo.totalFiles,
      vaultSizeMB: (docInfo.totalBytes / (1024 * 1024)).toFixed(2),
      warmup,
      functional: {
        crudResults,
        abaResults,
        modalSingleResults,
        navResults,
        disableResults,
        themeResults,
        queryHistoryResults,
        recentFilesResults,
        folderHighlightResults,
      },
      memory: {
        baseline: { heapUsedMB: Number(baselineHeapMB.toFixed(2)), counts: baselineCounts },
        round1: { heapUsedMB: Number(round1HeapMB.toFixed(2)), counts: roundCounts, result: roundRes },
        reload10: {
          heapUsedMB: Number(reload10HeapMB.toFixed(2)),
          counts: reload10Counts,
          result: reload10Res,
        },
        miniSearch: {
          heapUsedMB: Number(miniSearchHeapMB.toFixed(2)),
          counts: miniSearchCounts,
          result: miniSearchRes,
        },
        evaluation: {
          modalRetainedDelta: modalDelta,
          detachedDomDelta: detachedDomDelta,
          heapGrowthMB: Number(heapGrowthMB.toFixed(2)),
          heapGrowthPct: Number(heapGrowthPct.toFixed(2)),
          isHeapStable,
        },
      },
    };
    const acceptance = createValidationSummary(report);
    report.acceptance = acceptance;

    log(JSON.stringify(report, null, 2));

    const reportPath = path.join(snapshotsDir, 'validation-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    log(`[Suite] Detailed validation report written to: ${reportPath}`);

    if (!acceptance.passed) {
      throw new Error(`런타임 검증 수용 기준을 충족하지 못했습니다: ${acceptance.failures.join(', ')}`);
    }

    return report;
  } finally {
    if (cdpBridge) {
      try {
        await cdpBridge.close();
      } catch {}
    }
    if (launcher) {
      try {
        await launcher.close();
        log('[Suite] Isolated Obsidian process terminated cleanly.');
      } catch {}
    }
    log('[Suite] Test run artifacts retained in: ' + snapshotsDir);
  }
}

runValidation().catch((err) => {
  log(`[Suite] Validation failed with error: ${err.message}\n${err.stack}`);
  process.exit(1);
});
