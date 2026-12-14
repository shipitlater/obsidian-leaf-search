/** Runtime and memory validation scenarios executed inside Obsidian's renderer. */

const fs = require('fs');

function sleep(ms) {
  // Skip short waits that browsers may delay indefinitely in a hidden window.
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && ms <= 50) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getPlugin() {
  const plugin = window.app?.plugins?.plugins?.['leaf-search'];
  if (!plugin) {
    throw new Error('LeafSearch plugin is not loaded');
  }
  return plugin;
}

// Each method returns plain data that can cross the temporary-file bridge.
const scenarios = {
  getStatus() {
    const plugin = window.app?.plugins?.plugins?.['leaf-search'];
    const service = plugin?.markdownIndexService;
    const state = typeof service?.getState === 'function' ? service.getState() : service?.state || 'not_loaded';
    const fileCount = window.app?.vault?.getMarkdownFiles ? window.app.vault.getMarkdownFiles().length : 0;
    const isReady = state === 'ready';
    const noteCount = service?.documents ? service.documents.size : 0;

    return {
      vaultName: window.app?.vault?.getName ? window.app.vault.getName() : 'unknown',
      obsidianVersion:
        window.app?.version ||
        (typeof process !== 'undefined' ? process.versions?.electron : 'unknown'),
      markdownFiles: fileCount,
      indexStatus: state,
      indexedNotesCount: noteCount,
      isReady,
      memory: process.memoryUsage ? process.memoryUsage() : {},
    };
  },

  async reloadApp() {
    window.app.commands.executeCommandById('app:reload');
    return { reloaded: true };
  },

  async reloadPlugin() {
    const app = window.app;
    try {
      if (app.plugins?.enabledPlugins?.has?.('leaf-search')) {
        await app.plugins.disablePlugin('leaf-search');
      }
    } catch (e) {
      console.warn('[Validation] disablePlugin warning:', e);
    }
    await sleep(300);
    await app.plugins.enablePlugin('leaf-search');
    await sleep(300);
    return { reloaded: true };
  },

  async verifyIndexingCRUD() {
    const plugin = getPlugin();
    const service = plugin.markdownIndexService;
    const vault = window.app.vault;
    const fileManager = window.app.fileManager;
    const ts = Date.now();

    const results = {};

    async function waitForSearch(token, expectedPath, shouldExist) {
      for (let attempt = 0; attempt < 25; attempt++) {
        const hits = service.search(token).filter((r) => r.id === expectedPath);
        if (shouldExist && hits.length > 0) return true;
        if (!shouldExist && hits.length === 0) return true;
        await sleep(150);
      }
      const finalHits = service.search(token).filter((r) => r.id === expectedPath);
      return shouldExist ? finalHits.length > 0 : finalHits.length === 0;
    }

    // 1. Create file
    const createPath = `crud-create-${ts}.md`;
    await vault.create(createPath, '# Created Note\nUNIQUE_CREATE_TOKEN_1234');
    results.createSuccess = await waitForSearch('UNIQUE_CREATE_TOKEN_1234', createPath, true);

    // 2. Modify file
    const modifyPath = `crud-modify-${ts}.md`;
    const modFile = await vault.create(modifyPath, '# Old Content\nOLD_MODIFY_TOKEN_5678');
    await waitForSearch('OLD_MODIFY_TOKEN_5678', modifyPath, true);
    await vault.modify(modFile, '# New Content\nNEW_MODIFY_TOKEN_5678');
    results.modifyOldRemoved = await waitForSearch('OLD_MODIFY_TOKEN_5678', modifyPath, false);
    results.modifyNewFound = await waitForSearch('NEW_MODIFY_TOKEN_5678', modifyPath, true);

    // 3. Rename file
    const renameOldPath = `crud-rename-old-${ts}.md`;
    const renameNewPath = `crud-rename-new-${ts}.md`;
    const renameFile = await vault.create(renameOldPath, '# Rename Target\nUNIQUE_RENAME_TOKEN_9999');
    await waitForSearch('UNIQUE_RENAME_TOKEN_9999', renameOldPath, true);
    await fileManager.renameFile(renameFile, renameNewPath);
    results.renameOldRemoved = await waitForSearch('UNIQUE_RENAME_TOKEN_9999', renameOldPath, false);
    results.renameNewFound = await waitForSearch('UNIQUE_RENAME_TOKEN_9999', renameNewPath, true);

    // 4. Delete file
    const deletePath = `crud-delete-${ts}.md`;
    const delFile = await vault.create(deletePath, '# Delete Target\nUNIQUE_DELETE_TOKEN_7777');
    await waitForSearch('UNIQUE_DELETE_TOKEN_7777', deletePath, true);
    await vault.delete(delFile, true);
    results.deleteSuccess = await waitForSearch('UNIQUE_DELETE_TOKEN_7777', deletePath, false);

    return results;
  },

  async verifyDeleteRecreateABA() {
    const plugin = getPlugin();
    const service = plugin.markdownIndexService;
    const vault = window.app.vault;
    const ts = Date.now();
    const abaPath = `aba-race-${ts}.md`;

    // Establish the old value before testing delete-and-recreate ordering.
    const f1 = await vault.create(abaPath, '# ABA Old Content\nSECRET_ABA_OLD_TOKEN_ABC');
    await sleep(900);
    const searchOldBefore = service.search('SECRET_ABA_OLD_TOKEN_ABC');

    // Reuse the same path immediately to expose stale asynchronous reads.
    await vault.delete(f1, true);
    await vault.create(abaPath, '# ABA New Content\nSECRET_ABA_NEW_TOKEN_XYZ');
    await sleep(1000);

    const searchOldAfter = service.search('SECRET_ABA_OLD_TOKEN_ABC');
    const searchNewAfter = service.search('SECRET_ABA_NEW_TOKEN_XYZ');

    return {
      oldFoundInitially: searchOldBefore.length > 0,
      oldNotReturnedAfterRecreate: !searchOldAfter.some((r) => r.id === abaPath),
      newReturnedAfterRecreate: searchNewAfter.some((r) => r.id === abaPath),
    };
  },

  async verifyModalSingleInstance() {
    const app = window.app;
    for (let i = 0; i < 10; i++) {
      app.commands.executeCommandById('leaf-search:open');
    }
    await sleep(100);

    const domModals = document.querySelectorAll('.modal-container .modal.leaf-search-modal');
    const plugin = getPlugin();
    const modalCount = domModals.length;
    const hasActiveModal = !!plugin.activeModal;

    if (plugin.activeModal) {
      plugin.activeModal.close();
    }
    await sleep(350);

    const closedDomModals = document.querySelectorAll('.modal-container .modal.leaf-search-modal');
    const activeModalAfterClose = !!plugin.activeModal;

    return {
      maxOneModalDuringSpam: modalCount <= 1,
      hasActiveModal,
      closedDomCountIsZero: closedDomModals.length === 0,
      activeModalCleared: !activeModalAfterClose,
    };
  },

  async verifyNavigationAndReveal() {
    const plugin = getPlugin();
    const app = window.app;
    const results = {};

    // 1. Unified search navigation
    app.commands.executeCommandById('leaf-search:open');
    await sleep(150);
    const inputEl = document.querySelector('.leaf-search-input');
    if (inputEl) {
      inputEl.value = 'MemTest-00001';
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(250);
      const items = document.querySelectorAll('.leaf-search-item');
      results.unifiedSearchFoundItems = items.length > 0;
      if (plugin.activeModal) plugin.activeModal.close();
      await sleep(250);
    }

    // 2. Open tabs switcher
    app.commands.executeCommandById('leaf-search:switch-tab');
    await sleep(150);
    if (plugin.activeModal) {
      results.switchTabModalOpened = true;
      plugin.activeModal.close();
      await sleep(250);
    }

    // 3. Explorer reveal adapter
    const explorerLeaf = app.workspace.getLeavesOfType('file-explorer')[0];
    results.fileExplorerExists = !!explorerLeaf;

    const testFile = app.vault.getMarkdownFiles()[0];
    if (testFile && plugin.explorerRevealAdapter) {
      const fileRevealRes = await plugin.explorerRevealAdapter.revealFile(testFile);
      results.fileRevealSuccess = fileRevealRes?.revealed === true;
    }

    const testFolder = app.vault.getAllLoadedFiles().find((f) => f.children && f.path !== '/');
    if (testFolder && plugin.explorerRevealAdapter) {
      const folderRevealRes = await plugin.explorerRevealAdapter.revealFolder(testFolder);
      results.folderRevealSuccess = folderRevealRes?.revealed === true;
    }

    return results;
  },

  async verifyQueryHistory() {
    const app = window.app;
    const plugin = getPlugin();
    const results = {};

    app.commands.executeCommandById('leaf-search:open');
    await sleep(150);
    const inputEl = document.querySelector('.leaf-search-input');
    if (inputEl) {
      inputEl.value = 'MemTest-QueryHistory-99';
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(100);
    }
    if (plugin.activeModal) {
      plugin.activeModal.close();
    }
    await sleep(250);

    // Reopen modal and verify restored lastQuery
    app.commands.executeCommandById('leaf-search:open');
    await sleep(150);
    const reopenedInput = document.querySelector('.leaf-search-input');
    results.queryRestoredOnReopen = reopenedInput?.value === 'MemTest-QueryHistory-99';

    if (plugin.activeModal) {
      plugin.activeModal.close();
    }
    await sleep(200);

    return results;
  },

  async verifyRecentFiles() {
    const plugin = getPlugin();
    const app = window.app;
    const testFile = app.vault.getMarkdownFiles()[0];
    if (testFile && app.workspace.getLeaf) {
      await app.workspace.getLeaf().openFile(testFile);
      await sleep(100);
    }
    const response = plugin.searchCoordinator.searchUnified('', app.workspace, app.vault);
    return {
      hasRecentSection: response.sections.some((s) => s.isRecent),
      totalRecent: response.totalHits,
      recentCountValid: response.totalHits >= 1,
    };
  },

  async verifyFolderSearchPathHighlight() {
    const plugin = getPlugin();
    const app = window.app;
    const folders = app.vault.getAllFolders();
    const section = plugin.searchCoordinator.searchFolders('Projects Frontend', folders);
    const frontendItem = section.items.find((item) => item.key.includes('Frontend'));
    return {
      folderFound: !!frontendItem,
      hasPathMatchRanges:
        Array.isArray(frontendItem?.pathMatchRanges) && frontendItem.pathMatchRanges.length > 0,
    };
  },

  async verifyDisableDuringOperations() {
    const app = window.app;
    let hadError = false;

    try {
      await app.plugins.disablePlugin('leaf-search');
      await sleep(200);
      await app.plugins.enablePlugin('leaf-search');
      await sleep(200);
    } catch (e) {
      hadError = true;
    }

    return {
      noCrashOnDisableEnable: !hadError,
    };
  },

  async verifyThemeAndPopout() {
    const app = window.app;
    const results = {};

    try {
      app.changeTheme('moonstone');
      await sleep(100);
      app.commands.executeCommandById('leaf-search:open');
      await sleep(100);
      const plugin = getPlugin();
      results.lightThemeWorks = !!plugin.activeModal;
      if (plugin.activeModal) plugin.activeModal.close();
      await sleep(200);

      app.changeTheme('obsidian');
      await sleep(100);
      app.commands.executeCommandById('leaf-search:open');
      await sleep(100);
      results.darkThemeWorks = !!plugin.activeModal;
      if (plugin.activeModal) plugin.activeModal.close();
      await sleep(200);
    } catch (e) {
      results.error = e.message;
    }

    return results;
  },

  async runWarmup(searchCount = 50, tabSwitches = 20) {
    const plugin = getPlugin();
    const service = plugin.markdownIndexService;
    const app = window.app;

    const keywords = ['MemTest', 'Document', 'Sample', 'Overview', 'TypeScript', 'Obsidian', 'Search', 'Index'];

    for (let i = 0; i < searchCount; i++) {
      const kw = keywords[i % keywords.length] + ' ' + (i % 100);
      service.search(kw);
      if (i % 10 === 0) {
        app.commands.executeCommandById('leaf-search:open');
        await sleep(20);
        const inputEl = document.querySelector('.leaf-search-input');
        if (inputEl) {
          inputEl.value = kw;
          inputEl.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(80);
        }
        if (plugin.activeModal) {
          plugin.activeModal.close();
        }
        await sleep(20);
      }
    }

    for (let j = 0; j < tabSwitches; j++) {
      app.commands.executeCommandById('leaf-search:switch-tab');
      await sleep(10);
      if (plugin.activeModal) {
        plugin.activeModal.close();
      }
      await sleep(10);
    }

    return { warmupCompleted: true, searches: searchCount, tabSwitches };
  },

  async runStressRound(roundNum, searches = 500, modalCycles = 100, crudCycles = 100) {
    const plugin = getPlugin();
    const service = plugin.markdownIndexService;
    const coordinator = plugin.searchCoordinator;
    const app = window.app;
    const vault = app.vault;

    const keywords = ['Title', 'Sample', 'Content', 'Details', 'Category', 'Section', 'MemTest', 'Reference'];
    const allFolders = typeof vault.getAllFolders === 'function' ? vault.getAllFolders() : [];

    // 1. Search operations (500 iterations)
    for (let i = 0; i < searches; i++) {
      const kw = keywords[i % keywords.length] + ' ' + ((i * 13) % 5000);
      service.search(kw);
      if (coordinator) {
        coordinator.searchUnified(kw, app.workspace, vault);
        if (i % 5 === 0 && allFolders.length > 0) {
          coordinator.searchFolders(kw, allFolders);
        }
      }
    }

    // 2. Modal open/close cycles (100 iterations)
    const commands = ['leaf-search:open', 'leaf-search:open-alternate-mode', 'leaf-search:switch-tab'];
    for (let m = 0; m < modalCycles; m++) {
      const cmd = commands[m % commands.length];
      app.commands.executeCommandById(cmd);
      const inputEl = document.querySelector('.leaf-search-input');
      if (inputEl) {
        inputEl.value = 'MemTest-' + String(m % 500).padStart(5, '0');
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(80);
      }
      if (plugin.activeModal) {
        plugin.activeModal.close();
      }
      if (m % 25 === 0) await sleep(5);
    }

    // 3. File CRUD cycles (100 iterations)
    const crudDir = `stress-round-${roundNum}-${Date.now()}`;
    const existingDir = vault.getAbstractFileByPath(crudDir);
    if (!existingDir) {
      await vault.createFolder(crudDir);
    }

    for (let c = 0; c < crudCycles; c++) {
      const fPath = `${crudDir}/stress-doc-${c}.md`;
      const f = await vault.create(fPath, `# Stress Note ${c}\nContent ${c} unique info`);
      await vault.modify(f, `# Stress Note ${c} Modified\nUpdated content ${c}`);
      await vault.delete(f, true);
    }

    // Ensure all modals are closed
    if (plugin.activeModal) {
      plugin.activeModal.close();
    }
    await sleep(150);

    return {
      round: roundNum,
      searchesCompleted: searches,
      modalCyclesCompleted: modalCycles,
      crudCyclesCompleted: crudCycles,
      memory: process.memoryUsage(),
    };
  },

  async runDisableEnableCycles(cycles = 10) {
    const app = window.app;

    for (let i = 0; i < cycles; i++) {
      const previousPlugin = app.plugins?.plugins?.['leaf-search'];
      const previousIndexBuild = previousPlugin?.initialIndexPromise;
      await app.plugins.disablePlugin('leaf-search');
      if (previousIndexBuild) {
        try {
          await previousIndexBuild;
        } catch {
          // A disabled build failure must not prevent the next enable cycle.
        }
      }
      await sleep(50);
      await app.plugins.enablePlugin('leaf-search');
      if (i % 3 === 0) {
        await sleep(100);
      } else {
        await sleep(200);
      }
    }

    return {
      cyclesCompleted: cycles,
    };
  },

  async verifyMiniSearchMemory(updateDocsCount = 1000, repeatCount = 20) {
    const plugin = getPlugin();
    const service = plugin.markdownIndexService;
    const vault = window.app.vault;

    const miniSearchInstance = service.miniSearch;
    const hasAutoVacuum = miniSearchInstance?.options?.autoVacuum !== false;

    const files = vault.getMarkdownFiles().slice(0, updateDocsCount);
    if (files.length !== updateDocsCount) {
      throw new Error(`MiniSearch 검증에 필요한 문서 수가 부족합니다: ${files.length}/${updateDocsCount}`);
    }

    for (let r = 0; r < repeatCount; r++) {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const newIndexed = {
          id: file.path,
          path: file.path,
          title: file.basename,
          frontmatterTitle: 'Frontmatter ' + file.basename,
          aliases: 'alias-' + i + ' alt-' + i,
          headings: 'Heading ' + i,
          content: `Note Updated in cycle ${r} index ${i} with payload: ${Math.random()}`,
        };
        const newStored = {
          path: file.path,
          title: file.basename,
          frontmatterTitle: 'Frontmatter ' + file.basename,
          aliases: ['alias-' + i, 'alt-' + i],
          content: newIndexed.content,
          headings: ['Heading ' + i],
        };
        service.addOrUpdate(newIndexed, newStored);
      }
      if (r % 5 === 0) {
        await sleep(50);
      }
    }

    // Confirm that repeated updates leave the index searchable via content, aliases, and frontmatterTitle.
    const sampleSearch = service.search('Note Updated in cycle');
    const aliasSearch = service.search('alias-0');
    const frontmatterSearch = service.search('Frontmatter ' + files[0].basename);
    const accuracyConfirmed =
      sampleSearch.length > 0 && aliasSearch.length > 0 && frontmatterSearch.length > 0;

    return {
      hasAutoVacuum,
      processedDocuments: files.length,
      totalUpdates: files.length * repeatCount,
      accuracyConfirmed,
      aliasSearchFound: aliasSearch.length > 0,
      frontmatterSearchFound: frontmatterSearch.length > 0,
      storedNoteCount: service.documents ? service.documents.size : files.length,
      memory: process.memoryUsage(),
    };
  },

  async takeSnapshot(snapPath) {
    if (typeof window.gc === 'function') window.gc();
    await sleep(300);
    if (typeof window.gc === 'function') window.gc();
    const v8 = require('v8');
    const actualPath = v8.writeHeapSnapshot(snapPath);
    await sleep(1500);
    if (typeof window.gc === 'function') window.gc();
    return {
      snapPath: actualPath || snapPath,
      stats: v8.getHeapStatistics(),
      mem: process.memoryUsage(),
    };
  },
};

// Preserve task identity across repeated eval calls so redispatch stays idempotent.
const runningTasks =
  typeof window !== 'undefined'
    ? (window.__leafSearchRuntimeValidationRunningTasks ??= new Set())
    : new Set();

module.exports = {
  ...scenarios,
  async executeTask(taskFilePath) {
    if (runningTasks.has(taskFilePath)) return;
    runningTasks.add(taskFilePath);
    let task = null;
    try {
      if (!fs.existsSync(taskFilePath)) return;
      const raw = fs.readFileSync(taskFilePath, 'utf8');
      task = JSON.parse(raw);
      const { methodName, args = [], resultPath } = task;
      const fn = scenarios[methodName];
      if (!fn) throw new Error(`Method ${methodName} not found in scenarios`);
      const res = await Promise.resolve(fn(...args));
      fs.writeFileSync(resultPath, JSON.stringify({ ok: true, res }), 'utf8');
    } catch (err) {
      if (task && task.resultPath) {
        fs.writeFileSync(
          task.resultPath,
          JSON.stringify({ ok: false, error: err ? err.message : 'Unknown error', stack: err ? err.stack : '' }),
          'utf8'
        );
      }
    } finally {
      runningTasks.delete(taskFilePath);
    }
  },
};
