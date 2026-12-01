import { describe, it, expect } from 'vitest';
import { micPlatform, micDeniedHelp } from '../src/ui/micHelp';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('micPlatform', () => {
  it('iPhone Safari', () => expect(micPlatform(IPHONE, 5, false)).toBe('ios-safari'));
  it('iPad (reports as a Mac, has touch)', () => expect(micPlatform(IPAD_AS_MAC, 5, false)).toBe('ios-safari'));
  it('home-screen web app', () => expect(micPlatform(IPHONE, 5, true)).toBe('ios-webapp'));
  it('Mac Safari (no touch)', () => expect(micPlatform(IPAD_AS_MAC, 0, false)).toBe('mac-safari'));
  it('Chrome on a Mac is not Safari', () => expect(micPlatform(MAC_CHROME, 0, false)).toBe('other'));
});

describe('micDeniedHelp', () => {
  it('Safari on iOS: the per-site setting first, then the global one', () => {
    const t = micDeniedHelp('ios-safari');
    expect(t).toMatch(/aA .*Website Settings › Microphone › Allow/);
    expect(t).toMatch(/Settings › Apps › Safari › Microphone/);
  });
  it('web apps are not covered by Safari website settings', () => expect(micDeniedHelp('ios-webapp')).not.toMatch(/Website Settings/));
});
