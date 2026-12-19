import { describe, expect, it } from 'vitest';
import {
  attachCalendarQuewdCall,
  calendarQuewdCallUrl,
  quewdCallUrl,
  removeCalendarQuewdCall,
} from './quewd-call-link';

const URL = 'https://quewd.com/app/meet/8m8mGwzHqxzYjeIN5-nJRquRbzyTEhGF';
const SETUP_URL = URL.replace('/meet/', '/meet/join/');

describe('Quewd calendar call links', () => {
  it('recognizes quewd.com invitation links', () => {
    const quewd =
      'https://quewd.com/app/meet/join/8m8mGwzHqxzYjeIN5-nJRquRbzyTEhGF';
    expect(quewdCallUrl(`${quewd}?source=calendar`)).toBe(quewd);
    expect(calendarQuewdCallUrl({ conferenceUrl: quewd })).toBe(quewd);
    expect(
      quewdCallUrl(quewd.replace('quewd.com', 'quewd.com.evil.test'))
    ).toBeUndefined();
  });

  it('recognizes shared links in invitations and drops autojoin parameters', () => {
    expect(
      calendarQuewdCallUrl({
        description: `<p>Join <a href="${URL}?join=true&amp;source=calendar">the call</a></p>`,
      })
    ).toBe(URL);
    expect(
      quewdCallUrl(
        'http://localhost:3003/app/meet/8m8mGwzHqxzYjeIN5-nJRquRbzyTEhGF'
      )
    ).toBe('http://localhost:3003/app/meet/8m8mGwzHqxzYjeIN5-nJRquRbzyTEhGF');
  });

  it('recognizes setup links and UUID links alongside saved legacy invitations', () => {
    for (const url of [
      SETUP_URL,
      'https://quewd.com/app/meet/join/01955c94-2576-7f3a-9d60-173d74b7f812',
      'https://quewd.com/meet/join/01955c94-2576-7f3a-9d60-173d74b7f812',
      URL,
    ]) {
      expect(
        calendarQuewdCallUrl({ location: `${url}/?source=calendar` })
      ).toBe(url);
    }
  });

  it('rejects lookalike sites, credentials, unsafe protocols and malformed routes', () => {
    for (const candidate of [
      URL.replace('quewd.com', 'quewd.com.evil.test'),
      URL.replace('quewd.com', 'quewd.com@evil.test'),
      URL.replace('https:', 'javascript:'),
      URL.replace('https:', 'http:'),
      `${URL}/extra`,
      'https://quewd.com/app/meet/short',
      'https://quewd.com/app/meet/new',
      'https://quewd.com/app/meet/join',
      'https://quewd.com/app/meet/join/short',
      `${SETUP_URL}/extra`,
    ]) {
      expect(quewdCallUrl(candidate)).toBeUndefined();
    }
  });

  it('keeps notes and a physical room while adding a portable invitation link', () => {
    const content = attachCalendarQuewdCall(
      {
        description: '<p>Bring the roadmap.</p>',
        location: 'Room 2',
      },
      URL
    );
    expect(content.location).toBe('Room 2');
    expect(content.description).toContain('<p>Bring the roadmap.</p>');
    expect(content.description).toContain(`<a href="${URL}">${URL}</a>`);
    expect(calendarQuewdCallUrl(content)).toBe(URL);
  });

  it('does not duplicate the generated link when saving an existing or recurring call', () => {
    const initial = attachCalendarQuewdCall(
      { description: '<p>Notes</p>' },
      URL
    );
    expect(attachCalendarQuewdCall(initial, URL)).toEqual(initial);
    expect(removeCalendarQuewdCall(initial, URL)).toEqual({
      description: '<p>Notes</p>',
      location: '',
    });
  });

  it('replaces a generated legacy invitation with the setup link without losing notes', () => {
    const legacy = attachCalendarQuewdCall(
      { description: '<p>Notes</p>' },
      URL
    );
    const updated = attachCalendarQuewdCall(legacy, SETUP_URL, URL);
    expect(updated.location).toBe(SETUP_URL);
    expect(calendarQuewdCallUrl(updated)).toBe(SETUP_URL);
    expect(removeCalendarQuewdCall(updated, SETUP_URL)).toEqual({
      description: '<p>Notes</p>',
      location: '',
    });
  });

  it('hides a generated invitation with tracking parameters in its displayed URL', () => {
    const trackedUrl = `${URL}?join=true&amp;source=calendar`;
    expect(
      removeCalendarQuewdCall(
        {
          description: `<p>Agenda</p><p>Join Macro call: <a href="${trackedUrl}">${trackedUrl}</a></p>`,
          location: 'Room 2',
        },
        URL
      )
    ).toEqual({ description: '<p>Agenda</p>', location: 'Room 2' });
  });

  it('hides generated Quewd invitations even when the series URL differs', () => {
    expect(
      removeCalendarQuewdCall(
        {
          description: `<p>Join Quewd call: <a href="${SETUP_URL}">${SETUP_URL}</a></p>`,
          location: 'Room 2',
        },
        URL
      ).description
    ).toBe('');
  });

  it('preserves independently authored call links and other description content', () => {
    const content = {
      description: `<p>Related call: <a href="${URL}">prior discussion</a></p>`,
      location: 'Room 2',
    };
    expect(removeCalendarQuewdCall(content, URL)).toEqual(content);
  });
});
