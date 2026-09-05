import fs from 'fs';
import path from 'path';

/** Generates a large, varied Markdown corpus for runtime validation. */
export function generateTestDocuments(targetFolder, totalFiles = 5000) {
  console.log(`[VaultGenerator] Generating ${totalFiles} documents in: ${targetFolder}...`);

  fs.mkdirSync(targetFolder, { recursive: true });

  // Spread files across shallow and nested folders to exercise path search.
  const subfolders = [
    '',
    'Inbox',
    'Projects',
    'Projects/Frontend',
    'Projects/Backend',
    'Projects/Mobile',
    'Archive',
    'Archive/2024',
    'Archive/2025',
    'Archive/2026',
    'Daily/2026-01',
    'Daily/2026-02',
    'Daily/2026-03',
    'Daily/2026-04',
    'Daily/2026-05',
    'Knowledge/TypeScript',
    'Knowledge/Obsidian',
    'Knowledge/Algorithms',
    'Knowledge/Architecture',
    'Knowledge/DesignPatterns',
    'Knowledge/Databases',
    'Knowledge/Networks',
    'Reference/Books',
    'Reference/Articles',
    'Reference/API',
    'Work/Meetings',
    'Work/Reviews',
    'Work/Tasks',
  ];

  for (const sf of subfolders) {
    if (sf) {
      fs.mkdirSync(path.join(targetFolder, sf), { recursive: true });
    }
  }

  const sampleParagraphs = [
    'Obsidian is a powerful knowledge base that works on top of a local folder of plain text Markdown files.',
    'LeafSearch provides unified search across markdown files, open tabs, and folder navigation.',
    'Fast indexing and efficient memory management are critical for responsive user interactions.',
    '검색 인덱스는 메모리 기반으로 운용되며 MiniSearch를 활용하여 빠른 전문 검색을 제공합니다.',
    '파일의 생성, 수정, 이름 변경, 삭제 이벤트는 비동기적으로 증분 갱신되며 reconciliation을 거칩니다.',
    'File Explorer reveal 동작은 내부 API를 전용 어댑터로 격리하여 안전한 fallback을 보장합니다.',
    '열린 탭 전환은 기존 WorkspaceLeaf를 재사용하여 편집 상태와 커서 위치를 유지합니다.',
    '자원 누수를 방지하기 위해 등록된 타이머와 이벤트 리스너는 수명주기 종료 시 반드시 해제되어야 합니다.',
    'Garbage collection post-GC heap stability ensures long-term operational health in desktop environments.',
    'Keyboard navigation supports Arrow keys, Tab mode switching, and Korean IME composition states.',
  ];

  let totalBytes = 0;

  for (let i = 1; i <= totalFiles; i++) {
    const subfolder = subfolders[i % subfolders.length];
    const fileName = `MemTest-${String(i).padStart(5, '0')}.md`;
    const filePath = subfolder ? path.join(targetFolder, subfolder, fileName) : path.join(targetFolder, fileName);

    // Vary each document within roughly 2 KB-8 KB.
    const paragraphCount = 15 + (i % 35);
    const category = (subfolder || 'root').replace('/', '-');
    const hasFrontmatter = i % 5 < 2;
    const lines = [];

    if (hasFrontmatter) {
      lines.push(
        '---',
        `title: Frontmatter Title Sample ${i}`,
        `aliases: ["MemAlias-${i}", "Topic-${category}-${i}"]`,
        '---',
        ''
      );
    }

    lines.push(
      `# MemTest Note ${i}: Document Title Sample ${i}`,
      '',
      `Created at: 2026-08-24T19:00:00.000Z`,
      `Tags: #tag-${i % 20} #category-${category} #memtest`,
      '',
      `## Overview`,
      `This is a synthetic document generated for runtime memory validation task ${i}.`,
      '',
      `## Section 1: Detailed Content`
    );

    for (let p = 0; p < paragraphCount; p++) {
      const para = sampleParagraphs[(i + p) % sampleParagraphs.length];
      lines.push(`${para} (Index: ${i}-${p}, Extra details for memory testing: ${'x'.repeat(80)})`);
    }

    lines.push('');
    lines.push(`## Section 2: Summary and Cross References`);
    lines.push(`- Related to [[MemTest-${String((i * 7) % totalFiles + 1).padStart(5, '0')}]]`);
    lines.push(`- Target Category: ${subfolder || 'Root'}`);

    const content = lines.join('\n');
    fs.writeFileSync(filePath, content, 'utf8');
    totalBytes += Buffer.byteLength(content, 'utf8');
  }

  console.log(
    `[VaultGenerator] Generation complete! Total files: ${totalFiles}, Total size: ${(
      totalBytes /
      (1024 * 1024)
    ).toFixed(2)} MB`
  );

  return { totalFiles, totalBytes, targetFolder };
}
