// Toolbar badge mirrors session state: REC (recording), || (paused), ! (auth
// error). Best-effort — the action may be unavailable on some wakeups.

export async function applyBadgeForSession(
  active: boolean,
  paused: boolean,
  authError = false,
): Promise<void> {
  try {
    if (authError) {
      await chrome.action.setBadgeBackgroundColor({ color: "#ff6b6b" });
      await chrome.action.setBadgeText({ text: "!" });
      return;
    }
    if (!active) {
      await chrome.action.setBadgeText({ text: "" });
      return;
    }
    if (paused) {
      await chrome.action.setBadgeBackgroundColor({ color: "#f0b429" });
      await chrome.action.setBadgeText({ text: "||" });
      return;
    }
    await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    await chrome.action.setBadgeText({ text: "REC" });
  } catch {
    /* ignore — action might not be available */
  }
}
