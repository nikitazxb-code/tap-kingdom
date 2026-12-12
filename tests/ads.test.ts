import { describe, expect, it } from 'vitest';
import { canInterstitial, createPacing, noteAd, noteTap } from '../src/core/ads';
import { ADS } from '../src/data/ads';

const s = (sec: number) => sec * 1000;

describe('ad pacing', () => {
  it('no interstitial in the first minutes of a session', () => {
    const p = createPacing(0);
    expect(canInterstitial(p, s(ADS.sessionGraceSec - 1))).toBe(false);
    expect(canInterstitial(p, s(ADS.sessionGraceSec))).toBe(true);
  });

  it('respects the gap after any ad, rewarded included', () => {
    const p = createPacing(0);
    noteAd(p, s(200));
    expect(canInterstitial(p, s(200 + ADS.interstitialGapSec - 1))).toBe(false);
    expect(canInterstitial(p, s(200 + ADS.interstitialGapSec))).toBe(true);
  });

  it('never interrupts active tapping', () => {
    const p = createPacing(0);
    noteTap(p, s(500));
    expect(canInterstitial(p, s(501))).toBe(false);
    expect(canInterstitial(p, s(500 + ADS.tapQuietSec))).toBe(true);
  });
});
