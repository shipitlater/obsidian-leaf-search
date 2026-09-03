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
  it("결과 목록은 max-height 없이 flex로 남은 공간을 차지하고 내부에서 스크롤한다", () => {
    const declarations = rule(".leaf-search-results");
    expect(declarations).toMatch(/flex:\s*1/);
    expect(declarations).toMatch(/min-height:\s*0/);
    expect(declarations).toMatch(/overflow-y:\s*auto/);
    expect(declarations).not.toMatch(/max-height/);
  });

  it("prompt 병용 시 leaf-search가 flex로 prompt 높이를 채운다", () => {
    const leafSearch = rule(".leaf-search");
    expect(leafSearch).toMatch(/display:\s*flex/);
    expect(leafSearch).toMatch(/flex-direction:\s*column/);
    expect(leafSearch).toMatch(/min-height:\s*0|flex:\s*1/);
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
    // The prompt modal must be fixed 80px from the top instead of centered.
    expect(css).toMatch(/\.modal\.leaf-search-modal\.prompt[^{]*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/top:\s*80px/);
    expect(css).toContain(".modal-container:has(.leaf-search-modal.prompt)");
    // Delegate to prompt max-height (70vh) to keep fixed height bounds.
    expect(css).toMatch(/max-height:\s*70vh|var\(--prompt-max-height/);
    // Must be applied to the prompt modal itself, not the inner .leaf-search container.
    const promptModalRule = rule(".modal.leaf-search-modal.prompt");
    expect(promptModalRule).toMatch(/max-height/);
    expect(promptModalRule).toMatch(/position:\s*absolute/);
  });

  it("prompt와 leaf-search 사이의 modal-content가 flex 축소 체인을 잇는다", () => {
    // .modal-content sits between modalEl (prompt flex) and .leaf-search, so it is not a direct child.
    // Unless this bridge uses display:flex/column, flex:1, min-height:0, overflow:hidden,
    // .leaf-search will exceed modal max-height and clip the footer when results grow.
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
    // height:100% creates a circular reference against auto-height .modal-content,
    // overgrowing the modal and pushing out the footer when results increase. Fill with flex:1 instead.
    const leafSearch = rule(".leaf-search");
    expect(leafSearch).toMatch(/flex:\s*1/);
    expect(leafSearch).toMatch(/min-height:\s*0/);
    expect(leafSearch).not.toMatch(/height:\s*100%/);
  });

  it("결과 영역은 터치 스와이프로 스크롤된다", () => {
    const declarations = rule(".leaf-search-results");
    expect(declarations).toMatch(/touch-action:\s*pan-y/);
    expect(declarations).toMatch(/overscroll-behavior:\s*contain/);
  });

  it("스마트폰 높이는 키보드 표시 시 dvh로 남은 높이를 추적한다", () => {
    // Some WebViews do not shrink 100vh when the keyboard is visible, hiding results behind the keyboard.
    // Place a dvh declaration after vh to track remaining viewport height in supported environments.
    expect(css).toMatch(/100dvh/);
  });

  it("휴대전화 규칙은 태블릿 규칙보다 우선한다", () => {
    // The body.is-mobile tablet rule (0,4,1) took precedence over the .is-phone rule (0,4,0),
    // applying tablet max-height, radius, and width on phones. Prepend body to phone selectors
    // to tie specificity and allow stylesheet ordering to win.
    expect(css).toContain("body.is-phone .modal.leaf-search-modal.prompt");
  });

  it("모바일 삭제 버튼은 입력창 내부 우측에 절대 배치되고 모바일 입력창은 우측 여백을 확보한다", () => {
    expect(rule(".leaf-search-header")).toMatch(/position:\s*relative/);
    const clearBtn = rule(".leaf-search-clear-button");
    expect(clearBtn).toMatch(/position:\s*absolute/);
    expect(clearBtn).toMatch(/inset-inline-end:\s*var\(--size-4-2/);
    expect(rule("body.is-mobile .leaf-search-header > input.leaf-search-input"))
      .toMatch(/padding-inline-end:\s*var\(--size-4-10/);
  });
});
