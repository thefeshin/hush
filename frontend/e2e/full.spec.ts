import { expect, test } from '@playwright/test';
import {
  bootstrapDirectConversation,
  closeSession,
  createAuthenticatedSession,
  openConversationWithAuth,
  sendComposerMessage,
  uniqueUsername,
  waitForMessageBubble,
} from './helpers';

test.describe('Realtime integration full coverage @full', () => {
  test('Direct disappearing timer removes recipient and sender copies after seen', async ({ browser }) => {
    const sender = await createAuthenticatedSession(browser, uniqueUsername('e2e_full_timer_sender'));
    const recipient = await createAuthenticatedSession(browser, uniqueUsername('e2e_full_timer_recipient'));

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

      await sender.page.locator('select[title="Disappear after seen"]').selectOption('15');

      const messageText = `full-timer-${Date.now()}`;
      await sendComposerMessage(sender.page, messageText);

      await waitForMessageBubble(recipient.page, messageText);
      await waitForMessageBubble(sender.page, messageText);

      await expect(recipient.page.locator('[data-message-id]', { hasText: messageText })).toHaveCount(0, {
        timeout: 45000,
      });
      await expect(sender.page.locator('[data-message-id]', { hasText: messageText })).toHaveCount(0, {
        timeout: 45000,
      });
    } finally {
      await closeSession(sender);
      await closeSession(recipient);
    }
  });
});
