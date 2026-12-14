import fs from 'fs';

const PROGRESS_INTERVAL_BYTES = 64 * 1024 * 1024;
const STABILIZATION_ATTEMPTS = 10;
const STABILIZATION_DELAY_MS = 200;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Streams a V8 heap snapshot and counts LeafSearch objects without loading the full file.
 *
 * @param {string} filePath
 * @param {{ onProgress?: (event: { phase: string, bytesRead: number, totalBytes: number }) => void }} [options]
 */
export async function parseHeapSnapshot(filePath, { onProgress = () => {} } = {}) {
  console.log(`[HeapParser] 대용량 힙 스냅샷 분석 시작: ${filePath}...`);

  // Wait briefly for the snapshot writer to stop changing the file size.
  let lastSize = -1;
  for (let attempt = 0; attempt < STABILIZATION_ATTEMPTS; attempt++) {
    if (fs.existsSync(filePath)) {
      const curSize = fs.statSync(filePath).size;
      if (curSize > 0 && curSize === lastSize) {
        break;
      }
      lastSize = curSize;
    }
    await sleep(STABILIZATION_DELAY_MS);
  }

  const counts = {
    searchModal: 0,
    workspaceLeaf: 0,
    miniSearch: 0,
    markdownIndexService: 0,
    explorerRevealAdapter: 0,
    queryHistoryManager: 0,
    modalActionExecutor: 0,
    resultRenderer: 0,
    explorerHighlighter: 0,
    explorerScrollHelper: 0,
    initialIndexBuilder: 0,
    indexMutationJournal: 0,
    searchCoordinator: 0,
    openTabService: 0,
    folderSearchService: 0,
    excerptService: 0,
    detachedDomNodes: 0,
    detachedLeafSearchDom: 0,
    totalNodes: 0,
    totalSelfSize: 0,
  };

  const targetNames = new Set([
    'SearchModal',
    'WorkspaceLeaf',
    'MiniSearch',
    'MarkdownIndexService',
    'ExplorerRevealAdapter',
    'QueryHistoryManager',
    'ModalActionExecutor',
    'ResultRenderer',
    'ExplorerHighlighter',
    'ExplorerScrollHelper',
    'InitialIndexBuilder',
    'IndexMutationJournal',
    'SearchCoordinator',
    'OpenTabService',
    'FolderSearchService',
    'ExcerptService',
  ]);

  // Read the tail first because snapshot node names point into the strings table.
  const stats = fs.statSync(filePath);
  const tailSize = Math.min(stats.size, 40 * 1024 * 1024);
  const tailBuf = Buffer.alloc(tailSize);
  const fd = fs.openSync(filePath, 'r');
  fs.readSync(fd, tailBuf, 0, tailSize, stats.size - tailSize);
  fs.closeSync(fd);

  const tailStr = tailBuf.toString('utf8');
  const stringsStartIdx = tailStr.lastIndexOf('"strings"');
  let stringList = [];
  if (stringsStartIdx !== -1) {
    const arrayStart = tailStr.indexOf('[', stringsStartIdx);
    const arrayEnd = tailStr.lastIndexOf(']');
    if (arrayStart !== -1 && arrayEnd !== -1) {
      try {
        stringList = JSON.parse(tailStr.slice(arrayStart, arrayEnd + 1));
      } catch {
        stringList = tailStr
          .slice(arrayStart + 1, arrayEnd)
          .split(/,\s*"/g)
          .map((s) => s.replace(/^"|"$/g, '').trim());
      }
    }
  }

  const targetStringIndices = new Map();
  const detachedIndices = new Set();
  const detachedLeafSearchIndices = new Set();

  for (let i = 0; i < stringList.length; i++) {
    const str = stringList[i];
    if (targetNames.has(str)) {
      targetStringIndices.set(i, str);
    }
    if (typeof str === 'string' && str.startsWith('Detached ')) {
      detachedIndices.add(i);
      if (str.toLowerCase().includes('leaf') || str.toLowerCase().includes('search')) {
        detachedLeafSearchIndices.add(i);
      }
    }
  }

  // Read the header to locate fields within each flat node record.
  const headSize = Math.min(stats.size, 1024 * 1024);
  const headBuf = Buffer.alloc(headSize);
  const fdHead = fs.openSync(filePath, 'r');
  fs.readSync(fdHead, headBuf, 0, headSize, 0);
  fs.closeSync(fdHead);

  const headStr = headBuf.toString('utf8');
  let nodeFieldCount = 6;
  let typeOffset = 0;
  let nameOffset = 1;
  let selfSizeOffset = 3;

  const metaMatch = headStr.match(/"node_fields"\s*:\s*\[([\s\S]*?)\]/);
  if (metaMatch) {
    const fields = JSON.parse(`[${metaMatch[1]}]`);
    nodeFieldCount = fields.length;
    typeOffset = fields.indexOf('type');
    nameOffset = fields.indexOf('name');
    selfSizeOffset = fields.indexOf('self_size');
  }

  // Stream only the nodes array to keep memory use bounded on large snapshots.
  await new Promise((resolve, reject) => {
    let inNodes = false;
    let nodeFieldIdx = 0;
    let currentType = 0;
    let currentNameIdx = 0;
    let currentSelfSize = 0;
    let pendingNumber = 0;
    let pendingSign = 1;
    let hasPendingNumber = false;
    let nodesSearchCarry = '';
    let edgesSearchCarry = '';
    let bytesRead = 0;
    let nextProgressBytes = PROGRESS_INTERVAL_BYTES;
    let settled = false;

    const readStream = fs.createReadStream(filePath, { highWaterMark: 8 * 1024 * 1024 });

    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const reportProgress = (phase, readBytes) => {
      try {
        onProgress({ phase, bytesRead: readBytes, totalBytes: stats.size });
      } catch {
        // Progress reporting must not stop snapshot analysis.
      }
    };

    const processNumber = (number) => {
      if (nodeFieldIdx === typeOffset) {
        currentType = number;
      } else if (nodeFieldIdx === nameOffset) {
        currentNameIdx = number;
      } else if (nodeFieldIdx === selfSizeOffset) {
        currentSelfSize = number;
      }

      nodeFieldIdx++;
      if (nodeFieldIdx !== nodeFieldCount) {
        return;
      }

      nodeFieldIdx = 0;
      counts.totalNodes++;
      counts.totalSelfSize += currentSelfSize;

      const targetName = targetStringIndices.get(currentNameIdx);
      if (targetName) {
        if (targetName === 'SearchModal') counts.searchModal++;
        else if (targetName === 'WorkspaceLeaf') counts.workspaceLeaf++;
        else if (targetName === 'MiniSearch') counts.miniSearch++;
        else if (targetName === 'MarkdownIndexService') counts.markdownIndexService++;
        else if (targetName === 'ExplorerRevealAdapter') counts.explorerRevealAdapter++;
        else if (targetName === 'QueryHistoryManager') counts.queryHistoryManager++;
        else if (targetName === 'ModalActionExecutor') counts.modalActionExecutor++;
        else if (targetName === 'ResultRenderer') counts.resultRenderer++;
        else if (targetName === 'ExplorerHighlighter') counts.explorerHighlighter++;
        else if (targetName === 'ExplorerScrollHelper') counts.explorerScrollHelper++;
        else if (targetName === 'InitialIndexBuilder') counts.initialIndexBuilder++;
        else if (targetName === 'IndexMutationJournal') counts.indexMutationJournal++;
        else if (targetName === 'SearchCoordinator') counts.searchCoordinator++;
        else if (targetName === 'OpenTabService') counts.openTabService++;
        else if (targetName === 'FolderSearchService') counts.folderSearchService++;
        else if (targetName === 'ExcerptService') counts.excerptService++;
      }

      if (detachedIndices.has(currentNameIdx)) {
        counts.detachedDomNodes++;
      }
      if (detachedLeafSearchIndices.has(currentNameIdx)) {
        counts.detachedLeafSearchDom++;
      }
    };

    const processText = (text) => {
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 48 && code <= 57) {
          if (!hasPendingNumber) {
            hasPendingNumber = true;
            pendingSign = 1;
            pendingNumber = 0;
          }
          pendingNumber = pendingNumber * 10 + code - 48;
        } else if (code === 45 && !hasPendingNumber) {
          hasPendingNumber = true;
          pendingSign = -1;
          pendingNumber = 0;
        } else if (hasPendingNumber) {
          processNumber(pendingNumber * pendingSign);
          hasPendingNumber = false;
          pendingSign = 1;
          pendingNumber = 0;
        }
      }
    };

    readStream.on('data', (chunk) => {
      bytesRead += chunk.length;
      let text = chunk.toString('utf8');

      if (!inNodes) {
        const searchText = nodesSearchCarry + text;
        const nodesStart = searchText.indexOf('"nodes"');
        if (nodesStart === -1) {
          nodesSearchCarry = searchText.slice(-32);
          return;
        }
        const bracketStart = searchText.indexOf('[', nodesStart);
        if (bracketStart === -1) {
          nodesSearchCarry = searchText.slice(-32);
          return;
        }
        text = searchText.slice(bracketStart + 1);
        inNodes = true;
      }

      const searchText = edgesSearchCarry + text;
      const edgesIdx = searchText.indexOf('"edges"');
      let nodeText = text;
      let reachedEnd = false;

      if (edgesIdx !== -1) {
        const nodeTextEnd = edgesIdx - edgesSearchCarry.length;
        nodeText = nodeTextEnd > 0 ? text.slice(0, nodeTextEnd) : '';
        reachedEnd = true;
      } else {
        edgesSearchCarry = searchText.slice(-16);
      }

      processText(nodeText);

      if (reachedEnd) {
        if (hasPendingNumber) {
          processNumber(pendingNumber * pendingSign);
          hasPendingNumber = false;
        }
        reportProgress('nodes', Math.min(bytesRead, stats.size));
        readStream.destroy();
        finish();
        return;
      }

      if (bytesRead >= nextProgressBytes) {
        reportProgress('nodes', Math.min(bytesRead, stats.size));
        while (nextProgressBytes <= bytesRead) {
          nextProgressBytes += PROGRESS_INTERVAL_BYTES;
        }
      }
    });

    readStream.on('end', () => {
      if (hasPendingNumber) {
        processNumber(pendingNumber * pendingSign);
        hasPendingNumber = false;
      }
      reportProgress('nodes', Math.min(bytesRead, stats.size));
      finish();
    });
    readStream.on('error', (err) => reject(err));
  });

  console.log(`[HeapParser] 힙 스냅샷 요약:`, counts);
  return counts;
}
