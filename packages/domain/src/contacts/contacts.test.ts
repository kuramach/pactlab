import { describe, expect, it } from 'vitest';
import { bilingualChannelMessage, CHANNEL_PREFIX, channelMessage, countryCodeLength, isStopWord, maskContact, normalizeEmail, toE164 } from './index';

describe('contact details (T-180)', () => {
  it('reads numbers into E.164, with or without the picker', () => {
    expect(toE164('+91 98765 43212')).toBe('+919876543212');
    expect(toE164('07700 900123', '44')).toBe('+447700900123');
    expect(toE164('+44 (0)7700 900123')).toBe('+447700900123');
    expect(toE164('(415) 555-0123', '1')).toBe('+14155550123');
    expect(toE164('12345')).toBeNull();
    expect(toE164('98765 43212')).toBeNull();
    expect(toE164('+0123456789')).toBeNull();
    expect(toE164('call me')).toBeNull();
  });

  it('knows the country code length of the launch markets', () => {
    expect(['14155550123', '447700900123', '4915112345678', '33612345678', '919876543212', '819012345678', '35312345678'].map(countryCodeLength)).toEqual([1, 2, 2, 2, 2, 2, 3]);
  });

  it('masks every kind so an admin never sees the value', () => {
    expect(maskContact('WHATSAPP', '+919876543212')).toBe('+91 •••• ••12');
    expect(maskContact('WHATSAPP', '+14155550123')).toBe('+1 •••• ••23');
    expect(maskContact('EMAIL', 'kumar@example.com')).toBe('k•••@example.com');
    expect(maskContact('TELEGRAM', '424242')).toBe('Telegram ••42');
  });

  it('normalizes email addresses', () => {
    expect(normalizeEmail(' Kumar@Example.COM ')).toBe('kumar@example.com');
    expect(normalizeEmail('not-an-address')).toBeNull();
  });

  it('sends one content-free message, prefixed "Pactlab:", on every channel', () => {
    const link = 'https://app.pactlab.ai/notifications';
    for (const kind of ['ACT_NOW', 'TEST', 'LINKED', 'LINK_EXPIRED', 'DISCONNECTED', 'STOPPED'] as const) {
      expect(channelMessage(kind, { link }).startsWith(`${CHANNEL_PREFIX} `)).toBe(true);
    }
    expect(channelMessage('ACT_NOW', { link })).toBe(`Pactlab: A pact needs you. Open Pactlab to see what: ${link}`);
    // An unknown locale falls back to English rather than sending nothing.
    expect(channelMessage('ACT_NOW', { link, locale: 'xx' })).toBe(channelMessage('ACT_NOW', { link }));
  });

  it('recognizes STOP replies', () => {
    expect(['STOP', ' stop ', 'Unsubscribe'].every(isStopWord)).toBe(true);
    expect(isStopWord('please stop the deal')).toBe(false);
  });
});

describe('LINE wording (T-182)', () => {
  const link = 'https://app.pactlab.ai/notifications';
  it('is Japanese for a Japanese reader, and English then Japanese when the language is not known', () => {
    expect(bilingualChannelMessage('ACT_NOW', { link, locale: 'ja-JP' })).toBe(channelMessage('ACT_NOW', { link, locale: 'ja' }));
    const both = bilingualChannelMessage('ACT_NOW', { link });
    expect(both).toBe(`${channelMessage('ACT_NOW', { link })}\n\n${channelMessage('ACT_NOW', { link, locale: 'ja' })}`);
    for (const part of both.split('\n\n')) {
      expect(part.startsWith(`${CHANNEL_PREFIX} `)).toBe(true);
      expect(part).toContain(link);
    }
  });

  it('has Japanese for every message every channel sends', () => {
    const kinds = ['ACT_NOW', 'TEST', 'PUSH_ACT_NOW', 'PUSH_TEST', 'LINKED', 'LINK_EXPIRED', 'DISCONNECTED', 'STOPPED', 'CHAT_CONFIRM', 'CHAT_LINKED'] as const;
    for (const kind of kinds) expect(channelMessage(kind, { link, locale: 'ja' })).not.toBe(channelMessage(kind, { link }));
  });
});
