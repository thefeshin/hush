import { expect, type APIRequestContext, type APIResponse, request as playwrightRequest, type Browser, type BrowserContext, type Page } from '@playwright/test';
import crypto from 'node:crypto';

const BACKEND_ORIGIN = process.env.PLAYWRIGHT_BACKEND_ORIGIN ?? 'http://127.0.0.1:8000';
const VAULT_WORDS = (process.env.PLAYWRIGHT_VAULT_WORDS ?? 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu').trim();
const DEFAULT_PASSWORD = process.env.PLAYWRIGHT_TEST_PASSWORD ?? 'ChangeMe123!';
const BOOTSTRAP_CIPHERTEXT = Buffer.from('bootstrap-message').toString('base64');
const BOOTSTRAP_IV = Buffer.from('0123456789ab').toString('base64');

type CachedVaultToken = {
  token: string;
  expiresAt: number;
};

let cachedVaultToken: CachedVaultToken | null = null;

export interface AuthSession {
  context: BrowserContext;
  page: Page;
  api: APIRequestContext;
  user: {
    id: string;
    username: string;
    password: string;
  };
}

async function getVaultToken(api: APIRequestContext, forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (!forceRefresh && cachedVaultToken && cachedVaultToken.expiresAt > now) {
    return cachedVaultToken.token;
  }

  const response = await api.post('/api/auth/vault', {
    data: {
      words: VAULT_WORDS,
    },
  });
  expect(response.ok()).toBeTruthy();

  const payload = await response.json();
  const token = payload.vault_token as string;
  const expiresIn = Number(payload.expires_in ?? 300);
  cachedVaultToken = {
    token,
    // Keep a small safety window to avoid near-expiry reuse.
    expiresAt: Date.now() + Math.max(1, expiresIn - 5) * 1000,
  };
  return token;
}

async function readApiErrorCode(response: APIResponse): Promise<string | null> {
  try {
    const payload = await response.json() as {
      detail?: { error?: string };
      error?: string;
    };
    return payload?.detail?.error ?? payload?.error ?? null;
  } catch {
    return null;
  }
}

async function registerOrLoginUser(
  api: APIRequestContext,
  username: string,
  password: string,
): Promise<void> {
  let vaultToken = await getVaultToken(api);
  let registerResponse = await api.post('/api/auth/register', {
    data: {
      vault_token: vaultToken,
      username,
      password,
    },
  });

  if (registerResponse.status() === 401 && await readApiErrorCode(registerResponse) === 'invalid_vault_token') {
    vaultToken = await getVaultToken(api, true);
    registerResponse = await api.post('/api/auth/register', {
      data: {
        vault_token: vaultToken,
        username,
        password,
      },
    });
  }

  if (registerResponse.ok()) {
    return;
  }

  expect(registerResponse.status(), `register response for ${username}`).toBe(409);

  let loginResponse = await api.post('/api/auth/login', {
    data: {
      vault_token: vaultToken,
      username,
      password,
    },
  });
  if (loginResponse.status() === 401 && await readApiErrorCode(loginResponse) === 'invalid_vault_token') {
    vaultToken = await getVaultToken(api, true);
    loginResponse = await api.post('/api/auth/login', {
      data: {
        vault_token: vaultToken,
        username,
        password,
      },
    });
  }
  expect(loginResponse.ok()).toBeTruthy();
}

async function fetchCurrentUser(api: APIRequestContext): Promise<{ id: string; username: string }> {
  const response = await api.get('/api/auth/me');
  expect(response.ok()).toBeTruthy();
  return await response.json() as { id: string; username: string };
}

async function unlockVaultAndEnterChat(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/');

  const vaultInput = page.locator('#words');
  await expect(vaultInput).toBeVisible({ timeout: 20000 });
  await vaultInput.fill(VAULT_WORDS);
  await page.getByRole('button', { name: 'Continue' }).click();

  try {
    await Promise.race([
      page.waitForURL(/\/conversations/, { timeout: 20000 }),
      page.waitForURL(/\/login/, { timeout: 20000 }),
    ]);
  } catch (error) {
    const currentUrl = page.url();
    const visibleError = await page
      .getByText(/Invalid passphrase|Too many requests|Authentication failed|Invalid credentials/i)
      .first()
      .textContent()
      .catch(() => null);
    throw new Error(
      `Vault unlock did not navigate (url=${currentUrl}, visibleError=${visibleError ?? 'none'}): ${String(error)}`,
    );
  }

  if (page.url().includes('/login')) {
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).toHaveURL(/\/conversations/, { timeout: 20000 });
  }
}

export function uniqueUsername(prefix: string): string {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  return `${prefix}_${suffix}`.toLowerCase();
}

export async function createAuthenticatedSession(
  browser: Browser,
  username: string,
  password: string = DEFAULT_PASSWORD,
): Promise<AuthSession> {
  const api = await playwrightRequest.newContext({
    baseURL: BACKEND_ORIGIN,
  });

  await registerOrLoginUser(api, username, password);
  const user = await fetchCurrentUser(api);

  const storageState = await api.storageState();
  const context = await browser.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
    storageState,
  });

  const page = await context.newPage();
  await unlockVaultAndEnterChat(page, username, password);

  return {
    context,
    page,
    api,
    user: {
      id: user.id,
      username: user.username,
      password,
    },
  };
}

export async function closeSession(session: AuthSession): Promise<void> {
  await session.context.close();
  await session.api.dispose();
}

export async function bootstrapDirectConversation(
  sender: AuthSession,
  recipient: AuthSession,
): Promise<string> {
  const conversationId = crypto.randomUUID();
  const response = await sender.api.post('/api/messages', {
    data: {
      conversation_id: conversationId,
      recipient_id: recipient.user.id,
      ciphertext: BOOTSTRAP_CIPHERTEXT,
      iv: BOOTSTRAP_IV,
    },
  });
  expect(response.ok()).toBeTruthy();
  return conversationId;
}

export async function openConversation(page: Page, otherUsername: string): Promise<void> {
  await page.goto('/conversations');

  // A hard navigation clears in-memory vault key; unlock again when needed.
  const vaultInput = page.locator('#words');
  if (await vaultInput.isVisible({ timeout: 2000 }).catch(() => false)) {
    throw new Error(
      `Vault re-unlock required before opening conversation '${otherUsername}'. ` +
      `Use openConversationWithAuth(...) in e2e flows that perform full page navigations.`,
    );
  }

  const targetByUsername = page.getByText(otherUsername, { exact: true }).first();

  try {
    await expect(targetByUsername).toBeVisible({ timeout: 6000 });
    await targetByUsername.click();
  } catch {
    // Fallback: some runs can render conversation rows before friendly username hydration.
    const firstConversationRow = page.locator('[data-testid="conversation-row"]').first();
    await expect(firstConversationRow).toBeVisible({ timeout: 20000 });
    await firstConversationRow.click();
  }

  await expect(page).toHaveURL(/\/conversations\/id\//, { timeout: 10000 });
}

export async function openConversationWithAuth(
  page: Page,
  otherUsername: string,
  username: string,
  password: string,
): Promise<void> {
  await page.goto('/conversations');

  const detectEntryState = async (): Promise<'vault' | 'pin' | 'login' | 'conversation' | 'empty' | 'unknown'> => {
    const vaultVisible = await page.locator('#words').first().isVisible().catch(() => false);
    if (vaultVisible) {
      return 'vault';
    }

    const pinInputVisible = await page.locator('#pin').first().isVisible().catch(() => false);
    const unlockButtonVisible = await page.getByRole('button', { name: /^unlock$/i }).first().isVisible().catch(() => false);
    if (pinInputVisible && unlockButtonVisible) {
      return 'pin';
    }

    const loginUsernameVisible = await page.getByLabel('Username').first().isVisible().catch(() => false);
    const loginPasswordVisible = await page.getByLabel('Password').first().isVisible().catch(() => false);
    if (loginUsernameVisible && loginPasswordVisible) {
      return 'login';
    }

    const conversationRowVisible = await page.locator('[data-testid="conversation-row"]').first().isVisible().catch(() => false);
    if (conversationRowVisible) {
      return 'conversation';
    }

    const emptyStateVisible = await page.getByText('No conversations yet').first().isVisible().catch(() => false);
    if (emptyStateVisible) {
      return 'empty';
    }

    return 'unknown';
  };

  const waitForEntryState = async (): Promise<'vault' | 'pin' | 'login' | 'conversation' | 'empty'> => {
    const timeoutMs = 25000;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      const state = await detectEntryState();
      if (state !== 'unknown') {
        return state;
      }
      await page.waitForTimeout(250);
    }

    throw new Error(`Unable to determine conversation entry state (url=${page.url()})`);
  };

  const initialState = await waitForEntryState();

  if (initialState === 'vault') {
    await unlockVaultAndEnterChat(page, username, password);
    await page.goto('/conversations');
  } else if (initialState === 'pin') {
    const cancelButton = page.getByRole('button', { name: /^cancel$/i });
    if (await cancelButton.first().isVisible().catch(() => false)) {
      await cancelButton.first().click();
      await expect(page.locator('#words')).toBeVisible({ timeout: 20000 });
      await unlockVaultAndEnterChat(page, username, password);
      await page.goto('/conversations');
    } else {
      throw new Error(`PIN entry detected without cancel path for e2e auth helper (url=${page.url()})`);
    }
  } else if (initialState === 'login') {
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page).toHaveURL(/\/conversations/, { timeout: 20000 });
    await page.goto('/conversations');
  }

  const targetByUsername = page.getByText(otherUsername, { exact: true }).first();
  const firstConversationRow = page.locator('[data-testid="conversation-row"]').first();

  const createConversationViaContacts = async (): Promise<void> => {
    await page.goto('/contacts');

    const addContactNavButton = page.getByRole('button', { name: 'Add Contact' }).first();
    if (!(await addContactNavButton.isVisible({ timeout: 2000 }).catch(() => false))) {
      const vaultVisible = await page.locator('#words').first().isVisible().catch(() => false);
      const pinVisible = await page.locator('#pin').first().isVisible().catch(() => false);
      const loginVisible = await page.getByLabel('Username').first().isVisible().catch(() => false);

      if (vaultVisible) {
        await unlockVaultAndEnterChat(page, username, password);
      } else if (pinVisible) {
        const cancelButton = page.getByRole('button', { name: /^cancel$/i }).first();
        if (await cancelButton.isVisible({ timeout: 3000 }).catch(() => false)) {
          await cancelButton.click();
          await expect(page.locator('#words')).toBeVisible({ timeout: 20000 });
          await unlockVaultAndEnterChat(page, username, password);
        } else {
          throw new Error(`PIN entry detected during contacts fallback without cancel path (url=${page.url()})`);
        }
      } else if (loginVisible) {
        await page.getByLabel('Username').fill(username);
        await page.getByLabel('Password').fill(password);
        await page.getByRole('button', { name: 'Login' }).click();
        await expect(page).toHaveURL(/\/conversations/, { timeout: 20000 });
      }

      await page.goto('/contacts');
    }

    await expect(addContactNavButton).toBeVisible({ timeout: 20000 });

    await addContactNavButton.click();

    const usernameInput = page.getByLabel('Username');
    await expect(usernameInput).toBeVisible({ timeout: 10000 });
    await usernameInput.fill(otherUsername);
    await page.getByRole('button', { name: 'Search' }).click();

    const addContactButton = page.getByRole('button', { name: 'Add Contact' }).last();
    if (await addContactButton.isVisible({ timeout: 8000 }).catch(() => false)) {
      await addContactButton.click();
    } else {
      const alreadyContactError = page.getByText('Already in your contacts');
      if (await alreadyContactError.isVisible({ timeout: 2000 }).catch(() => false)) {
        await page.getByRole('button', { name: /^cancel$/i }).first().click();
      } else {
        const userNotFoundError = page.getByText('User not found');
        if (await userNotFoundError.isVisible({ timeout: 1000 }).catch(() => false)) {
          throw new Error(`Fallback contact creation failed: user '${otherUsername}' not found`);
        }
        throw new Error(`Fallback contact creation failed for '${otherUsername}'`);
      }
    }

    const contactRow = page
      .locator('div')
      .filter({ has: page.getByText(otherUsername, { exact: true }) })
      .filter({ has: page.getByTitle('Start chat') })
      .first();
    await expect(contactRow).toBeVisible({ timeout: 20000 });
    const startChatButton = contactRow.getByTitle('Start chat');
    await expect(startChatButton).toBeVisible({ timeout: 10000 });
    await startChatButton.click();
  };

  const waitForConversationListState = async (): Promise<'username' | 'row' | 'none'> => {
    const timeoutMs = 15000;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      if (await targetByUsername.isVisible().catch(() => false)) {
        return 'username';
      }
      if (await firstConversationRow.isVisible().catch(() => false)) {
        return 'row';
      }
      await page.waitForTimeout(250);
    }

    return 'none';
  };

  const conversationListState = await waitForConversationListState();

  if (conversationListState === 'none') {
    await createConversationViaContacts();
  } else if (conversationListState === 'username') {
    await targetByUsername.click();
  } else {
    await firstConversationRow.click();
  }

  await expect(page).toHaveURL(/\/conversations\/id\//, { timeout: 10000 });
}

export async function sendComposerMessage(page: Page, text: string): Promise<void> {
  const composer = page.getByPlaceholder(/message/i);
  await expect(composer).toBeVisible({ timeout: 10000 });
  await composer.fill(text);
  await page.getByTitle(/Send message|Queue message/).click();
}

export async function waitForMessageBubble(page: Page, text: string) {
  const bubble = page.locator('[data-message-id]', { hasText: text }).first();
  await expect(bubble).toBeVisible({ timeout: 20000 });
  return bubble;
}

export async function expectSingleMessageBubble(page: Page, text: string): Promise<void> {
  await expect(page.locator('[data-message-id]', { hasText: text })).toHaveCount(1, {
    timeout: 20000,
  });
}

export async function forceFirstWebSocketMessageSendFailure(page: Page): Promise<void> {
  await page.evaluate(() => {
    if ((window as any).__hushWsFailPatchInstalled) {
      return;
    }

    (window as any).__hushWsFailPatchInstalled = true;
    (window as any).__hushWsFailTriggered = false;

    const originalSend = WebSocket.prototype.send;

    WebSocket.prototype.send = function patchedSend(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
      if (typeof data === 'string') {
        try {
          const parsed = JSON.parse(data) as { type?: string };
          if (parsed.type === 'message' && !(window as any).__hushWsFailTriggered) {
            (window as any).__hushWsFailTriggered = true;
            throw new Error('forced-websocket-send-failure');
          }
        } catch (error) {
          if (error instanceof SyntaxError) {
            // Not JSON payload.
          } else {
            throw error;
          }
        }
      }

      return originalSend.call(this, data);
    };
  });
}

export async function didForceWebSocketFailure(page: Page): Promise<boolean> {
  return await page.evaluate(() => Boolean((window as any).__hushWsFailTriggered));
}
