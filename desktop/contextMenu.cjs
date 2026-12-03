// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// The desktop app's right-click menu (26.12.8): Electron shows none of its own, so copying with
// the mouse did nothing. Builds the menu template from Electron's context-menu params; no Electron
// here, so it can be tested on its own. `act` performs the actions:
//   replaceMisspelling(word), addToDictionary(word), openLink(url), copyText(text), copyImage(x, y),
//   goBack(), goForward(), reload(); and tells canGoBack, canGoForward.
'use strict';

function contextMenuTemplate(params, act) {
  const items = [];
  if (params.misspelledWord) {
    const suggestions = (params.dictionarySuggestions || []).slice(0, 5);
    for (const s of suggestions) items.push({ label: s, click: () => act.replaceMisspelling(s) });
    if (!suggestions.length) items.push({ label: 'No suggestions', enabled: false });
    items.push({ label: 'Add to dictionary', click: () => act.addToDictionary(params.misspelledWord) });
    items.push({ type: 'separator' });
  }
  const link = params.linkURL || '';
  if (/^(https?|mailto):/i.test(link)) {
    const mail = /^mailto:/i.test(link);
    if (!mail) items.push({ label: 'Open link in browser', click: () => act.openLink(link) });
    const text = mail ? decodeURIComponent(link.replace(/^mailto:/i, '').split('?')[0]) : link;
    items.push({ label: mail ? 'Copy email address' : 'Copy link address', click: () => act.copyText(text) });
    items.push({ type: 'separator' });
  }
  if (params.mediaType === 'image' && params.hasImageContents) {
    items.push({ label: 'Copy image', click: () => act.copyImage(params.x, params.y) });
    items.push({ type: 'separator' });
  }
  const f = params.editFlags || {};
  if (params.isEditable) {
    items.push({ label: 'Undo', role: 'undo', enabled: !!f.canUndo }, { label: 'Redo', role: 'redo', enabled: !!f.canRedo }, { type: 'separator' });
    items.push({ label: 'Cut', role: 'cut', enabled: !!f.canCut }, { label: 'Copy', role: 'copy', enabled: !!f.canCopy }, { label: 'Paste', role: 'paste', enabled: !!f.canPaste });
    items.push({ label: 'Paste as plain text', role: 'pasteAndMatchStyle', enabled: !!f.canPaste }, { type: 'separator' }, { label: 'Select all', role: 'selectAll' });
  } else if ((params.selectionText || '').trim()) {
    items.push({ label: 'Copy', role: 'copy' });
  } else if (!items.length) {
    // On the page itself, as in a browser: Back, Forward, Reload, Select all.
    items.push(
      { label: 'Back', enabled: !!act.canGoBack, click: () => act.goBack() },
      { label: 'Forward', enabled: !!act.canGoForward, click: () => act.goForward() },
      { label: 'Reload', click: () => act.reload() },
      { type: 'separator' },
      { label: 'Select all', role: 'selectAll' },
    );
  }
  while (items.length && items[items.length - 1].type === 'separator') items.pop();
  return items;
}

module.exports = { contextMenuTemplate };
