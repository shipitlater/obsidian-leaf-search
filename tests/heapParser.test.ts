import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseHeapSnapshot } from "../scripts/runtime-validation/heap-parser.mjs";

const temporaryDirectories: string[] = [];

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "leaf-search-heap-parser-"));
  temporaryDirectories.push(directory);
  return directory;
}

function createHeapSnapshotFixture(filePath: string): void {
  const snapshot = {
    snapshot: {
      meta: {
        node_fields: ["type", "name", "id", "self_size", "edge_count", "trace_node_id"],
      },
      node_count: 3,
    },
    nodes: [
      0, 1, 1, 32, 0, 0,
      0, 2, 2, 48, 0, 0,
      0, 3, 3, 16, 0, 0,
    ],
    edges: [],
    strings: ["", "SearchModal", "WorkspaceLeaf", "Detached leaf-search node"],
  };

  writeFileSync(filePath, JSON.stringify(snapshot), "utf8");
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe("힙 스냅샷 파서", () => {
  it("노드 요약을 계산하고 대용량 분석 진행률을 알린다", async () => {
    const directory = createTemporaryDirectory();
    const snapshotPath = path.join(directory, "fixture.heapsnapshot");
    const progressEvents: Array<{
      phase: string;
      bytesRead: number;
      totalBytes: number;
    }> = [];
    createHeapSnapshotFixture(snapshotPath);

    const counts = await parseHeapSnapshot(snapshotPath, {
      onProgress: (event: { phase: string; bytesRead: number; totalBytes: number }) => {
        progressEvents.push(event);
      },
    });

    expect(counts).toMatchObject({
      searchModal: 1,
      workspaceLeaf: 1,
      detachedDomNodes: 1,
      detachedLeafSearchDom: 1,
      totalNodes: 3,
      totalSelfSize: 96,
    });
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(progressEvents.at(-1)).toMatchObject({
      phase: "nodes",
      bytesRead: expect.any(Number),
      totalBytes: expect.any(Number),
    });
  }, 30000);
});
