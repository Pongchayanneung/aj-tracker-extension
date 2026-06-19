import { getSettings, setSettings, wipeAll } from "../background/storage";
import { adminPing } from "../background/api";

const apiBaseEl = document.getElementById("apiBase") as HTMLInputElement;
const adminTokenEl = document.getElementById("adminToken") as HTMLInputElement;
const openRecorderOnStartEl = document.getElementById(
  "openRecorderOnStart",
) as HTMLInputElement;
const saveBtn = document.getElementById("save") as HTMLButtonElement;
const testBtn = document.getElementById("test") as HTMLButtonElement;
const wipeBtn = document.getElementById("wipe") as HTMLButtonElement;
const noticeEl = document.getElementById("notice") as HTMLDivElement;
const enableMicBtn = document.getElementById("enableMic") as HTMLButtonElement;
const micStatusEl = document.getElementById("micStatus") as HTMLSpanElement;

type NoticeKind = "ok" | "error" | "info";

function notice(kind: NoticeKind, msg: string): void {
  noticeEl.innerHTML = "";
  const div = document.createElement("div");
  div.className = `notice notice-${kind}`;
  div.textContent = msg;
  noticeEl.appendChild(div);
}

async function load(): Promise<void> {
  const s = await getSettings();
  apiBaseEl.value = s.apiBase;
  adminTokenEl.value = s.adminToken;
  openRecorderOnStartEl.checked = s.openRecorderOnStart;
}

saveBtn.addEventListener("click", async () => {
  const apiBase = apiBaseEl.value.trim() || "http://localhost:3000";
  const adminToken = adminTokenEl.value.trim();
  const openRecorderOnStart = openRecorderOnStartEl.checked;
  if (!adminToken) {
    notice("error", "Admin token is required.");
    return;
  }
  await setSettings({ apiBase, adminToken, openRecorderOnStart });
  notice("ok", "Saved.");
});

testBtn.addEventListener("click", async () => {
  testBtn.disabled = true;
  notice("info", "Pinging /api/admin/sessions…");
  const apiBase = apiBaseEl.value.trim() || "http://localhost:3000";
  const adminToken = adminTokenEl.value.trim();
  if (!adminToken) {
    notice("error", "Admin token is required.");
    testBtn.disabled = false;
    return;
  }
  try {
    const res = await adminPing(apiBase, adminToken, 1000);
    if (res.ok) {
      const suffix = res.count !== null ? `${res.count} sessions` : "connected";
      notice("ok", `✓ admin token works, ${suffix}.`);
    } else if (res.status === 401 || res.status === 403) {
      notice("error", "✗ admin token rejected");
    } else {
      notice("error", `✗ ${res.error ?? `HTTP ${res.status}`}`);
    }
  } catch (err: unknown) {
    notice("error", `✗ ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    testBtn.disabled = false;
  }
});

wipeBtn.addEventListener("click", async () => {
  if (!window.confirm("Wipe extension state?")) return;
  await wipeAll();
  apiBaseEl.value = "http://localhost:3000";
  adminTokenEl.value = "";
  openRecorderOnStartEl.checked = false;
  notice("ok", "Local state wiped.");
});

// Microphone bootstrap. Granting on this extension page authorizes the mic for
// the extension origin, which the offscreen recorder (same origin) then reuses
// without a prompt it can't show itself.
async function refreshMicStatus(): Promise<void> {
  try {
    const p = await navigator.permissions.query({
      name: "microphone" as PermissionName,
    });
    micStatusEl.textContent =
      p.state === "granted"
        ? "✓ granted"
        : p.state === "denied"
          ? "✗ denied — allow mic for this extension in site settings"
          : "not yet granted";
  } catch {
    micStatusEl.textContent = "unknown";
  }
}

enableMicBtn.addEventListener("click", async () => {
  enableMicBtn.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    notice("ok", "✓ Microphone enabled for the extension.");
  } catch (err: unknown) {
    notice("error", `✗ mic: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    enableMicBtn.disabled = false;
    await refreshMicStatus();
  }
});

void refreshMicStatus();
void load();
