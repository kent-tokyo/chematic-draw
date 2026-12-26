import { BROWSER_RECOVERY_KEY, type DocumentHost } from '../lib/documentHost';

// jsdom has no IndexedDB, so these run on the localStorage path.
const held = new Set<string>();

/** A page of its own: a fresh module instance with its own recovery slot. */
function openPage(): { host: DocumentHost; close: () => void } {
  let host!: DocumentHost;
  const locks: string[] = [];
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (name: string, callback: () => Promise<unknown>) => {
        locks.push(name);
        held.add(name);
        return callback();
      },
      query: async () => ({ held: [...held].map((name) => ({ name })), pending: [] }),
    },
  });
  jest.isolateModules(() => { host = jest.requireActual('../lib/documentHost').browserDocumentHost; });
  // The lock is requested on first use, through whichever stub is current then.
  void host.readRecovery();
  return { host, close: () => locks.forEach((name) => held.delete(name)) };
}

describe('browser recovery copies', () => {
  beforeEach(() => { window.localStorage.clear(); held.clear(); });

  it('keeps the copy of an open page when another page clears its own', async () => {
    const first = openPage();
    await first.host.writeRecovery('first');
    const second = openPage();
    await second.host.clearRecovery();
    await second.host.writeRecovery('second');
    await second.host.clearRecovery();
    expect(await second.host.readRecovery()).toBeNull();
    first.close();
    expect((await second.host.readRecovery())?.text).toBe('first');
  });

  it('offers copies newest first and removes only the one discarded', async () => {
    const now = jest.spyOn(Date, 'now');
    const first = openPage();
    now.mockReturnValue(1000);
    await first.host.writeRecovery('older');
    const second = openPage();
    now.mockReturnValue(2000);
    await second.host.writeRecovery('newer');
    first.close();
    second.close();
    const third = openPage();
    const offered = await third.host.readRecovery();
    expect(offered?.text).toBe('newer');
    await third.host.discardRecovery(offered!.slot);
    expect((await third.host.readRecovery())?.text).toBe('older');
    now.mockRestore();
  });

  it('offers the shared copy of an older version until it is discarded', async () => {
    window.localStorage.setItem(BROWSER_RECOVERY_KEY, 'legacy');
    const page = openPage();
    await page.host.clearRecovery();
    const offered = await page.host.readRecovery();
    expect(offered?.text).toBe('legacy');
    await page.host.discardRecovery(offered!.slot);
    expect(await page.host.readRecovery()).toBeNull();
  });
});
