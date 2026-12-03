// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

type Item = { label?: string; role?: string; type?: string; enabled?: boolean; click?: () => void };
const { contextMenuTemplate } = createRequire(import.meta.url)('../../desktop/contextMenu.cjs') as {
  contextMenuTemplate(params: Record<string, unknown>, act: Record<string, unknown>): Item[];
};
const act = () => ({ replaceMisspelling: vi.fn(), addToDictionary: vi.fn(), openLink: vi.fn(), copyText: vi.fn(), copyImage: vi.fn(), goBack: vi.fn(), goForward: vi.fn(), reload: vi.fn(), canGoBack: false, canGoForward: false });
const labels = (items: Item[]) => items.map((i) => i.label ?? i.type);

describe('desktop right-click menu (26.12.8)', () => {
  it('offers Copy for selected text in a message', () => {
    expect(labels(contextMenuTemplate({ selectionText: 'Order 4471', isEditable: false, editFlags: {} }, act()))).toEqual(['Copy']);
  });

  it('offers cut, copy and paste while writing, by what is possible', () => {
    const items = contextMenuTemplate({ selectionText: '', isEditable: true, editFlags: { canCopy: false, canCut: false, canPaste: true, canUndo: true } }, act());
    expect(labels(items)).toEqual(['Undo', 'Redo', 'separator', 'Cut', 'Copy', 'Paste', 'Paste as plain text', 'separator', 'Select all']);
    expect(items.find((i) => i.label === 'Copy')!.enabled).toBe(false);
    expect(items.find((i) => i.label === 'Paste')!.enabled).toBe(true);
  });

  it('suggests spellings and adds words to the dictionary', () => {
    const a = act();
    const items = contextMenuTemplate({ misspelledWord: 'recieve', dictionarySuggestions: ['receive', 'relieve'], isEditable: true, selectionText: '', editFlags: { canPaste: true } }, a);
    expect(labels(items).slice(0, 4)).toEqual(['receive', 'relieve', 'Add to dictionary', 'separator']);
    items[0]!.click!();
    expect(a.replaceMisspelling).toHaveBeenCalledWith('receive');
    items[2]!.click!();
    expect(a.addToDictionary).toHaveBeenCalledWith('recieve');
  });

  it('offers Back, Forward, Reload and Select all on the page itself, as a browser does', () => {
    const a = { ...act(), goBack: vi.fn(), goForward: vi.fn(), reload: vi.fn(), canGoBack: true, canGoForward: false };
    const items = contextMenuTemplate({ selectionText: '', isEditable: false, editFlags: {} }, a as never);
    expect(labels(items)).toEqual(['Back', 'Forward', 'Reload', 'separator', 'Select all']);
    expect(items[0]!.enabled).toBe(true);
    expect(items[1]!.enabled).toBe(false);
    items[2]!.click!();
    expect(a.reload).toHaveBeenCalled();
  });

  it('opens and copies links, copies just the address of a mailto link, and copies pictures', () => {
    const a = act();
    const web = contextMenuTemplate({ linkURL: 'https://example.com/a', selectionText: '', editFlags: {} }, a);
    expect(labels(web)).toEqual(['Open link in browser', 'Copy link address']);
    web[1]!.click!();
    expect(a.copyText).toHaveBeenCalledWith('https://example.com/a');
    const mail = contextMenuTemplate({ linkURL: 'mailto:ada%40example.com?subject=Hi', selectionText: '', editFlags: {} }, a);
    expect(labels(mail)).toEqual(['Copy email address']);
    mail[0]!.click!();
    expect(a.copyText).toHaveBeenLastCalledWith('ada@example.com');
    // Other link kinds aren't offered.
    expect(labels(contextMenuTemplate({ linkURL: 'javascript:alert(1)', selectionText: '', editFlags: {} }, a))).toEqual(['Back', 'Forward', 'Reload', 'separator', 'Select all']);
    const img = contextMenuTemplate({ mediaType: 'image', hasImageContents: true, x: 10, y: 20, selectionText: '', editFlags: {} }, a);
    expect(labels(img)).toEqual(['Copy image']);
    img[0]!.click!();
    expect(a.copyImage).toHaveBeenCalledWith(10, 20);
  });
});
