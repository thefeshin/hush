import { expect, type APIRequestContext, request as playwrightRequest, type Browser, type BrowserContext, type Page } from '@playwright/test';
import crypto from 'node:crypto';

const BACKEND_ORIGIN = process.env.PLAYWRIGHT_BACKEND_ORIGIN ?? 'http://127.0.0.1:8000';
const VAULT_WORDS = (process.env.PLAYWRIGHT_VAULT_WORDS ?? 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu').trim();
const DEFAULT_PASSWORD = process.env.PLAYWRIGHT_TEST_PASSWORD ?? 'ChangeMe123!';
const BOOTSTRAP_CIPHERTEXT = Buffer.from('bootstrap-message').toString('base64');
const BOOTSTRAP_IV = Buffer.from('0123456789ab').toString('base64');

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

async function getVaultToken(api: APIRequestContext): Promise<string> {
  const response = await api.post('/api/auth/vault', {
    data: {
      words: VAULT_WORDS,
    },
  });
  expect(response.ok()).toBeTruthy();

  const payload = await response.json();
  return payload.vault_token as string;
}

async function registerOrLoginUser(
  api: APIRequestContext,
  username: string,
  password: string,
): Promise<void> {
  const vaultToken = await getVaultToken(api);

  const registerResponse = await api.post('/api/auth/register', {
    data: {
      vault_token: vaultToken,
      username,
      password,
    },
  });

  if (registerResponse.ok()) {
    return;
  }

  expect(registerResponse.status(), `register response for ${username}`).toBe(409);

  const loginResponse = await api.post('/api/auth/login', {
    data: {
      vault_token: vaultToken,
      username,
      password,
    },
  });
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

  await page.waitForTimeout(250);

  if (page.url().includes('/login')) {
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
  }

  await expect(page).toHaveURL(/\/conversations/, { timeout: 20000 });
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

  const target = page.getByText(otherUsername, { exact: true }).first();
  await expect(target).toBeVisible({ timeout: 20000 });
  await target.click();

  await expect(page).toHaveURL(/\/conversations\/id\//, { timeout: 10000 });
  await expect(page.getByRole('heading', { name: otherUsername })).toBeVisible({ timeout: 10000 });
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
