import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildLaunchArguments,
  findObsidianBinary,
  prepareIsolatedSandbox,
  waitForCdpPort,
} from "../scripts/runtime-validation/platform-launcher.mjs";

const temporaryDirectories: string[] = [];

function createTemporaryDirectory(prefix: string): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("플랫폼 런처 및 격리 환경", () => {
  describe("findObsidianBinary", () => {
    it("환경 변수 OBSIDIAN_PATH가 주어지고 파일이 존재하면 최우선으로 반환한다", () => {
      const tempDir = createTemporaryDirectory("obsidian-bin-test-");
      const fakeBinary = path.join(tempDir, "custom-obsidian");
      writeFileSync(fakeBinary, "echo obsidian", { mode: 0o755 });

      const binaryPath = findObsidianBinary({
        env: { OBSIDIAN_PATH: fakeBinary },
        platform: "darwin",
        existsSync: (p: string) => p === fakeBinary,
      });

      expect(binaryPath).toBe(fakeBinary);
    });

    it("macOS에서 기본 설치 경로를 탐색하여 존재하는 첫 경로를 반환한다", () => {
      const defaultMacPath = "/Applications/Obsidian.app/Contents/MacOS/Obsidian";

      const binaryPath = findObsidianBinary({
        env: {},
        platform: "darwin",
        existsSync: (p: string) => p === defaultMacPath,
      });

      expect(binaryPath).toBe(defaultMacPath);
    });

    it("Windows에서 %LOCALAPPDATA% 경로를 우선 탐색한다", () => {
      const localAppData = "C:\\Users\\Test\\AppData\\Local";
      const expectedWinPath = path.join(localAppData, "Programs", "Obsidian", "Obsidian.exe");

      const binaryPath = findObsidianBinary({
        env: { LOCALAPPDATA: localAppData },
        platform: "win32",
        existsSync: (p: string) => p === expectedWinPath,
      });

      expect(binaryPath).toBe(expectedWinPath);
    });

    it("지원 바이너리를 찾지 못하면 오류를 발생시킨다", () => {
      expect(() =>
        findObsidianBinary({
          env: {},
          platform: "darwin",
          existsSync: () => false,
        })
      ).toThrow("Obsidian 실행 바이너리를 찾을 수 없습니다");
    });
  });

  describe("prepareIsolatedSandbox", () => {
    it("1회용 vault, user-data 생성 및 leaf-search 자동 활성화 설정을 구성한다", () => {
      const runDir = createTemporaryDirectory("leaf-search-run-");
      const projectRoot = createTemporaryDirectory("leaf-search-proj-");
      const distDir = path.join(projectRoot, "dist");
      mkdirSync(distDir, { recursive: true });
      writeFileSync(path.join(distDir, "main.js"), "console.log('main');");
      writeFileSync(path.join(distDir, "manifest.json"), "{}");
      writeFileSync(path.join(distDir, "styles.css"), "body {}");

      const sandbox = prepareIsolatedSandbox(runDir, projectRoot);

      expect(sandbox.vaultPath).toBe(path.join(runDir, "vault"));
      expect(sandbox.userDataPath).toBe(path.join(runDir, "user-data"));
      expect(existsSync(sandbox.vaultPath)).toBe(true);
      expect(existsSync(sandbox.userDataPath)).toBe(true);

      const communityPluginsPath = path.join(
        sandbox.vaultPath,
        ".obsidian",
        "community-plugins.json"
      );
      expect(existsSync(communityPluginsPath)).toBe(true);
      const enabled = JSON.parse(readFileSync(communityPluginsPath, "utf8")) as string[];
      expect(enabled).toContain("leaf-search");

      const deployedPluginDir = path.join(
        sandbox.vaultPath,
        ".obsidian",
        "plugins",
        "leaf-search"
      );
      expect(existsSync(path.join(deployedPluginDir, "main.js"))).toBe(true);

      const userObsidianJsonPath = path.join(
        sandbox.userDataPath,
        "obsidian.json"
      );
      expect(existsSync(userObsidianJsonPath)).toBe(true);
      const userConfig = JSON.parse(readFileSync(userObsidianJsonPath, "utf8")) as {
        vaults?: Record<string, { path: string; open?: boolean }>;
      };
      expect(userConfig.vaults).toBeDefined();
      const vaultEntries = Object.values(userConfig.vaults ?? {});
      expect(
        vaultEntries.some((v) => v.path === sandbox.vaultPath && v.open === true)
      ).toBe(true);
    });
  });

  describe("buildLaunchArguments", () => {
    it("userDataPath, port, vaultPath 인수를 정확히 구성한다", () => {
      const args = buildLaunchArguments({
        userDataPath: "/tmp/run-1/user-data",
        port: 9222,
        vaultPath: "/tmp/run-1/vault",
      });

      expect(args).toEqual([
        "--user-data-dir=/tmp/run-1/user-data",
        "--remote-debugging-port=9222",
        "/tmp/run-1/vault",
      ]);
    });
  });

  describe("waitForCdpPort", () => {
    it("엔드포인트가 200을 반환할 때 성공한다", async () => {
      let callCount = 0;
      const fakeHttpGet = (_url: string, cb: (res: { statusCode: number }) => void) => {
        callCount++;
        setTimeout(() => {
          cb({ statusCode: callCount >= 2 ? 200 : 503 });
        }, 10);
        return {
          on: () => {},
          end: () => {},
        };
      };

      const ready = await waitForCdpPort(9222, {
        retries: 5,
        delay: 20,
        httpGet: fakeHttpGet as unknown as typeof import("node:http").get,
      });

      expect(ready).toBe(true);
      expect(callCount).toBeGreaterThanOrEqual(2);
    });
  });

  describe("connectCdpBridge", () => {
    it("CDP를 통해 page.evaluate 기반의 디스패치 및 가비지 컬렉션을 제공한다", async () => {
      const { connectCdpBridge } = await import(
        "../scripts/runtime-validation/obsidian-bridge.mjs"
      );

      let evaluatedMethod: string | null = null;
      let gcCalled = false;
      const fakePage = {
        waitForFunction: async () => {},
        evaluate: async (
          _fn: unknown,
          args?: { methodName?: string; args?: unknown[] }
        ) => {
          if (args?.methodName) {
            evaluatedMethod = args.methodName;
            return { cdpSuccess: true, method: args.methodName };
          }
          return undefined;
        },
        context: () => ({
          newCDPSession: async () => ({
            send: async (command: string) => {
              if (command === "HeapProfiler.collectGarbage") {
                gcCalled = true;
              }
            },
          }),
        }),
      };
      const fakeBrowser = {
        contexts: () => [
          {
            pages: () => [fakePage],
          },
        ],
        close: async () => {},
      };
      const fakeChromium = {
        connectOverCDP: async (_endpoint: string) => fakeBrowser,
      };

      const bridge = await connectCdpBridge(9222, {
        chromiumModule: fakeChromium as unknown as typeof import("playwright").chromium,
      });

      const res = await bridge.dispatch("getStatus");
      expect(res).toEqual({ cdpSuccess: true, method: "getStatus" });
      expect(evaluatedMethod).toBe("getStatus");

      await bridge.collectGarbage();
      expect(gcCalled).toBe(true);

      await bridge.close();
    });
  });
});
