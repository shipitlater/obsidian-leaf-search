import {
  createRequire,
} from "node:module";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const scenariosPath = path.resolve("scripts/runtime-validation/in-vault-scenarios.cjs");
const temporaryDirectories: string[] = [];

type ScenarioModule = {
  executeTask: (taskFilePath: string) => Promise<void>;
  runDisableEnableCycles: (cycles: number) => Promise<{ cyclesCompleted: number }>;
};

function loadScenarioModule(sharedWindow: any): ScenarioModule {
  const source = readFileSync(scenariosPath, "utf8");
  const module = { exports: {} as Record<string, unknown> };
  const factory = new Function(
    "require",
    "module",
    "exports",
    "window",
    "document",
    "process",
    source
  );
  factory(require, module, module.exports, sharedWindow, {}, process);
  return module.exports as unknown as ScenarioModule;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("런타임 시나리오 작업 중복 방지", () => {
  it("Obsidian eval이 같은 작업을 재전송해도 한 번만 실행한다", async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "leaf-search-scenario-"));
    temporaryDirectories.push(directory);

    let createCalls = 0;
    let deleteCalls = 0;
    const sharedWindow = {
      app: {
        plugins: {
          plugins: {
            "leaf-search": {
              markdownIndexService: { search: () => [] },
            },
          },
        },
        vault: {
          create: async (filePath: string) => {
            createCalls += 1;
            return { path: filePath };
          },
          delete: async () => {
            deleteCalls += 1;
          },
        },
      },
    };
    const firstModule = loadScenarioModule(sharedWindow);
    const secondModule = loadScenarioModule(sharedWindow);
    const taskPath = path.join(directory, "task.json");
    const resultPath = path.join(directory, "result.json");
    writeFileSync(
      taskPath,
      JSON.stringify({ methodName: "verifyDeleteRecreateABA", resultPath }),
      "utf8"
    );

    const firstExecution = firstModule.executeTask(taskPath);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const duplicateExecution = secondModule.executeTask(taskPath);
    await Promise.all([firstExecution, duplicateExecution]);

    expect(createCalls).toBe(2);
    expect(deleteCalls).toBe(1);
    expect(JSON.parse(readFileSync(resultPath, "utf8")).ok).toBe(true);
  }, 10000);

  it("비활성화 후 이전 초기 인덱싱 작업이 끝난 뒤 다음 활성화를 시작한다", async () => {
    const events: string[] = [];
    let resolveBuild!: () => void;
    let buildSettled = false;
    const initialIndexPromise = new Promise<void>((resolve) => {
      resolveBuild = () => {
        buildSettled = true;
        events.push("build-settled");
        resolve();
      };
    });
    const sharedWindow = {
      app: {
        plugins: {
          plugins: {
            "leaf-search": { initialIndexPromise },
          },
          disablePlugin: async () => {
            events.push("disabled");
            setTimeout(resolveBuild, 90);
          },
          enablePlugin: async () => {
            events.push(`enabled:${buildSettled}`);
          },
        },
      },
    };
    const scenarioModule = loadScenarioModule(sharedWindow);

    await scenarioModule.runDisableEnableCycles(1);

    expect(events).toEqual(["disabled", "build-settled", "enabled:true"]);
  }, 10000);
});
