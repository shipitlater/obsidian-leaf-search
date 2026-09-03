import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!match?.[1]) {
    throw new Error(`${selector} CSS 규칙을 찾을 수 없습니다.`);
  }
  return match[1];
}

describe("LeafSearch 반응형 결과 레이아웃", () => {
  it("LeafSearch 전용 기하 규칙이 prompt 전환 후 최소화된다", () => {
    // margin-top: 10vh, max-height: 50vh, .modal-container:has(.leaf-search-modal) 제거 확인
    expect(css).not.toMatch(/margin-top:\s*10vh/);
    expect(css).not.toContain("max-height: 50vh");
    expect(css).not.toContain(".modal-container:has(.leaf-search-modal)");
  });

  it("결과 영역은 고정 높이 없이 flex로 남은 공간을 차지한다", () => {
    const declarations = rule(".leaf-search-results");
    expect(declarations).toMatch(/flex:\s*1/);
    expect(declarations).toMatch(/min-height:\s*0/);
    expect(declarations).toMatch(/overflow-y:\s*auto/);
    expect(declarations).not.toMatch(/max-height/);
  });

  it("모바일 LeafSearch 기하가 80vh/dvh 고정 계산에 의존하지 않는다", () => {
    // prompt 전환 후에는 Obsidian prompt calc에 위임하므로 LeafSearch 자체 80vh calc는 제거
    // 기존 20260831-03 호환 테스트를 prompt 위임 계약으로 대체
    expect(css).not.toMatch(/80vh/);
    expect(css).not.toContain("80dvh");
  });

  it("prompt 병용 시 데스크톱 높이 최소화 - leaf-search가 flex로 prompt 높이를 채운다", () => {
    const leafSearch = rule(".leaf-search");
    expect(leafSearch).toMatch(/display:\s*flex/);
    expect(leafSearch).toMatch(/flex-direction:\s*column/);
    expect(leafSearch).toMatch(/min-height:\s*0|flex:\s*1/);
    // 데스크톱 고정 높이 78vh/dvh는 prompt의 max-height에 위임하므로 제거
    expect(leafSearch).not.toMatch(/78vh/);
    expect(leafSearch).not.toMatch(/78dvh/);
    expect(css).not.toMatch(/height:\s*min\(78vh/);
  });

  it("결과 목록은 max-height 없이 남은 공간을 차지하고 내부에서 스크롤한다", () => {
    const declarations = rule(".leaf-search-results");

    expect(declarations).toMatch(/flex:\s*1\s+1\s+auto/);
    expect(declarations).toMatch(/min-height:\s*0/);
    expect(declarations).toMatch(/overflow-y:\s*auto/);
    expect(declarations).not.toMatch(/max-height/);
    expect(css).not.toContain("max-height: 50vh");
  });

  it("입력 헤더와 상태 및 footer는 결과 수가 늘어도 축소되지 않는다", () => {
    expect(rule(".leaf-search-header")).toMatch(/flex-shrink:\s*0/);
    expect(rule(".leaf-search-status")).toMatch(/flex-shrink:\s*0/);
    expect(rule(".leaf-search-footer")).toMatch(/flex-shrink:\s*0/);
  });

  it("expanded 행은 제목과 경로 각 1줄, 컨텍스트 정확히 2줄 높이를 예약한다", () => {
    expect(rule(".leaf-search-results.is-expanded .leaf-search-item-content"))
      .toMatch(/grid-template-rows:\s*repeat\(2,\s*1\.35em\)\s+2\.7em/);
    expect(rule(".leaf-search-results.is-expanded .leaf-search-item-context"))
      .toMatch(/height:\s*2\.7em/);
    expect(rule(".leaf-search-results.is-expanded .leaf-search-item-context:not(.has-frontmatter) .leaf-search-item-excerpt"))
      .toMatch(/-webkit-line-clamp:\s*2/);
    expect(rule(".leaf-search-results.is-expanded .leaf-search-item-context.has-frontmatter .leaf-search-item-excerpt"))
      .toMatch(/white-space:\s*nowrap/);
  });

  it("compact 행은 비어 있는 컨텍스트를 숨겨 기존 간격을 유지한다", () => {
    expect(rule(".leaf-search-results.is-compact .leaf-search-item-context:empty"))
      .toMatch(/display:\s*none/);
  });

  it("모달은 상단에 고정되고 입력 위치가 결과 수와 관계없이 유지된다", () => {
    // prompt 모달은 화면 중앙이 아닌 상단 80px에 고정되어야 함
    expect(css).toMatch(/\.modal\.leaf-search-modal\.prompt[^{]*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/top:\s*80px/);
    // 컨테이너는 flex-start로 상단 정렬되어야 함
    expect(css).toContain(".modal-container:has(.leaf-search-modal.prompt)");
    // prompt의 max-height(70vh)를 위임해 고정 높이를 유지
    expect(css).toMatch(/max-height:\s*70vh|var\(--prompt-max-height/);
    // leaf-search가 아닌 prompt 모달에 적용되어야 함
    const promptModalRule = rule(".modal.leaf-search-modal.prompt");
    expect(promptModalRule).toMatch(/max-height/);
    expect(promptModalRule).toMatch(/position:\s*absolute/);
  });

  it("prompt와 leaf-search 사이의 modal-content가 flex 축소 체인을 잇는다", () => {
    // modalEl(prompt flex)과 .leaf-search 사이에 .modal-content가 있어 직접 자식이 아니다.
    // 이 다리가 display:flex/column, flex:1, min-height:0, overflow:hidden이 아니면
    // 결과가 많아질 때 .leaf-search가 모달 max-height를 초과해 footer가 잘린다.
    expect(css).toContain(".modal.leaf-search-modal.prompt .modal-content");
    const contentRule = rule(".modal.leaf-search-modal.prompt .modal-content");
    expect(contentRule).toMatch(/display:\s*flex/);
    expect(contentRule).toMatch(/flex-direction:\s*column/);
    expect(contentRule).toMatch(/flex:\s*1/);
    expect(contentRule).toMatch(/min-height:\s*0/);
    expect(contentRule).toMatch(/overflow:\s*hidden/);
    expect(contentRule).toMatch(/padding:\s*0/);
  });

  it("leaf-search는 부모 flex 높이에 맡기고 height 100% 고정을 사용하지 않는다", () => {
    // height:100%는 높이가 auto인 .modal-content 기준에서 순환 참조가 되어
    // 결과가 많을 때 모달을 초과 성장시키고 footer를 밀어낸다. flex:1로 채운다.
    const leafSearch = rule(".leaf-search");
    expect(leafSearch).toMatch(/flex:\s*1/);
    expect(leafSearch).toMatch(/min-height:\s*0/);
    expect(leafSearch).not.toMatch(/height:\s*100%/);
  });

  it("결과 영역은 터치 스와이프로 스크롤된다", () => {
    const declarations = rule(".leaf-search-results");
    expect(declarations).toMatch(/overflow-y:\s*auto/);
    expect(declarations).toMatch(/touch-action:\s*pan-y/);
    expect(declarations).toMatch(/overscroll-behavior:\s*contain/);
  });

  it("스마트폰 높이는 키보드 표시 시 dvh로 남은 높이를 추적한다", () => {
    // 100vh는 키보드 표시로 줄지 않는 WebView가 있어 결과가 키보드 뒤에 가린다.
    // vh 뒤에 dvh 선언을 배치해 지원하는 환경에서 남은 높이를 추적한다.
    expect(css).toMatch(/100dvh/);
  });

  it("휴대전화 규칙은 태블릿 규칙보다 우선한다", () => {
    // body.is-mobile 태블릿 규칙(0,4,1)이 .is-phone 휴대전화 규칙(0,4,0)을 이겨
    // 아이폰에 태블릿 max-height·모서리·너비가 적용됐다. 휴대전화 셀렉터에 body를
    // 붙여 동점으로 만든 뒤 파일 순서(휴대전화 블록이 뒤)로 이기게 한다.
    expect(css).toContain("body.is-phone .modal.leaf-search-modal.prompt");
  });
});
