import { describe, expect, it } from 'vitest';
import { composerSendSlot } from './send-slot';

describe('composerSendSlot', () => {
  it('shows the Yap wave when the box is empty', () => {
    expect(composerSendSlot({ hasContent: false, canYap: true })).toBe('yap');
  });

  it('shows Send as soon as anything is typed or attached', () => {
    expect(composerSendSlot({ hasContent: true, canYap: true })).toBe('send');
    expect(
      composerSendSlot({ hasContent: true, canYap: true, canStop: true })
    ).toBe('send');
    expect(
      composerSendSlot({ hasContent: true, canYap: true, dictating: true })
    ).toBe('send');
  });

  it('offers Stop while a reply runs and nothing is typed', () => {
    expect(
      composerSendSlot({ hasContent: false, canYap: true, canStop: true })
    ).toBe('stop');
  });

  it('keeps Send where Yap cannot run or a recording is open', () => {
    expect(composerSendSlot({ hasContent: false, canYap: false })).toBe('send');
    expect(
      composerSendSlot({ hasContent: false, canYap: true, dictating: true })
    ).toBe('send');
  });
});
