import { describe, expect, it, vi } from "vitest";
import type { TFile, Vault, Workspace, WorkspaceLeaf } from "obsidian";
import { OpenTabService } from "../src/search/OpenTabService";

function createMockLeaf(options: {
  viewType?: string;
  filePath?: string;
  fileName?: string;
  isPopout?: boolean;
  isPinned?: boolean;
  isDeferred?: boolean;
  viewState?: { type: string; state?: { file?: string }; pinned?: boolean };
  activeTime?: number;
  root?: unknown;
  vault?: Vault;
}): WorkspaceLeaf {
  const fileObj = options.filePath
    ? ({
        path: options.filePath,
        basename: options.fileName ?? options.filePath.split("/").pop()?.replace(/\.md$/, "") ?? "",
        extension: options.filePath.split(".").pop() ?? "md",
        name: (options.fileName ?? options.filePath.split("/").pop()?.replace(/\.md$/, "") ?? "") + ".md",
      } as TFile)
    : null;

  const leaf = {
    isDeferred: options.isDeferred ?? false,
    activeTime: options.activeTime,
    pinned: options.isPinned ?? false,
    view: options.isDeferred
      ? {
          getViewType: () => "empty",
          file: null,
        }
      : {
          getViewType: () => options.viewType ?? "markdown",
          file: fileObj,
          editor: {
            focus: vi.fn(),
          },
        },
    getViewState: () =>
      options.viewState ?? {
        type: options.viewType ?? "markdown",
        state: options.filePath ? { file: options.filePath } : {},
        pinned: options.isPinned,
      },
    getContainer: () => ({
      win: options.isPopout ? {} : (typeof window !== "undefined" ? window : globalThis),
    }),
    getRoot: () => options.root ?? {},
    app: {
      vault: options.vault,
    },
  } as unknown as WorkspaceLeaf;

  return leaf;
}

function createMockVault(files: Record<string, TFile>): Vault {
  return {
    getAbstractFileByPath: (path: string) => files[path] ?? null,
  } as unknown as Vault;
}

function createMockWorkspace(
  leaves: WorkspaceLeaf[],
  options?: { leftSplit?: unknown; rightSplit?: unknown }
): Workspace {
  return {
    leftSplit: options?.leftSplit ?? { id: "left-split" },
    rightSplit: options?.rightSplit ?? { id: "right-split" },
    iterateAllLeaves: (callback: (leaf: WorkspaceLeaf) => void) => {
      leaves.forEach(callback);
    },
  } as unknown as Workspace;
}

describe("OpenTabService", () => {
  describe("getOpenTabs", () => {
    it("Markdown view leaf만 수집하고 비-Markdown leaf는 제외한다", () => {
      const mdLeaf1 = createMockLeaf({ viewType: "markdown", filePath: "Notes/Idea.md" });
      const mdLeaf2 = createMockLeaf({ viewType: "markdown", filePath: "Daily/2026-08-23.md" });
      const explorerLeaf = createMockLeaf({ viewType: "file-explorer" });
      const nonFileMdLeaf = createMockLeaf({ viewType: "markdown", filePath: undefined });
      const canvasLeaf = createMockLeaf({ viewType: "canvas", filePath: "Canvas/board.canvas" });

      const workspace = createMockWorkspace([mdLeaf1, explorerLeaf, mdLeaf2, nonFileMdLeaf, canvasLeaf]);
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace);

      expect(tabs).toHaveLength(2);
      expect(tabs[0]?.path).toBe("Notes/Idea.md");
      expect(tabs[0]?.title).toBe("Idea");
      expect(tabs[1]?.path).toBe("Daily/2026-08-23.md");
      expect(tabs[1]?.title).toBe("2026-08-23");
    });

    it("지연 로딩(isDeferred: true) 상태인 백그라운드 마크다운 탭도 정상 수집한다", () => {
      const activeLeaf = createMockLeaf({
        viewType: "markdown",
        filePath: "Notes/Active.md",
        isDeferred: false,
      });

      const deferredLeaf = createMockLeaf({
        isDeferred: true,
        viewState: {
          type: "markdown",
          state: { file: "Notes/Deferred.md" },
        },
      });

      const deferredNonMdLeaf = createMockLeaf({
        isDeferred: true,
        viewState: {
          type: "canvas",
          state: { file: "Canvas/board.canvas" },
        },
      });

      const vault = createMockVault({
        "Notes/Active.md": { path: "Notes/Active.md", basename: "Active", extension: "md" } as TFile,
        "Notes/Deferred.md": { path: "Notes/Deferred.md", basename: "Deferred", extension: "md" } as TFile,
        "Canvas/board.canvas": { path: "Canvas/board.canvas", basename: "board", extension: "canvas" } as TFile,
      });

      const workspace = createMockWorkspace([activeLeaf, deferredLeaf, deferredNonMdLeaf]);
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace, vault);

      expect(tabs).toHaveLength(2);
      expect(tabs.map((t) => t.path)).toEqual(["Notes/Active.md", "Notes/Deferred.md"]);
      expect(tabs[1]?.title).toBe("Deferred");
    });

    it("active-leaf-change 기록이 없을 때 leaf.activeTime을 fallback으로 적용한다", () => {
      const leaf1 = createMockLeaf({
        viewType: "markdown",
        filePath: "A.md",
        activeTime: 1000,
      });
      const leaf2 = createMockLeaf({
        viewType: "markdown",
        filePath: "B.md",
        activeTime: 2000,
      });

      const workspace = createMockWorkspace([leaf1, leaf2]);
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace);

      expect(tabs[0]?.lastActivatedAt).toBe(1000);
      expect(tabs[1]?.lastActivatedAt).toBe(2000);
    });

    it("active-leaf-change로 기록된 MRU 타임스탬프가 있으면 leaf.activeTime보다 우선한다", () => {
      const leaf1 = createMockLeaf({
        viewType: "markdown",
        filePath: "A.md",
        activeTime: 1000,
      });
      const leaf2 = createMockLeaf({
        viewType: "markdown",
        filePath: "B.md",
        activeTime: 2000,
      });

      const service = new OpenTabService();
      const now = 5000;
      service.trackActiveLeaf(leaf1, now);

      const workspace = createMockWorkspace([leaf1, leaf2]);
      const tabs = service.getOpenTabs(workspace);

      expect(tabs[0]?.lastActivatedAt).toBe(5000);
      expect(tabs[1]?.lastActivatedAt).toBe(2000);
    });

    it("좌측 또는 우측 사이드바에 위치한 leaf는 열린 탭 목록에서 제외한다", () => {
      const leftSplit = { id: "left-sidebar" };
      const rightSplit = { id: "right-sidebar" };

      const mainLeaf = createMockLeaf({
        viewType: "markdown",
        filePath: "Main.md",
        root: { id: "main-split" },
      });
      const sidebarLeaf = createMockLeaf({
        viewType: "markdown",
        filePath: "Sidebar.md",
        root: leftSplit,
      });

      const workspace = createMockWorkspace([mainLeaf, sidebarLeaf], { leftSplit, rightSplit });
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace);

      expect(tabs).toHaveLength(1);
      expect(tabs[0]?.path).toBe("Main.md");
    });

    it("고정된(pinned: true) 탭은 isPinned 속성이 true로 설정된다", () => {
      const normalLeaf = createMockLeaf({ viewType: "markdown", filePath: "Normal.md", isPinned: false });
      const pinnedLeaf = createMockLeaf({ viewType: "markdown", filePath: "Pinned.md", isPinned: true });

      const workspace = createMockWorkspace([normalLeaf, pinnedLeaf]);
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace);

      expect(tabs).toHaveLength(2);
      expect(tabs[0]?.isPinned).toBe(false);
      expect(tabs[1]?.isPinned).toBe(true);
    });

    it("동일 파일이 여러 leaf에 열려 있으면 모든 leaf(팝아웃 포함)에 isDuplicated가 true로 설정된다", () => {
      const leaf1 = createMockLeaf({ viewType: "markdown", filePath: "Shared.md", isPopout: false });
      const leaf2 = createMockLeaf({ viewType: "markdown", filePath: "Shared.md", isPopout: false });
      const leaf3 = createMockLeaf({ viewType: "markdown", filePath: "Shared.md", isPopout: true });
      const uniqueLeaf = createMockLeaf({ viewType: "markdown", filePath: "Unique.md", isPopout: false });

      const workspace = createMockWorkspace([leaf1, leaf2, leaf3, uniqueLeaf]);
      const service = new OpenTabService();

      const tabs = service.getOpenTabs(workspace);

      expect(tabs).toHaveLength(4);

      const sharedTabs = tabs.filter((t) => t.path === "Shared.md");
      expect(sharedTabs).toHaveLength(3);
      for (const tab of sharedTabs) {
        expect(tab?.isDuplicated).toBe(true);
      }

      const uniqueTab = tabs.find((t) => t.path === "Unique.md");
      expect(uniqueTab?.isDuplicated).toBe(false);
    });
  });

  describe("isLeafAlive", () => {
    it("leaf가 workspace에 존재하고 파일 경로가 일치하면 true를 반환한다", () => {
      const leaf = createMockLeaf({ viewType: "markdown", filePath: "Notes/test.md" });
      const file = (leaf.view as unknown as { file: TFile }).file;
      const workspace = createMockWorkspace([leaf]);

      const service = new OpenTabService();
      expect(service.isLeafAlive(workspace, leaf, file)).toBe(true);
    });

    it("지연 로딩(isDeferred: true) 상태인 leaf도 파일 경로가 일치하면 true를 반환한다", () => {
      const deferredLeaf = createMockLeaf({
        isDeferred: true,
        viewState: {
          type: "markdown",
          state: { file: "Notes/deferred-alive.md" },
        },
      });
      const file = {
        path: "Notes/deferred-alive.md",
        basename: "deferred-alive",
        extension: "md",
      } as TFile;

      const vault = createMockVault({
        "Notes/deferred-alive.md": file,
      });

      const workspace = createMockWorkspace([deferredLeaf]);
      const service = new OpenTabService();

      expect(service.isLeafAlive(workspace, deferredLeaf, file, vault)).toBe(true);
    });

    it("leaf가 workspace에서 닫혔거나 파일이 변경되었으면 false를 반환한다", () => {
      const leaf = createMockLeaf({ viewType: "markdown", filePath: "Notes/test.md" });
      const file = (leaf.view as unknown as { file: TFile }).file;
      const workspace = createMockWorkspace([]);

      const service = new OpenTabService();
      expect(service.isLeafAlive(workspace, leaf, file)).toBe(false);

      // The leaf is no longer valid after switching to another file.
      const modifiedLeaf = createMockLeaf({ viewType: "markdown", filePath: "Notes/other.md" });
      const workspaceWithModified = createMockWorkspace([modifiedLeaf]);
      expect(service.isLeafAlive(workspaceWithModified, modifiedLeaf, file)).toBe(false);
    });
  });
});
