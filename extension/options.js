const directForm = document.getElementById("direct-setup");
const directStatus = document.getElementById("direct-status");
const tokenField = document.getElementById("token");
const directConnect = document.getElementById("direct-connect");
const directDisconnect = document.getElementById("direct-disconnect");
const request = globalThis.notionHybridRequest;
let connected = false;

function setStatus(message, state = "") {
  directStatus.textContent = message;
  directStatus.dataset.state = state;
}

function showConnection() {
  setStatus(connected ? "Chrome에서 연결되었습니다." : "Notion API 기능을 켠 개인 액세스 토큰을 입력하세요.", connected ? "success" : "");
  directConnect.textContent = connected ? "토큰 변경" : "Chrome에서 연결";
  directDisconnect.hidden = !connected;
}

async function updateConnection(type, fields, next) {
  directConnect.disabled = directDisconnect.disabled = true;
  setStatus(next ? "Notion에서 토큰을 확인하고 있습니다." : "연결을 해제하고 있습니다.");
  try {
    await request(type, fields);
    connected = next;
    tokenField.value = "";
    showConnection();
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    directConnect.disabled = directDisconnect.disabled = false;
  }
}

directForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!directConnect.disabled) void updateConnection("NHC_CONNECT_DIRECT", { token: tokenField.value }, true);
});
directDisconnect.addEventListener("click", () => void updateConnection("NHC_DISCONNECT_DIRECT", {}, false));

void request("NHC_SETTINGS_STATUS").then(
  (result) => { connected = result.direct; showConnection(); },
  (error) => setStatus(error.message, "error")
).finally(() => { directConnect.disabled = false; });



const imageAccess = document.querySelector("#image-access");
if (imageAccess) {
  const status = imageAccess.querySelector("[role=status]");
  for (const scope of chrome.runtime.getManifest().optional_host_permissions || []) {
    const url = new URL(scope);
    const button = document.createElement("button");
    button.type = "button";
    const update = granted => {
      button.textContent = url.hostname + (granted ? " 접근 해제" : " 접근 허용");
      button.onclick = async () => {
        try {
          const changed = await (granted ? chrome.permissions.remove({origins:[scope]}) : chrome.permissions.request({origins:[scope]}));
          if (changed) update(!granted);
          status.textContent = changed ? (!granted ? "이미지 접근을 허용했습니다." : "이미지 접근을 해제했습니다.") : "설정을 변경하지 않았습니다.";
        } catch { status.textContent = "Chrome에서 호스트 권한을 변경하지 못했습니다."; }
      };
    };
    void chrome.permissions.contains({origins:[scope]}).then(update);
    imageAccess.querySelector("[data-image-hosts]").append(button);
  }
}
