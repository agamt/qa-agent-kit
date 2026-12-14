import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
/** Prepare an isolated browser context. Register cleanup immediately after acquisition. */
export async function openContext(chromium, auth, options, viewport, cleanup) {
  const mode = auth.mode ?? 'guest';
  if (!['guest','storage-state','persistent','sso-inline'].includes(mode)) throw new Error('INVALID_AUTH');
  const ctx = {viewport};
  if (mode === 'storage-state' || (mode === 'sso-inline' && auth.storageState)) {
    try { await fs.access(auth.storageState); ctx.storageState = auth.storageState; }
    catch { if (mode === 'storage-state') throw new Error('AUTH_STORAGE_STATE_MISSING'); }
  }
  if (mode === 'persistent') {
    if (!auth.profileDir) throw new Error('INVALID_AUTH');
    const clone = await fs.mkdtemp(path.join(os.tmpdir(),'ui-scout-profile-'));
    cleanup.push(() => fs.rm(clone,{recursive:true,force:true}));
    await fs.cp(auth.profileDir,clone,{recursive:true});
    const context = await chromium.launchPersistentContext(clone,{...options,...ctx});
    cleanup.push(() => context.close());
    return context;
  }
  const browser = await chromium.launch(options);
  cleanup.push(() => browser.close());
  const context = await browser.newContext(ctx);
  cleanup.push(() => context.close());
  return context;
}
/** Finish interactive login only on the configured login page. */
export async function login(page,auth) {
  if (auth.mode !== 'sso-inline' || !page.url().includes(auth.loginUrlPart)) return;
  await page.getByRole('button',{name:auth.ssoButtonText,exact:true}).click();
  await page.waitForURL(url => url.href.includes(auth.successUrlPart));
  if (auth.storageState) await page.context().storageState({path:auth.storageState});
}
