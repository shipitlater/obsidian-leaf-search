import { vi } from "vitest";
import type { App } from "obsidian";
import type { ExplorerRevealAdapter } from "../../src/navigation/ExplorerRevealAdapter";
import type { NavigationService } from "../../src/navigation/NavigationService";
import type { SearchCoordinator } from "../../src/search/SearchCoordinator";

export interface ModalTestSetup {
  mockApp: App;
  mockSearchCoordinator: SearchCoordinator;
  mockRevealAdapter: ExplorerRevealAdapter;
  mockNavigationService: NavigationService;
}

/**
 * Creates the shared SearchModal dependency setup used by modal tests.
 * Individual tests can override defaults with vi.mocked(...).
 */
export function createModalTestSetup(): ModalTestSetup {
  const mockApp = {
    vault: {
      getAllFolders: vi.fn().mockReturnValue([]),
      getAbstractFileByPath: vi.fn(),
    },
    workspace: {},
  } as unknown as App;

  const mockSearchCoordinator = {
    searchTabs: vi.fn().mockReturnValue({ id: "open-tabs", label: "열린 탭", items: [] }),
    searchFolders: vi.fn().mockReturnValue({ id: "folders", label: "Folders", items: [] }),
    searchUnified: vi.fn().mockReturnValue({ sections: [], totalHits: 0, indexState: "ready" }),
    subscribeIndexState: vi.fn().mockReturnValue(() => {}),
  } as unknown as SearchCoordinator;

  const mockRevealAdapter = {
    revealFolder: vi.fn(),
    clearHighlight: vi.fn(),
  } as unknown as ExplorerRevealAdapter;

  const mockNavigationService = {
    activateOpenTab: vi.fn().mockResolvedValue(undefined),
    openNote: vi.fn().mockResolvedValue(undefined),
  } as unknown as NavigationService;

  return {
    mockApp,
    mockSearchCoordinator,
    mockRevealAdapter,
    mockNavigationService,
  };
}
