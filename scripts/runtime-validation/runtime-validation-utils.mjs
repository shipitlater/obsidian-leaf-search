import fs from 'node:fs';
import path from 'node:path';

const PLUGIN_ID = 'leaf-search';
const PLUGIN_FILES = ['main.js', 'manifest.json', 'styles.css'];

/** Parses the active vault path returned by the Obsidian CLI. */
export function resolveActiveVaultPath(output) {
  const vaultPath = output.trim();
  if (!vaultPath || !path.isAbsolute(vaultPath)) {
    throw new Error('활성 Obsidian 볼트의 절대 경로를 확인할 수 없습니다.');
  }
  return vaultPath;
}

/** Resolves and verifies that a path contains an Obsidian vault. */
export function validateObsidianVaultPath(vaultPath) {
  let realVaultPath;
  try {
    realVaultPath = fs.realpathSync(vaultPath);
  } catch {
    throw new Error(`활성 Obsidian 볼트 경로에 접근할 수 없습니다: ${vaultPath}`);
  }

  const obsidianConfigPath = path.join(realVaultPath, '.obsidian');
  if (
    !fs.statSync(realVaultPath).isDirectory() ||
    !fs.existsSync(obsidianConfigPath) ||
    !fs.statSync(obsidianConfigPath).isDirectory()
  ) {
    throw new Error(`활성 Obsidian 볼트가 아닙니다: ${realVaultPath}`);
  }

  return realVaultPath;
}

/** Creates an isolated directory for one runtime validation run. */
export function createRunArtifactsDirectory(artifactsRoot) {
  fs.mkdirSync(artifactsRoot, { recursive: true });
  return fs.mkdtempSync(path.join(artifactsRoot, 'run-'));
}

/** Copies the production plugin bundle into the target vault. */
export function deployPluginBundle(projectRoot, vaultPath) {
  const distPath = path.join(projectRoot, 'dist');
  const sourceFiles = PLUGIN_FILES.map((fileName) => path.join(distPath, fileName));

  for (const sourceFile of sourceFiles) {
    if (!fs.existsSync(sourceFile)) {
      throw new Error(`플러그인 빌드 산출물이 없습니다: ${sourceFile}`);
    }
  }

  const pluginPath = path.join(vaultPath, '.obsidian', 'plugins', PLUGIN_ID);
  fs.mkdirSync(pluginPath, { recursive: true });

  for (const sourceFile of sourceFiles) {
    fs.copyFileSync(sourceFile, path.join(pluginPath, path.basename(sourceFile)));
  }

  return pluginPath;
}

/** Checks that the plugin indexed every Markdown file reported by the vault. */
export function isIndexReady(status) {
  return (
    status?.indexStatus === 'ready' &&
    Number.isInteger(status.indexedNotesCount) &&
    Number.isInteger(status.markdownFiles) &&
    status.indexedNotesCount === status.markdownFiles
  );
}

function allFieldsAreTrue(result, fields) {
  return fields.every((field) => result?.[field] === true);
}

/** Evaluates all required runtime and memory checks in a completed report. */
export function createValidationSummary(report) {
  const checks = [
    [
      '기능 검증: CRUD',
      allFieldsAreTrue(report.functional?.crudResults, [
        'createSuccess',
        'modifyOldRemoved',
        'modifyNewFound',
        'renameOldRemoved',
        'renameNewFound',
        'deleteSuccess',
      ]),
    ],
    [
      '기능 검증: ABA 보호',
      allFieldsAreTrue(report.functional?.abaResults, [
        'oldFoundInitially',
        'oldNotReturnedAfterRecreate',
        'newReturnedAfterRecreate',
      ]),
    ],
    [
      '기능 검증: 모달 단일 인스턴스',
      allFieldsAreTrue(report.functional?.modalSingleResults, [
        'maxOneModalDuringSpam',
        'hasActiveModal',
        'closedDomCountIsZero',
        'activeModalCleared',
      ]),
    ],
    [
      '기능 검증: 탐색 및 파일 탐색기',
      allFieldsAreTrue(report.functional?.navResults, [
        'unifiedSearchFoundItems',
        'switchTabModalOpened',
        'fileExplorerExists',
        'fileRevealSuccess',
        'folderRevealSuccess',
      ]),
    ],
    [
      '기능 검증: 검색어 히스토리',
      report.functional?.queryHistoryResults?.queryRestoredOnReopen === true,
    ],
    [
      '기능 검증: Recent Files',
      report.functional?.recentFilesResults?.hasRecentSection === true &&
        report.functional?.recentFilesResults?.recentCountValid === true,
    ],
    [
      '기능 검증: 폴더 상위 경로 하이라이트',
      report.functional?.folderHighlightResults?.folderFound === true &&
        report.functional?.folderHighlightResults?.hasPathMatchRanges === true,
    ],
    ['기능 검증: 플러그인 비활성화', report.functional?.disableResults?.noCrashOnDisableEnable === true],
    [
      '기능 검증: 테마',
      allFieldsAreTrue(report.functional?.themeResults, ['lightThemeWorks', 'darkThemeWorks']),
    ],
    [
      '메모리 검증: warm-up',
      report.warmup?.warmupCompleted === true && report.warmup.searches === 50 && report.warmup.tabSwitches === 20,
    ],
    [
      '메모리 검증: 스트레스 라운드',
      report.memory?.round1?.result?.searchesCompleted === 500 &&
        report.memory?.round1?.result?.modalCyclesCompleted === 100 &&
        report.memory?.round1?.result?.crudCyclesCompleted === 100,
    ],
    ['메모리 검증: disable-enable 반복', report.memory?.reload10?.result?.cyclesCompleted === 10],
    [
      '메모리 검증: MiniSearch',
      report.memory?.miniSearch?.result?.processedDocuments === 1000 &&
        report.memory?.miniSearch?.result?.totalUpdates === 20000 &&
        report.memory?.miniSearch?.result?.accuracyConfirmed === true,
    ],
    ['메모리 검증: retained 모달', report.memory?.evaluation?.modalRetainedDelta <= 0],
    ['메모리 검증: detached DOM', report.memory?.evaluation?.detachedDomDelta <= 0],
    ['메모리 검증: heap 안정성', report.memory?.evaluation?.isHeapStable === true],
  ];
  const failures = checks.filter(([, passed]) => !passed).map(([label]) => label);

  return { passed: failures.length === 0, failures };
}
