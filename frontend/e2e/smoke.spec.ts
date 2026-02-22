import { expect, test } from '@playwright/test';
import {
  bootstrapDirectConversation,
  closeSession,
  createAuthenticatedSession,
  didForceWebSocketFailure,
  expectSingleMessageBubble,
  forceFirstWebSocketMessageSendFailure,
  openConversationWithAuth,
  sendComposerMessage,
  uniqueUsername,
  waitForMessageBubble,
} from './helpers';

test.describe('Realtime integration smoke @smoke @full', () => {
  test('Scenario 1 @smoke @full reconnect/resubscribe receives new messages without refresh', async ({ browser }) => {
    const sender = await createAuthenticatedSession(browser, uniqueUsername('e2e_sender_reconnect'));
    const recipient = await createAuthenticatedSession(browser, uniqueUsername('e2e_recipient_reconnect'));

    try {
      await bootstrapDirectConversation(sender, recipient);
      await openConversationWithAuth(
        sender.page,
        recipient.user.username,
        sender.user.username,
        sender.user.password,
      );
      await openConversationWithAuth(
        recipient.page,
        sender.user.username,
        recipient.user.username,
        recipient.user.password,
      );

      await recipient.context.setOffline(true);
      await recipient.page.waitForTimeout(600);
      await recipient.context.setOffline(false);
      await recipient.page.waitForTimeout(1800);

      const messageText = `smoke-reconnect-${Date.now()}`;
      await sendComposerMessage(sender.page, messageText);
      await waitForMessageBubble(recipient.page, messageText);
    } finally {
      await closeSession(sender);
      await closeSession(recipient);
    }
  });

  test('Scenario 2 @smoke @full offline queue replay remaps pending local id to server id', async ({ browser }) => {
    const sender = await createAuthenticatedSession(browser, uniqueUsername('e2e_sender_queue'));
    const recipient = await createAuthenticatedSession(browser, uniqueUsername('e2e_recipient_queue'));

    try {
      await bootstrapDirectConversation(sender, recipient);
      await openConversationWithAuth(
        sender.page,
        recipient.user.username,
        sender.user.username,
        sender.user.password,
      );
      await openConversationWithAuth(
        recipient.page,
        sender.user.username,
        recipient.user.username,
        recipient.user.password,
      );

      await sender.context.setOffline(true);

      const messageText = `smoke-queue-${Date.now()}`;
      await sendComposerMessage(sender.page, messageText);

      const senderBubble = await waitForMessageBubble(sender.page, messageText);
      const queuedId = await senderBubble.getAttribute('data-message-id');
      expect(queuedId).toMatch(/^temp-/);

      await sender.context.setOffline(false);

      await expect
        .poll(async () => await senderBubble.getAttribute('data-message-id'), {
          timeout: 20000,
        })
        .toMatch(/^(?!temp-).+/);

      await waitForMessageBubble(recipient.page, messageText);
      await expectSingleMessageBubble(sender.page, messageText);
      await expectSingleMessageBubble(recipient.page, messageText);
    } finally {
      await closeSession(sender);
      await closeSession(recipient);
    }
  });

  test('Scenario 3 @smoke @full websocket send failure during replay falls back to REST send', async ({ browser }) => {
    const sender = await createAuthenticatedSession(browser, uniqueUsername('e2e_sender_fallback'));
    const recipient = await createAuthenticatedSession(browser, uniqueUsername('e2e_recipient_fallback'));

    try {
      await bootstrapDirectConversation(sender, recipient);
      await openConversationWithAuth(
        sender.page,
        recipient.user.username,
        sender.user.username,
        sender.user.password,
      );
      await openConversationWithAuth(
        recipient.page,
        sender.user.username,
        recipient.user.username,
        recipient.user.password,
      );

      await sender.context.setOffline(true);

      const messageText = `smoke-fallback-${Date.now()}`;
      await sendComposerMessage(sender.page, messageText);
      await waitForMessageBubble(sender.page, messageText);

      await forceFirstWebSocketMessageSendFailure(sender.page);
      await sender.context.setOffline(false);

      await expect
        .poll(async () => await didForceWebSocketFailure(sender.page), {
          timeout: 15000,
        })
        .toBeTruthy();

      await waitForMessageBubble(recipient.page, messageText);
      await expectSingleMessageBubble(recipient.page, messageText);
    } finally {
      await closeSession(sender);
      await closeSession(recipient);
    }
  });

  test('Scenario 4 @smoke @full replay + ack reconciliation does not duplicate message bubbles', async ({ browser }) => {
    const sender = await createAuthenticatedSession(browser, uniqueUsername('e2e_sender_dedupe'));
    const recipient = await createAuthenticatedSession(browser, uniqueUsername('e2e_recipient_dedupe'));

    try {
      await bootstrapDirectConversation(sender, recipient);
      await openConversationWithAuth(
        sender.page,
        recipient.user.username,
        sender.user.username,
        sender.user.password,
      );
      await openConversationWithAuth(
        recipient.page,
        sender.user.username,
        recipient.user.username,
        recipient.user.password,
      );

      await sender.context.setOffline(true);

      const messageText = `smoke-dedupe-${Date.now()}`;
      await sendComposerMessage(sender.page, messageText);
      const senderBubble = await waitForMessageBubble(sender.page, messageText);

      await sender.context.setOffline(false);

      await expect
        .poll(async () => await senderBubble.getAttribute('data-message-id'), {
          timeout: 20000,
        })
        .toMatch(/^(?!temp-).+/);

      await recipient.page.waitForTimeout(1200);
      await expectSingleMessageBubble(sender.page, messageText);
      await expectSingleMessageBubble(recipient.page, messageText);
    } finally {
      await closeSession(sender);
      await closeSession(recipient);
    }
  });
});
