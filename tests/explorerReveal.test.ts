import { describe, expect, it, vi } from "vitest";
import type { App, TFolder, WorkspaceLeaf } from "obsidian";
import { ExplorerRevealAdapter } from "../src/navigation/ExplorerRevealAdapter";

// Creates a folder test double with a parent chain.
function createFolder(path: string, isRoot = false): TFolder {
  const parts = path.split("/").filter(Boolean);
  const name = parts.length > 0 ? parts[parts.length - 1]! : "/";
  const parentPath = parts.slice(0, -1).join("/");

  const folder = {
    path,
    name,
    isRoot: () => isRoot,
    parent: isRoot
      ? null
      : parentPath === ""
      ? createFolder("/", true)
      : createFolder(parentPath, false),
  } as unknown as TFolder;

  return folder;
}

describe("ExplorerRevealAdapter", () => {
  it("조상 폴더 목록을 root -> parent 순서로 계산해야 한다", () => {
    const adapter = new ExplorerRevealAdapter({} as App);
    const deepFolder = createFolder("a/b/c/d");

    const ancestors = adapter.getAncestorsRootToLeaf(deepFolder);
    expect(ancestors.map((f) => f.path)).toEqual(["a", "a/b", "a/b/c"]);
  });

  it("루트 바로 아래 폴더의 조상 목록은 빈 배열이어야 한다", () => {
    const adapter = new ExplorerRevealAdapter({} as App);
    const rootChild = createFolder("projects");

    const ancestors = adapter.getAncestorsRootToLeaf(rootChild);
    expect(ancestors).toEqual([]);
  });

  it("File Explorer leaf가 없을 경우 실패 결과를 안전하게 반환해야 한다", async () => {
    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([]),
        revealLeaf: vi.fn(),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    const result = await adapter.revealFolder(folder);
    expect(result.revealed).toBe(false);
    expect(result.reason).toBe("File Explorer leaf not found");
  });

  it("File Explorer leaf는 열되 대상 요소가 없으면 실패 결과를 반환해야 한다", async () => {
    const mockLeaf = {
      view: {},
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
        setActiveLeaf: vi.fn(),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    const result = await adapter.revealFolder(folder);
    expect(mockApp.workspace.revealLeaf).toHaveBeenCalledWith(mockLeaf);
    expect(mockApp.workspace.setActiveLeaf).toHaveBeenCalledWith(mockLeaf, {
      focus: true,
    });
    expect(result.revealed).toBe(false);
    expect(result.reason).toBe(
      "Folder elements could not be located in DOM"
    );
  });

  it("internalPlugins의 file-explorer instance가 있을 때 revealInFolder 및 setFocusedItem을 호출해야 한다", async () => {
    const mockRevealInFolder = vi.fn();
    const mockSetFocusedItem = vi.fn();
    const mockEl = {
      scrollIntoView: vi.fn(),
      classList: { add: vi.fn(), remove: vi.fn() },
      focus: vi.fn(),
    };

    const mockItem = {
      selfEl: mockEl,
    };

    const mockView = {
      fileItems: {
        projects: mockItem,
      },
      setFocusedItem: mockSetFocusedItem,
    };

    const mockLeaf = {
      view: mockView,
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
        setActiveLeaf: vi.fn(),
      },
      internalPlugins: {
        plugins: {
          "file-explorer": {
            instance: {
              revealInFolder: mockRevealInFolder,
            },
          },
        },
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    const result = await adapter.revealFolder(folder);

    expect(mockRevealInFolder).toHaveBeenCalledWith(folder);
    expect(mockSetFocusedItem).toHaveBeenCalledWith(mockItem);
    expect(mockEl.focus).toHaveBeenCalled();
    expect(result.revealed).toBe(true);
  });

  it("하이라이트 적용 후 clearHighlight 호출 시 하이라이트 클래스가 정상 제거되어야 한다", async () => {
    const mockEl = {
      scrollIntoView: vi.fn(),
      classList: {
        add: vi.fn(),
        remove: vi.fn(),
      },
      focus: vi.fn(),
    };

    const mockView = {
      fileItems: {
        projects: {
          selfEl: mockEl,
        },
      },
    };

    const mockLeaf = {
      view: mockView,
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    await adapter.revealFolder(folder);
    expect(mockEl.classList.add).toHaveBeenCalledWith("leaf-search-folder-target");

    adapter.clearHighlight();
    expect(mockEl.classList.remove).toHaveBeenCalledWith("leaf-search-folder-target");
  });


  it("스크롤 컨테이너(.nav-files-container)가 존재할 때 상대 오프셋을 계산하여 scrollTop을 보정해야 한다", async () => {
    const mockContainer = {
      getBoundingClientRect: vi.fn().mockReturnValue({ top: 100, height: 400 }),
      scrollTop: 0,
    };

    const mockEl = {
      scrollIntoView: vi.fn(),
      getBoundingClientRect: vi.fn().mockReturnValue({ top: 400, height: 40 }),
      closest: vi.fn().mockReturnValue(mockContainer),
      classList: {
        add: vi.fn(),
        remove: vi.fn(),
      },
      focus: vi.fn(),
    };

    const mockView = {
      fileItems: {
        projects: {
          selfEl: mockEl,
        },
      },
      navFileContainerEl: mockContainer as unknown as HTMLElement,
    };

    const mockLeaf = {
      view: mockView,
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    await adapter.revealFolder(folder);

    // container center = 100 + 200 = 300
    // target center = 400 + 20 = 420
    // diff = 420 - 300 = 120
    expect(mockContainer.scrollTop).toBe(120);
  });


  it("조상 폴더들의 setCollapsed(false)를 순차적으로 호출해야 한다", async () => {
    const parentSetCollapsed = vi.fn();
    const mockView = {
      fileItems: {
        projects: {
          setCollapsed: parentSetCollapsed,
        },
      },
    };

    const mockLeaf = {
      view: mockView,
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const targetFolder = createFolder("projects/sub");

    await adapter.revealFolder(targetFolder);
    expect(parentSetCollapsed).toHaveBeenCalledWith(false);
  });

  it("대상 DOM 요소가 있을 때 scrollIntoView 및 하이라이트를 적용해야 한다", async () => {
    const mockEl = {
      scrollIntoView: vi.fn(),
      classList: {
        add: vi.fn(),
        remove: vi.fn(),
      },
      focus: vi.fn(),
    };

    const mockView = {
      fileItems: {
        projects: {
          selfEl: mockEl,
        },
      },
    };

    const mockLeaf = {
      view: mockView,
    } as unknown as WorkspaceLeaf;

    const mockApp = {
      workspace: {
        getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
        revealLeaf: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as App;

    const adapter = new ExplorerRevealAdapter(mockApp);
    const folder = createFolder("projects");

    const result = await adapter.revealFolder(folder);
    expect(result.revealed).toBe(true);
    expect(mockEl.scrollIntoView).toHaveBeenCalledWith({
      block: "center",
      inline: "nearest",
    });
    expect(mockEl.classList.add).toHaveBeenCalledWith("leaf-search-folder-target");
  });

  describe("revealFile", () => {
    function createFile(path: string, basename: string, parentPath = ""): import("obsidian").TFile {
      return {
        path,
        basename,
        name: `${basename}.md`,
        extension: "md",
        stat: { ctime: 0, mtime: 0, size: 0 },
        vault: {} as any,
        parent: parentPath ? createFolder(parentPath) : createFolder("/", true),
      } as unknown as import("obsidian").TFile;
    }

    it("파일의 부모 폴더들을 순차적으로 펼치고 대상 파일 요소를 중앙 스크롤/하이라이트해야 한다", async () => {
      const parentSetCollapsed = vi.fn();
      const mockFileEl = {
        scrollIntoView: vi.fn(),
        classList: {
          add: vi.fn(),
          remove: vi.fn(),
        },
        focus: vi.fn(),
      };

      const mockView = {
        fileItems: {
          "notes": {
            setCollapsed: parentSetCollapsed,
          },
          "notes/sub": {
            setCollapsed: parentSetCollapsed,
          },
          "notes/sub/target.md": {
            selfEl: mockFileEl,
          },
        },
      };

      const mockLeaf = {
        view: mockView,
      } as unknown as WorkspaceLeaf;

      const mockApp = {
        workspace: {
          getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
          revealLeaf: vi.fn().mockResolvedValue(undefined),
        },
      } as unknown as App;

      const adapter = new ExplorerRevealAdapter(mockApp);
      const file = createFile("notes/sub/target.md", "target", "notes/sub");

      const result = await adapter.revealFile(file);

      expect(parentSetCollapsed).toHaveBeenCalledWith(false);
      expect(mockFileEl.scrollIntoView).toHaveBeenCalledWith({
        block: "center",
        inline: "nearest",
      });
      expect(mockFileEl.classList.add).toHaveBeenCalledWith("leaf-search-folder-target");
      expect(result.revealed).toBe(true);
    });

    it("revealFile에서 internalPlugins의 revealInFolder가 호출되어야 한다", async () => {
      const mockRevealInFolder = vi.fn();
      const mockSetFocusedItem = vi.fn();
      const mockFileEl = {
        scrollIntoView: vi.fn(),
        classList: {
          add: vi.fn(),
          remove: vi.fn(),
        },
        focus: vi.fn(),
      };

      const mockItem = {
        selfEl: mockFileEl,
      };

      const mockView = {
        fileItems: {
          "notes/target.md": mockItem,
        },
        setFocusedItem: mockSetFocusedItem,
      };

      const mockLeaf = {
        view: mockView,
      } as unknown as WorkspaceLeaf;

      const mockApp = {
        workspace: {
          getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
          revealLeaf: vi.fn().mockResolvedValue(undefined),
          setActiveLeaf: vi.fn(),
        },
        internalPlugins: {
          getPluginById: vi.fn().mockReturnValue({
            instance: {
              revealInFolder: mockRevealInFolder,
            },
          }),
        },
      } as unknown as App;

      const adapter = new ExplorerRevealAdapter(mockApp);
      const file = createFile("notes/target.md", "target", "notes");

      const result = await adapter.revealFile(file);

      expect(mockRevealInFolder).toHaveBeenCalledWith(file);
      expect(mockSetFocusedItem).toHaveBeenCalledWith(mockItem);
      expect(mockApp.workspace.setActiveLeaf).toHaveBeenCalledWith(mockLeaf, {
        focus: true,
      });
      expect(result.revealed).toBe(true);
    });

    it("File Explorer leaf가 없을 때 getLeftLeaf로 leaf 생성을 시도하거나 적절히 실패를 반환해야 한다", async () => {
      const mockApp = {
        workspace: {
          getLeavesOfType: vi.fn().mockReturnValue([]),
          getLeftLeaf: vi.fn().mockReturnValue(null),
          revealLeaf: vi.fn(),
        },
      } as unknown as App;

      const adapter = new ExplorerRevealAdapter(mockApp);
      const file = createFile("target.md", "target");

      const result = await adapter.revealFile(file);
      expect(result.revealed).toBe(false);
      expect(result.reason).toBe("File Explorer leaf not found");
    });

    it("revealFile 호출 시 focusTarget이 false이면 대상 요소에 focus를 호출하지 않아야 한다", async () => {
      const mockFileEl = {
        scrollIntoView: vi.fn(),
        classList: {
          add: vi.fn(),
          remove: vi.fn(),
        },
        focus: vi.fn(),
      };

      const mockView = {
        fileItems: {
          "notes/target.md": {
            selfEl: mockFileEl,
          },
        },
      };

      const mockLeaf = {
        view: mockView,
      } as unknown as WorkspaceLeaf;

      const mockApp = {
        workspace: {
          getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
          revealLeaf: vi.fn().mockResolvedValue(undefined),
        },
      } as unknown as App;

      const adapter = new ExplorerRevealAdapter(mockApp);
      const file = createFile("notes/target.md", "target", "notes");

      await adapter.revealFile(file, { focusTarget: false });

      expect(mockFileEl.scrollIntoView).toHaveBeenCalled();
      expect(mockFileEl.classList.add).toHaveBeenCalledWith("leaf-search-folder-target");
      expect(mockFileEl.focus).not.toHaveBeenCalled();
    });

    it("dispose 후 60ms 및 160ms 보정 timer가 DOM을 다시 스크롤하지 않는다", async () => {
      vi.useFakeTimers();

      try {
        const mockFileEl = {
          scrollIntoView: vi.fn(),
          classList: { add: vi.fn(), remove: vi.fn() },
          focus: vi.fn(),
        };
        const mockLeaf = {
          view: {
            fileItems: {
              "notes/target.md": { selfEl: mockFileEl },
            },
          },
        } as unknown as WorkspaceLeaf;
        const app = {
          workspace: {
            getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
            revealLeaf: vi.fn().mockResolvedValue(undefined),
          },
        } as unknown as App;
        const adapter = new ExplorerRevealAdapter(app);
        const reveal = adapter.revealFile(
          createFile("notes/target.md", "target", "notes")
        );
        await vi.advanceTimersByTimeAsync(32);
        await reveal;
        expect(mockFileEl.scrollIntoView).toHaveBeenCalledTimes(1);

        (adapter as unknown as { dispose?: () => void }).dispose?.();
        await vi.advanceTimersByTimeAsync(160);

        expect(mockFileEl.scrollIntoView).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("대기 중인 RAF가 끝나도 dispose 이후 하이라이트를 적용하지 않는다", async () => {
      const frames = new Map<number, FrameRequestCallback>();
      let nextFrameId = 1;
      vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
        const id = nextFrameId++;
        frames.set(id, callback);
        return id;
      }));
      vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => {
        frames.delete(id);
      }));

      try {
        const mockFileEl = {
          scrollIntoView: vi.fn(),
          classList: { add: vi.fn(), remove: vi.fn() },
          focus: vi.fn(),
        };
        const mockLeaf = {
          view: {
            fileItems: {
              "notes/target.md": { selfEl: mockFileEl },
            },
          },
        } as unknown as WorkspaceLeaf;
        const app = {
          workspace: {
            getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
            revealLeaf: vi.fn().mockResolvedValue(undefined),
          },
        } as unknown as App;
        const adapter = new ExplorerRevealAdapter(app);
        const reveal = adapter.revealFile(
          createFile("notes/target.md", "target", "notes")
        );
        await Promise.resolve();
        await Promise.resolve();

        (adapter as unknown as { dispose?: () => void }).dispose?.();
        while (frames.size > 0) {
          const callbacks = Array.from(frames.values());
          frames.clear();
          callbacks.forEach((callback) => callback(0));
          await Promise.resolve();
        }
        const result = await reveal;

        expect(mockFileEl.classList.add).not.toHaveBeenCalled();
        expect(result.cancelled).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("동일 basename의 다른 경로 요소를 대상 파일로 선택하지 않는다", async () => {
      vi.useFakeTimers();

      try {
        const wrongFileEl = {
          scrollIntoView: vi.fn(),
          classList: { add: vi.fn(), remove: vi.fn() },
          focus: vi.fn(),
        };
        const wrongTitleContent = {
          textContent: "target",
          closest: vi.fn().mockReturnValue(wrongFileEl),
        };
        const container = {
          querySelector: vi.fn().mockReturnValue(null),
          querySelectorAll: vi.fn().mockReturnValue([wrongTitleContent]),
        };
        const mockLeaf = {
          view: { containerEl: container },
        } as unknown as WorkspaceLeaf;
        const app = {
          workspace: {
            getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
            revealLeaf: vi.fn().mockResolvedValue(undefined),
            getActiveFile: vi.fn().mockReturnValue(null),
          },
        } as unknown as App;
        const adapter = new ExplorerRevealAdapter(app);
        const reveal = adapter.revealFile(
          createFile("notes-a/target.md", "target", "notes-a")
        );
        await vi.runAllTimersAsync();
        const result = await reveal;

        expect(result.revealed).toBe(false);
        expect(wrongFileEl.classList.add).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("선택한 Explorer view에 컨테이너가 없으면 전역 document의 동일 경로 요소를 사용하지 않는다", async () => {
      vi.useFakeTimers();
      const globalFileEl = {
        scrollIntoView: vi.fn(),
        classList: { add: vi.fn(), remove: vi.fn() },
        focus: vi.fn(),
      };
      const documentQuery = vi.fn().mockReturnValue(globalFileEl);
      vi.stubGlobal("document", {
        querySelector: documentQuery,
        querySelectorAll: vi.fn().mockReturnValue([]),
      });

      try {
        const mockLeaf = {
          view: {},
        } as unknown as WorkspaceLeaf;
        const app = {
          workspace: {
            getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
            revealLeaf: vi.fn().mockResolvedValue(undefined),
            getActiveFile: vi.fn().mockReturnValue(null),
          },
        } as unknown as App;
        const adapter = new ExplorerRevealAdapter(app);
        const reveal = adapter.revealFile(
          createFile("notes/target.md", "target", "notes")
        );
        await vi.runAllTimersAsync();
        await reveal;

        expect(globalFileEl.classList.add).not.toHaveBeenCalled();
        expect(documentQuery).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    });

    it("연속 reveal 요청에서는 마지막 요청만 하이라이트를 적용한다", async () => {
      vi.useFakeTimers();

      try {
        const firstEl = {
          scrollIntoView: vi.fn(),
          classList: { add: vi.fn(), remove: vi.fn() },
          focus: vi.fn(),
        };
        const secondEl = {
          scrollIntoView: vi.fn(),
          classList: { add: vi.fn(), remove: vi.fn() },
          focus: vi.fn(),
        };
        const mockLeaf = {
          view: {
            fileItems: {
              "first.md": { selfEl: firstEl },
              "second.md": { selfEl: secondEl },
            },
          },
        } as unknown as WorkspaceLeaf;
        const app = {
          workspace: {
            getLeavesOfType: vi.fn().mockReturnValue([mockLeaf]),
            revealLeaf: vi.fn().mockResolvedValue(undefined),
            getActiveFile: vi.fn().mockReturnValue(null),
          },
        } as unknown as App;
        const adapter = new ExplorerRevealAdapter(app);

        const firstReveal = adapter.revealFile(createFile("first.md", "first"));
        const secondReveal = adapter.revealFile(createFile("second.md", "second"));
        await vi.advanceTimersByTimeAsync(32);
        const [firstResult] = await Promise.all([firstReveal, secondReveal]);

        expect(firstResult.cancelled).toBe(true);
        expect(firstEl.classList.add).not.toHaveBeenCalled();
        expect(secondEl.classList.add).toHaveBeenCalledWith(
          "leaf-search-folder-target"
        );
        vi.clearAllTimers();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
