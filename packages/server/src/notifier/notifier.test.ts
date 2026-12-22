import { afterEach, describe, expect, it, vi } from 'vitest';
import notifier from 'node-notifier';
import type { LogEvent, Settings } from '@autoregister/shared';
import { DEFAULT_SETTINGS } from '@autoregister/shared';
import { isEmailConfigured, sendEmail } from './email';
import { Notifier } from './notifier';

vi.mock('node-notifier', () => ({ default: { notify: vi.fn() } }));
vi.mock('./email', () => ({
  sendEmail: vi.fn(async () => undefined),
  isEmailConfigured: vi.fn(() => true),
}));

const event: LogEvent = { id: '1', ts: 0, level: 'ok', message: 'Registered COMP 551!' };

const settings = (notify: Partial<Settings['notify']>): Settings => ({
  ...DEFAULT_SETTINGS,
  email: { host: 'smtp.example.com', port: 587, user: 'u', pass: 'p', to: 'to@example.com' },
  notify: { ...DEFAULT_SETTINGS.notify, ...notify },
});

afterEach(() => vi.clearAllMocks());

describe('Notifier email channel (temporarily sunset)', () => {
  it('never sends email when notify.email is false, even with a full SMTP config', async () => {
    await new Notifier(() => settings({ email: false })).notify(event);
    expect(isEmailConfigured).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('still sends email when the channel is on (code path kept for the restore)', async () => {
    await new Notifier(() => settings({ email: true })).notify(event);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('Notifier desktop channel', () => {
  it('hands title, body and the sound flag to node-notifier', async () => {
    await new Notifier(() => settings({ desktop: true, sound: false })).notify(event);
    expect(notifier.notify).toHaveBeenCalledTimes(1);
    expect(notifier.notify).toHaveBeenCalledWith({
      title: expect.any(String),
      message: expect.stringContaining('Registered COMP 551!'),
      sound: false,
    });
  });

  it('matches the real package: its default export has notify()', async () => {
    // Everything above runs against the mock, which would hide a changed export.
    // Only loads the module, so no notification pops up.
    const real = await vi.importActual<{ default: typeof notifier }>('node-notifier');
    expect(typeof real.default.notify).toBe('function');
  });
});
