// Node 테스트 환경에서 window.setTimeout 등 브라우저 전역 호출을 globalThis로 연결한다.
Object.defineProperty(globalThis, "window", {
  value: globalThis,
  configurable: true,
  writable: true,
});
