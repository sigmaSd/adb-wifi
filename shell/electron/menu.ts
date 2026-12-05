// Menus: the right-click menu (cut / copy / paste in a text field, copy on a selection — the pairing name and
// password, a line of the log; nothing elsewhere), and the application menu (none on Linux and Windows; on
// macOS the usual one, which carries copy/paste's keys).

import { Menu, type MenuItemConstructorOptions, type WebContents } from "electron";

export function contextMenu(wc: WebContents, params: Electron.ContextMenuParams): Menu | null {
  const items: MenuItemConstructorOptions[] = [];
  if (params.misspelledWord) {
    for (const word of params.dictionarySuggestions.slice(0, 5)) {
      items.push({ label: word, click: () => wc.replaceMisspelling(word) });
    }
    if (!params.dictionarySuggestions.length) items.push({ label: "No suggestions", enabled: false });
    items.push(
      {
        label: "Add to dictionary",
        click: () => wc.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      },
      { type: "separator" },
    );
  }
  const f = params.editFlags;
  if (params.isEditable) {
    items.push(
      { label: "Cut", role: "cut", enabled: f.canCut },
      { label: "Copy", role: "copy", enabled: f.canCopy },
      { label: "Paste", role: "paste", enabled: f.canPaste },
      { type: "separator" },
      { label: "Select all", role: "selectAll", enabled: f.canSelectAll },
    );
  } else if (params.selectionText.trim()) {
    items.push({ label: "Copy", role: "copy" });
  }
  return items.length ? Menu.buildFromTemplate(items) : null;
}

export function appMenu(): Menu | null {
  if (process.platform !== "darwin") return null;
  return Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]);
}
