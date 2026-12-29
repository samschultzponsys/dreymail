// dreymail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.

// An event's message split into text and links (26.12.50).

import { describe, expect, it } from 'vitest';
import { directUrl, linksIn, noteParts } from '../src/noteText';

const links = (s: string) => noteParts(s).filter((p) => typeof p !== 'string').map((p) => [p.text, p.href]);
const shown = (s: string) => noteParts(s).map((p) => (typeof p === 'string' ? p : p.text)).join('');

describe("an event's message", () => {
  it("shows a Calendly invitation's links without Google's redirect", () => {
    const s = 'Join from your computer.\nhttps://calendly.com/events/62105/google_meet<https://www.google.com/url?q=https%3A%2F%2Fcalendly.com%2Fevents%2F62105%2Fgoogle_meet&sa=D&source=calendar>\n\nNeed to make changes?';
    expect(shown(s)).toBe('Join from your computer.\nhttps://calendly.com/events/62105/google_meet\n\nNeed to make changes?');
    expect(links(s)).toEqual([['https://calendly.com/events/62105/google_meet', 'https://calendly.com/events/62105/google_meet']]);
  });

  it("takes the words in front as an Outlook link's text", () => {
    expect(links('Join the meeting now<https://teams.example/j>')).toEqual([['Join the meeting now', 'https://teams.example/j']]);
    expect(links('For organizers: Meeting options<https://a.example/o> | Reset dial-in PIN<https://a.example/p>')).toEqual([
      ['Meeting options', 'https://a.example/o'],
      ['Reset dial-in PIN', 'https://a.example/p'],
    ]);
    expect(links('It moved. Need help? Click here<https://a.example/h>')).toEqual([['Click here', 'https://a.example/h']]);
    expect(shown('See <https://a.example/h>')).toBe('See https://a.example/h');
    expect(links('sam@example.com<mailto:sam@example.com>')).toEqual([['sam@example.com', 'mailto:sam@example.com']]);
  });

  it('reads HTML as text and links, never other schemes', () => {
    const s = '<p>Hi &amp; welcome</p>Agenda:<br><ul><li>One</li></ul><a target="_blank" href="https://a.example/?x=1&amp;y=2"><b>Notes</b></a> <a href="javascript:alert(1)">bad</a><script>x</script>';
    expect(links(s)).toEqual([['Notes', 'https://a.example/?x=1&y=2']]);
    expect(shown(s)).toContain('Hi & welcome\nAgenda:\n\n• One');
    expect(shown(s)).toContain('bad');
  });

  it('leaves plain text alone', () => {
    expect(noteParts('a < b\nc > d')).toEqual(['a < b\nc > d']);
    expect(linksIn('Room 4')).toEqual([]);
    expect(linksIn('Room 4; https://meet.example/x')).toEqual(['https://meet.example/x']);
    expect(noteParts('')).toEqual([]);
  });

  it('only unwraps to web addresses', () => {
    expect(directUrl('https://www.google.com/url?q=javascript:alert(1)')).toBe('https://www.google.com/url?q=javascript:alert(1)');
    expect(directUrl('https://example.com/url?q=https://a.example/')).toBe('https://example.com/url?q=https://a.example/');
  });
});
