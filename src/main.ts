import { Plugin } from "obsidian";
import { registerCommands } from "./commands/registerCommands";
import { initI18n } from "./i18n/i18n";
import { VaultIndexSynchronizer } from "./lifecycle/VaultIndexSynchronizer";
import { SearchModal } from "./modal/SearchModal";
import { ExplorerRevealAdapter } from "./navigation/ExplorerRevealAdapter";
import { NavigationService } from "./navigation/NavigationService";
import { ExcerptService } from "./search/ExcerptService";
import { FolderSearchService } from "./search/FolderSearchService";
import { MarkdownIndexService } from "./search/MarkdownIndexService";
import { OpenTabService } from "./search/OpenTabService";
import { SearchCoordinator } from "./search/SearchCoordinator";
import { LeafSearchSettingTab, type LeafSearchPluginInterface } from "./settings/LeafSearchSettingTab";
import { normalizeSettings, type LeafSearchSettings } from "./settings/settingsTypes";

/** Owns the plugin services and coordinates their startup and cleanup. */
export default class LeafSearchPlugin extends Plugin implements LeafSearchPluginInterface {
  settings!: LeafSearchSettings;
  markdownIndexService!: MarkdownIndexService;
  vaultIndexSynchronizer!: VaultIndexSynchronizer;
  excerptService!: ExcerptService;
  folderSearchService!: FolderSearchService;
  openTabService!: OpenTabService;
  explorerRevealAdapter!: ExplorerRevealAdapter;
  navigationService!: NavigationService;
  searchCoordinator!: SearchCoordinator;

  activeModal: SearchModal | null = null;
  private initialIndexPromise: Promise<void> | null = null;
  private isUnloaded = false;

  /** Builds the service graph, registers integrations, and starts indexing. */
  async onload(): Promise<void> {
    await this.loadSettings();
    initI18n(this.settings.language);

    this.markdownIndexService = new MarkdownIndexService();
    this.excerptService = new ExcerptService();
    this.folderSearchService = new FolderSearchService();
    this.openTabService = new OpenTabService();
    this.explorerRevealAdapter = new ExplorerRevealAdapter(this.app);
    this.navigationService = new NavigationService(this.app, this.openTabService);
    this.searchCoordinator = new SearchCoordinator(
      this.markdownIndexService,
      this.openTabService,
      this.excerptService,
      this.folderSearchService
    );
    this.vaultIndexSynchronizer = new VaultIndexSynchronizer(
      this.app.vault,
      this.app.metadataCache,
      this.markdownIndexService
    );

    // Track active leaves so tab results can use recent activity as a tie-breaker.
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf) {
          this.openTabService.trackActiveLeaf(leaf);
        }
      })
    );

    this.addSettingTab(new LeafSearchSettingTab(this.app, this));
    registerCommands(this);

    // Obsidian emits "create" for every existing file until the layout is ready.
    this.app.workspace.onLayoutReady(() => this.startIndexing());
  }

  /** Starts vault synchronization and builds the initial index in the background. */
  private startIndexing(): void {
    if (this.isUnloaded) {
      return;
    }

    // Keep the in-memory index aligned with changes made during and after the build.
    this.vaultIndexSynchronizer.registerEvents(this);

    const initialIndexPromise = this.markdownIndexService.buildInitialIndex(
      this.app.vault,
      this.app.metadataCache
    );
    this.initialIndexPromise = initialIndexPromise;
    const clearInitialIndexPromise = (): void => {
      if (this.initialIndexPromise === initialIndexPromise) {
        this.initialIndexPromise = null;
      }
    };
    void initialIndexPromise.then(clearInitialIndexPromise, (error: unknown) => {
      clearInitialIndexPromise();
      console.error("[leaf-search] 초기 인덱스 작업 실패:", error);
    });
  }

  /** Releases every long-lived reference and pending background resource. */
  onunload(): void {
    this.isUnloaded = true;
    if (this.activeModal) {
      this.activeModal.close();
      this.activeModal = null;
    }
    if (this.vaultIndexSynchronizer) {
      this.vaultIndexSynchronizer.dispose();
    }
    if (this.navigationService) {
      this.navigationService.dispose();
    }
    if (this.explorerRevealAdapter) {
      this.explorerRevealAdapter.dispose();
    }
    if (this.markdownIndexService) {
      this.markdownIndexService.dispose();
    }
    this.initialIndexPromise = null;
  }

  async loadSettings(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
