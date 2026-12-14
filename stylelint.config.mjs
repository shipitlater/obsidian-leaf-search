export default {
  extends: ["stylelint-config-obsidianmd"],
  rules: {
    // 모바일 규칙을 기능별로 묶어 두기 위해 선택자 순서는 검사하지 않는다.
    "no-descending-specificity": null,
  },
};
