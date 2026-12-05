// In the desktop app's window: no browser context menu (Reload, Inspect element…) outside text fields, where
// right-click keeps copy/paste (shell/electron/menu.ts); and a file dropped on the window must not replace the
// page. macOS keeps its own window buttons over the top bar's left end: the bar leaves them room (html.mac).

document.addEventListener("contextmenu", (e) => {
  const target = e.target as Element;
  if (!target.closest?.("input, textarea, [contenteditable], code, pre")) e.preventDefault();
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());

if (navigator.userAgent.includes("Electron") && navigator.userAgent.includes("Macintosh")) {
  document.documentElement.classList.add("mac");
}
