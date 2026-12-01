/**
 * What to do after the microphone permission was denied, for the device in use.
 *
 * A web page cannot open Settings: iOS has no supported URL for it (App-Prefs:
 * is undocumented and, even from a native app, only opens Settings' top level),
 * so the steps are spelled out instead.
 */
export type MicPlatform = 'ios-safari' | 'ios-webapp' | 'mac-safari' | 'other';

export function micPlatform(ua: string, maxTouchPoints: number, standalone: boolean): MicPlatform {
  // iPadOS Safari reports itself as a Mac; touch tells them apart.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (ios) return standalone ? 'ios-webapp' : 'ios-safari';
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|Firefox\//.test(ua);
  if (/Macintosh/.test(ua) && safari) return 'mac-safari';
  return 'other';
}

/** One short paragraph: where to allow the microphone, then reload. */
export function micDeniedHelp(p: MicPlatform): string {
  const lead = 'The microphone is blocked for this page.';
  switch (p) {
    case 'ios-safari':
      return `${lead} Tap aA in the address bar › Website Settings › Microphone › Allow, then reload. `
        + 'Or for all sites: Settings › Apps › Safari › Microphone (before iOS 18: Settings › Safari › Microphone).';
    case 'ios-webapp':
      return `${lead} Allow it in Settings › Apps › Safari › Microphone (before iOS 18: Settings › Safari › Microphone), then reopen the app.`;
    case 'mac-safari':
      return `${lead} Allow it in Safari › Settings › Websites › Microphone, then reload.`;
    default:
      return `${lead} Allow it in the site settings (the icon left of the address), then reload.`;
  }
}

/** The current device's help text. */
export function micDeniedHelpHere(): string {
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return micDeniedHelp(micPlatform(navigator.userAgent, navigator.maxTouchPoints, standalone));
}
