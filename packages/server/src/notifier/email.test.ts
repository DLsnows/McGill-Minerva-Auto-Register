import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isEmailConfigured, sendEmail } from './email';

/**
 * `notifier.test.ts` mocks this module, so nothing else runs the real nodemailer. The
 * email channel is sunset but its code is kept for the restore; these tests let a
 * nodemailer upgrade be checked without an SMTP account. Loopback only.
 */
interface FakeSmtp {
  port: number;
  commands: string[];
  messages: string[];
  openSockets: () => number;
}

let server: Server | undefined;

/** A minimal SMTP server: AUTH PLAIN, no STARTTLS. `acceptAuth: false` answers 535. */
async function fakeSmtp({ acceptAuth = true } = {}): Promise<FakeSmtp> {
  const commands: string[] = [];
  const messages: string[] = [];
  let open = 0;
  const srv = createServer((socket) => {
    open += 1;
    socket.on('close', () => (open -= 1));
    socket.on('error', () => undefined);
    let buffer = '';
    let data: string[] | null = null;
    const reply = (line: string) => socket.write(`${line}\r\n`);
    reply('220 fake ESMTP');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === '.') {
            messages.push(data.join('\n'));
            data = null;
            reply('250 queued');
          } else data.push(line);
          continue;
        }
        commands.push(line);
        const verb = line.split(' ')[0].toUpperCase();
        if (verb === 'EHLO') reply('250-fake\r\n250 AUTH PLAIN');
        else if (verb === 'AUTH') reply(acceptAuth ? '235 ok' : '535 bad credentials');
        else if (verb === 'DATA') {
          data = [];
          reply('354 go ahead');
        } else if (verb === 'QUIT') {
          reply('221 bye');
          socket.end();
        } else reply('250 ok');
      }
    });
  });
  server = srv;
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  return { port: (srv.address() as AddressInfo).port, commands, messages, openSockets: () => open };
}

afterEach(async () => {
  const srv = server;
  server = undefined;
  if (srv) await new Promise<void>((resolve) => srv.close(() => resolve()));
});

const config = (port: number) => ({
  host: '127.0.0.1',
  port,
  user: 'me@example.com',
  pass: 'app password',
  to: 'a@example.com, b@example.com',
});

describe('sendEmail', () => {
  it('logs in and delivers a plain-text message to every recipient', async () => {
    const smtp = await fakeSmtp();
    await sendEmail(config(smtp.port), 'Registered COMP 551!', 'CRN 1814');

    const auth = smtp.commands.find((c) => c.startsWith('AUTH PLAIN '));
    expect(Buffer.from(auth!.split(' ')[2], 'base64').toString()).toBe(
      '\0me@example.com\0app password',
    );
    expect(smtp.commands).toContain('MAIL FROM:<me@example.com>');
    expect(smtp.commands.filter((c) => c.startsWith('RCPT TO:'))).toEqual([
      'RCPT TO:<a@example.com>',
      'RCPT TO:<b@example.com>',
    ]);
    expect(smtp.messages).toHaveLength(1);
    expect(smtp.messages[0]).toContain('Subject: Registered COMP 551!');
    expect(smtp.messages[0]).toContain('Content-Type: text/plain');
    expect(smtp.messages[0]).toContain('CRN 1814');
  });

  it('rejects when the server refuses the credentials, and sends nothing', async () => {
    const smtp = await fakeSmtp({ acceptAuth: false });
    await expect(sendEmail(config(smtp.port), 's', 't')).rejects.toMatchObject({ code: 'EAUTH' });
    expect(smtp.messages).toEqual([]);
  });

  it('does not leave the connection open', async () => {
    const smtp = await fakeSmtp();
    await sendEmail(config(smtp.port), 's', 't');
    await expect.poll(() => smtp.openSockets()).toBe(0);
  });
});

describe('isEmailConfigured', () => {
  it('needs host, user, password and recipient', () => {
    const full = config(587);
    expect(isEmailConfigured(full)).toBe(true);
    expect(isEmailConfigured(undefined)).toBe(false);
    for (const key of ['host', 'user', 'pass', 'to'] as const) {
      expect(isEmailConfigured({ ...full, [key]: '' }), key).toBe(false);
    }
  });
});
