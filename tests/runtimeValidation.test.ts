import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateTestDocuments } from "../scripts/runtime-validation/generate-vault.mjs";
import * as runtimeBridge from "../scripts/runtime-validation/obsidian-bridge.mjs";
import {
  createRunArtifactsDirectory,
  createValidationSummary,
  deployPluginBundle,
  isIndexReady,
  resolveActiveVaultPath,
  validateObsidianVaultPath,
} from "../scripts/runtime-validation/runtime-validation-utils.mjs";

const temporaryDirectories: string[] = [];

function createTemporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

function createVaultDirectory(): string {
  const vaultPath = createTemporaryDirectory("leaf-search-vault-");
  mkdirSync(path.join(vaultPath, ".obsidian"));
  return vaultPath;
}

function createPassingValidationReport() {
  return {
    functional: {
      crudResults: {
        createSuccess: true,
        modifyOldRemoved: true,
        modifyNewFound: true,
        renameOldRemoved: true,
        renameNewFound: true,
        deleteSuccess: true,
      },
      abaResults: {
        oldFoundInitially: true,
        oldNotReturnedAfterRecreate: true,
        newReturnedAfterRecreate: true,
      },
      modalSingleResults: {
        maxOneModalDuringSpam: true,
        hasActiveModal: true,
        closedDomCountIsZero: true,
        activeModalCleared: true,
      },
      navResults: {
        unifiedSearchFoundItems: true,
        switchTabModalOpened: true,
        fileExplorerExists: true,
        fileRevealSuccess: true,
        folderRevealSuccess: true,
      },
      queryHistoryResults: { queryRestoredOnReopen: true },
      recentFilesResults: { hasRecentSection: true, totalRecent: 5, recentCountValid: true },
      folderHighlightResults: { folderFound: true, hasPathMatchRanges: true },
      disableResults: { noCrashOnDisableEnable: true },
      themeResults: { lightThemeWorks: true, darkThemeWorks: true },
    },
    warmup: { warmupCompleted: true, searches: 50, tabSwitches: 20 },
    memory: {
      round1: {
        result: {
          searchesCompleted: 500,
          modalCyclesCompleted: 100,
          crudCyclesCompleted: 100,
        },
      },
      reload10: { result: { cyclesCompleted: 10 } },
      miniSearch: {
        result: { processedDocuments: 1000, totalUpdates: 20000, accuracyConfirmed: true },
      },
      evaluation: {
        modalRetainedDelta: 0,
        detachedDomDelta: 0,
        isHeapStable: true,
      },
    },
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("런타임 검증 실행 환경", () => {
  it("활성 볼트 경로만 CLI 출력에서 허용한다", () => {
    expect(resolveActiveVaultPath("\n/Volumes/Data/Test Vault\n")).toBe(
      "/Volumes/Data/Test Vault"
    );
    expect(() => resolveActiveVaultPath("relative/test-vault")).toThrow(
      "활성 Obsidian 볼트의 절대 경로"
    );
    expect(() => resolveActiveVaultPath("\n")).toThrow(
      "활성 Obsidian 볼트의 절대 경로"
    );
  });

  it("Obsidian 설정 디렉터리가 있는 실제 볼트만 허용한다", () => {
    const vaultPath = createVaultDirectory();
    const nonVaultPath = createTemporaryDirectory("leaf-search-not-vault-");
    const invalidObsidianPath = createTemporaryDirectory("leaf-search-invalid-obsidian-");
    writeFileSync(path.join(invalidObsidianPath, ".obsidian"), "not a directory", "utf8");

    expect(validateObsidianVaultPath(vaultPath)).toBe(realpathSync(vaultPath));
    expect(() => validateObsidianVaultPath(nonVaultPath)).toThrow(
      "활성 Obsidian 볼트가 아닙니다"
    );
    expect(() => validateObsidianVaultPath(invalidObsidianPath)).toThrow(
      "활성 Obsidian 볼트가 아닙니다"
    );
  });

  it("각 실행의 산출물을 서로 다른 하위 디렉터리에 저장한다", () => {
    const artifactsRoot = createTemporaryDirectory("leaf-search-artifacts-");

    const firstRunDirectory = createRunArtifactsDirectory(artifactsRoot);
    const secondRunDirectory = createRunArtifactsDirectory(artifactsRoot);

    expect(firstRunDirectory).not.toBe(secondRunDirectory);
    expect(path.dirname(firstRunDirectory)).toBe(artifactsRoot);
    expect(path.dirname(secondRunDirectory)).toBe(artifactsRoot);
    expect(existsSync(firstRunDirectory)).toBe(true);
    expect(existsSync(secondRunDirectory)).toBe(true);
  });

  it("ready 상태라도 모든 Markdown 문서가 인덱싱된 경우에만 준비 완료로 판정한다", () => {
    expect(
      isIndexReady({ indexStatus: "ready", indexedNotesCount: 5005, markdownFiles: 5005 })
    ).toBe(true);
    expect(
      isIndexReady({ indexStatus: "ready", indexedNotesCount: 68, markdownFiles: 5005 })
    ).toBe(false);
    expect(
      isIndexReady({ indexStatus: "building", indexedNotesCount: 5005, markdownFiles: 5005 })
    ).toBe(false);
  });

  it("현재 빌드 산출물을 활성 볼트의 LeafSearch 플러그인 디렉터리에 배포한다", () => {
    const projectRoot = createTemporaryDirectory("leaf-search-project-");
    const vaultPath = createVaultDirectory();
    const distPath = path.join(projectRoot, "dist");

    mkdirSync(distPath, { recursive: true });
    writeFileSync(path.join(distPath, "main.js"), "bundle", "utf8");
    writeFileSync(path.join(distPath, "manifest.json"), "manifest", "utf8");
    writeFileSync(path.join(distPath, "styles.css"), "styles", "utf8");

    const pluginPath = deployPluginBundle(projectRoot, vaultPath);

    expect(pluginPath).toBe(
      path.join(vaultPath, ".obsidian", "plugins", "leaf-search")
    );
    expect(readFileSync(path.join(pluginPath, "main.js"), "utf8")).toBe("bundle");
    expect(readFileSync(path.join(pluginPath, "manifest.json"), "utf8")).toBe(
      "manifest"
    );
    expect(readFileSync(path.join(pluginPath, "styles.css"), "utf8")).toBe("styles");
  });

  it("활성 Obsidian 볼트를 이름 없이 조회하고 LeafSearch를 다시 적재한다", async () => {
    const calls: string[][] = [];
    const vaultPath = createVaultDirectory();
    const realVaultPath = realpathSync(vaultPath);
    const runCommand = async (args: string[]): Promise<string> => {
      calls.push(args);
      if (args[0] === "vault") {
        return vaultPath;
      }
      return "";
    };
    const bridge = runtimeBridge as {
      getActiveVaultPath?: (runner: (args: string[]) => Promise<string>) => Promise<string>;
      prepareRuntimePlugin?: (runner: (args: string[]) => Promise<string>) => Promise<void>;
      createVaultCommandRunner?: (
        vaultPath: string,
        execute: (args: string[], options: { cwd: string; timeout: number }) => Promise<string>
      ) => (args: string[], timeout?: number) => Promise<string>;
    };

    await expect(bridge.getActiveVaultPath!(runCommand)).resolves.toBe(realVaultPath);
    await expect(bridge.getActiveVaultPath!(async () => "")).rejects.toThrow(
      "활성 Obsidian 볼트의 절대 경로"
    );
    const nonVaultPath = createTemporaryDirectory("leaf-search-not-vault-");
    await expect(bridge.getActiveVaultPath!(async () => nonVaultPath)).rejects.toThrow(
      "활성 Obsidian 볼트가 아닙니다"
    );
    await bridge.prepareRuntimePlugin!(runCommand);

    expect(calls).toEqual([
      ["vault", "info=path"],
      ["plugins:restrict", "off"],
      ["plugin:enable", "id=leaf-search"],
      ["plugin:reload", "id=leaf-search"],
    ]);

    const vaultCalls: Array<{ args: string[]; options: { cwd: string; timeout: number } }> = [];
    const runInVault = bridge.createVaultCommandRunner!(realVaultPath, async (args, options) => {
      vaultCalls.push({ args, options });
      return "";
    });
    await runInVault(["plugin:reload", "id=leaf-search"], 5000);

    expect(vaultCalls).toEqual([
      {
        args: ["plugin:reload", "id=leaf-search"],
        options: { cwd: realVaultPath, timeout: 5000 },
      },
    ]);
  });

  it("Obsidian eval 명령이 반환되지 않아도 결과 파일을 계속 폴링한다", async () => {
    const bridge = runtimeBridge as {
      dispatchScenario?: (
        runCommand: (args: string[], timeout?: number) => Promise<string>,
        methodName: string,
        ...args: unknown[]
      ) => Promise<unknown>;
    };

    const runCommand = async (args: string[]): Promise<string> => {
      const code = args[1] ?? "";
      const taskPath = code.match(/executeTask\("([^"]+)"\)/)?.[1];
      if (!taskPath) {
        throw new Error("task path missing");
      }
      const task = JSON.parse(readFileSync(taskPath, "utf8")) as { resultPath: string };
      setTimeout(() => {
        writeFileSync(task.resultPath, JSON.stringify({ ok: true, res: { completed: true } }), "utf8");
      }, 50);
      return new Promise(() => {});
    };
    let cancelCount = 0;
    (runCommand as typeof runCommand & { cancelPending?: () => void }).cancelPending = () => {
      cancelCount += 1;
    };

    await expect(bridge.dispatchScenario!(runCommand, "getStatus")).resolves.toEqual({
      completed: true,
    });
    expect(cancelCount).toBe(1);
  }, 10000);

  it("수용 기준 실패를 보고서의 실패 상태로 요약한다", () => {
    const passingReport = createPassingValidationReport();
    expect(createValidationSummary(passingReport)).toEqual({ passed: true, failures: [] });

    const failingReport = createPassingValidationReport();
    failingReport.functional.navResults.fileExplorerExists = false;

    expect(createValidationSummary(failingReport)).toEqual({
      passed: false,
      failures: ["기능 검증: 탐색 및 파일 탐색기"],
    });

    const incompleteMiniSearchReport = createPassingValidationReport();
    incompleteMiniSearchReport.memory.miniSearch.result.processedDocuments = 999;

    expect(createValidationSummary(incompleteMiniSearchReport)).toEqual({
      passed: false,
      failures: ["메모리 검증: MiniSearch"],
    });

    const historyFailedReport = createPassingValidationReport();
    historyFailedReport.functional.queryHistoryResults.queryRestoredOnReopen = false;

    expect(createValidationSummary(historyFailedReport)).toEqual({
      passed: false,
      failures: ["기능 검증: 검색어 히스토리"],
    });
  });

  it("테스트 문서를 생성할 때 일부 비율에 YAML Frontmatter를 포함한다", () => {
    const targetFolder = createTemporaryDirectory("leaf-search-docs-");
    const docInfo = generateTestDocuments(targetFolder, 10);

    expect(docInfo.totalFiles).toBe(10);
    const doc1 = readFileSync(path.join(targetFolder, "Inbox", "MemTest-00001.md"), "utf8");
    const doc3 = readFileSync(
      path.join(targetFolder, "Projects", "Frontend", "MemTest-00003.md"),
      "utf8"
    );

    expect(doc1.startsWith("---\ntitle: Frontmatter Title Sample 1")).toBe(true);
    expect(doc1).toContain('aliases: ["MemAlias-1"');
    expect(doc3.startsWith("---\n")).toBe(false);
  });
});

