import { describe, expect, it } from 'vitest';
import { invitationMessage, noMailer, resendMailer, type Invitation } from './mailer';

const invitation: Invitation = {
  to: 'sonia@example.test',
  guestName: 'Sonia Mansour',
  workshop: 'Menuiserie <b>Ben Salah</b>',
  projectTitle: 'Bibliothèque\r\nBcc: tous@example.test',
  link: 'https://app.example.test/#/client/1234?e=sonia%40example.test',
  idempotencyKey: 'invitation/g1/2027-01-27T10:00:00.000Z',
};

describe('invitation e-mail', () => {
  it('escapes what the workshop typed and keeps the subject on one line', () => {
    const { subject, text, html } = invitationMessage(invitation);
    expect(subject).not.toMatch(/[\r\n]/);
    expect(html).toContain('Menuiserie &lt;b&gt;Ben Salah&lt;/b&gt;');
    expect(html).not.toContain('<b>');
    expect(text).toContain(invitation.link);
    expect(text).toContain('Bonjour Sonia Mansour,');
    expect(text).not.toMatch(/prix|€/i);
  });

  it('sends through Resend with the server key and an idempotency key', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const mailer = resendMailer({
      apiKey: 're_test',
      from: 'Atelier <projets@example.test>',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} });
        return new Response('{"id":"1"}', { status: 200 });
      },
    });
    expect(await mailer.sendInvitation(invitation)).toBe('sent');
    const [call] = calls;
    const headers = call?.init.headers as Record<string, string>;
    expect(call?.url).toBe('https://api.resend.com/emails');
    expect(headers['authorization']).toBe('Bearer re_test');
    expect(headers['idempotency-key']).toBe(invitation.idempotencyKey);
    expect(JSON.parse(String(call?.init.body))).toMatchObject({ from: 'Atelier <projets@example.test>', to: ['sonia@example.test'] });
  });

  it('reports a refusal or a network failure instead of throwing', async () => {
    const refused = resendMailer({ apiKey: 'k', from: 'f', fetch: async () => new Response('{"message":"domain not verified"}', { status: 403 }) });
    const down = resendMailer({
      apiKey: 'k',
      from: 'f',
      fetch: async () => {
        throw new Error('offline');
      },
    });
    expect(await refused.sendInvitation(invitation)).toBe('failed');
    expect(await down.sendInvitation(invitation)).toBe('failed');
    expect(await noMailer.sendInvitation(invitation)).toBe('skipped');
  });
});
