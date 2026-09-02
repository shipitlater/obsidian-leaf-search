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
  it("데스크톱 모달은 vh fallback 뒤에 dvh 고정 높이를 선언한다", () => {
    const declarations = rule(".leaf-search");

    expect(declarations).toMatch(/height:\s*min\(78vh,\s*720px\)/);
    expect(declarations).toMatch(/height:\s*min\(78dvh,\s*720px\)/);
    expect(declarations.indexOf("78vh")).toBeLessThan(declarations.indexOf("78dvh"));
    expect(declarations).toMatch(/display:\s*flex/);
    expect(declarations).toMatch(/flex-direction:\s*column/);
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

  it("모바일 모달은 80vh fallback, 80dvh, 720px 상한과 safe area를 함께 적용한다", () => {
    expect(css).toMatch(
      /body\.is-mobile \.leaf-search-modal \.modal,\s*body\.is-mobile \.modal\.leaf-search-modal\s*\{/
    );
    const modal = rule("body.is-mobile .modal.leaf-search-modal");
    const root = rule("body.is-mobile .leaf-search");
    const mobileHeightFallback =
      "min(calc(80vh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 720px)";
    const mobileHeight =
      "min(calc(80dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 720px)";

    expect(modal).toMatch(/width:\s*calc\(100vw\s*-\s*16px\)/);
    expect(modal).toContain("env(safe-area-inset-top, 0px)");
    expect(root).toContain(`height: ${mobileHeightFallback}`);
    expect(root).toContain(`height: ${mobileHeight}`);
    expect(root.indexOf(mobileHeightFallback)).toBeLessThan(root.indexOf(mobileHeight));
  });

  it("모바일 호스트 모달과 내부 레이아웃은 같은 viewport 최대 높이를 사용한다", () => {
    const modal = rule("body.is-mobile .modal.leaf-search-modal");
    const root = rule("body.is-mobile .leaf-search");
    const viewportHeightFallback =
      "min(calc(80vh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 720px)";
    const viewportHeight =
      "min(calc(80dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)), 720px)";

    expect(modal).toContain(`max-height: ${viewportHeightFallback}`);
    expect(modal).toContain(`max-height: ${viewportHeight}`);
    expect(modal.indexOf(viewportHeightFallback)).toBeLessThan(modal.indexOf(viewportHeight));
    expect(root).toContain(`height: ${viewportHeightFallback}`);
    expect(root).toContain(`height: ${viewportHeight}`);
  });
});
