import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enquiryMessage, mapLink, normalizePhone, telLink, whatsappLink } from '../src/lib/contact.ts';

describe('phone numbers', () => {
  it('turns common Zimbabwe styles into one international form', () => {
    for (const raw of ['0771234567', '077 123 4567', '+263 77 123 4567', '00263771234567', '771234567', '(077) 123-4567']) {
      assert.equal(normalizePhone(raw), '263771234567', raw);
    }
    assert.equal(normalizePhone('0242 700000'), '263242700000');
  });
  it('rejects missing or unusable numbers instead of guessing', () => {
    for (const raw of [null, undefined, '', 'call me', '123', '+1234567890123456789']) assert.equal(normalizePhone(raw), null, String(raw));
    assert.equal(telLink('abc'), null);
    assert.equal(whatsappLink('', 'hi'), null);
  });
  it('builds tel and WhatsApp links', () => {
    assert.equal(telLink('0771234567'), 'tel:+263771234567');
    const link = whatsappLink('0771234567', enquiryMessage('Samsung SSD', "Joe's Shop"))!;
    assert.ok(link.startsWith('https://wa.me/263771234567?text='));
    assert.equal(new URL(link).searchParams.get('text'), 'Hello Joe\'s Shop, I found "Samsung SSD" on Harare Discovery. Is it available today? What is the price?');
  });
});

describe('map links', () => {
  it('uses coordinates when known, else a search, else nothing', () => {
    assert.match(mapLink({ latitude: -17.83, longitude: 31.05 })!, /mlat=-17.83&mlon=31.05/);
    assert.match(mapLink({ latitude: null, longitude: null, building_name: 'Example Building' })!, /query=Example%20Building%2C%20Harare/);
    assert.equal(mapLink({ latitude: null, longitude: null }), null);
  });
});
