globalThis.notionHybridRuntimeReady = () => Boolean(globalThis.chrome?.runtime?.id
  && typeof globalThis.chrome.runtime.sendMessage === "function");

globalThis.notionHybridRequest = async (type, fields = {}) => {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, ...fields });
  } catch {
    throw new Error("확장 프로그램에 연결하지 못했습니다. 탭을 새로고침한 뒤 다시 시도하세요.");
  }
  if (!response?.ok) throw new Error(response?.error || "확장 프로그램의 응답을 받지 못했습니다. 탭을 새로고침하세요.");
  return response;
};

