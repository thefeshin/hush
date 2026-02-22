import base64
from uuid import UUID

import pytest


CIPHERTEXT_B64 = base64.b64encode(b"full-integration-message").decode("ascii")
IV_B64 = base64.b64encode(b"ABCDEFGHIJKL").decode("ascii")


@pytest.mark.integration
@pytest.mark.asyncio
async def test_message_seen_is_idempotent_for_duplicate_events(live_harness):
    sender = await live_harness.create_user("full_seen_sender")
    recipient = await live_harness.create_user("full_seen_recipient")

    conversation_id = await live_harness.create_direct_conversation(
        [sender.id, recipient.id]
    )

    sender_socket = await live_harness.ws_connect(sender)
    recipient_socket = await live_harness.ws_connect(recipient)

    try:
        await live_harness.ws_send_json(
            sender_socket,
            {"type": "subscribe", "conversation_id": str(conversation_id)},
        )
        await live_harness.ws_expect_type(sender_socket, "subscribed")

        await live_harness.ws_send_json(
            recipient_socket,
            {"type": "subscribe", "conversation_id": str(conversation_id)},
        )
        await live_harness.ws_expect_type(recipient_socket, "subscribed")

        await live_harness.ws_send_json(
            sender_socket,
            {
                "type": "message",
                "conversation_id": str(conversation_id),
                "recipient_id": str(recipient.id),
                "client_message_id": "full-idempotent-seen",
                "expires_after_seen_sec": 15,
                "ciphertext": CIPHERTEXT_B64,
                "iv": IV_B64,
            },
        )
        send_ack = await live_harness.ws_expect_type(sender_socket, "message_sent")
        message_id = UUID(send_ack["id"])

        await live_harness.ws_send_json(
            recipient_socket,
            {
                "type": "message_seen",
                "conversation_id": str(conversation_id),
                "message_id": str(message_id),
            },
        )
        first_seen = await live_harness.ws_expect_type(sender_socket, "message_seen")

        await live_harness.ws_send_json(
            recipient_socket,
            {
                "type": "message_seen",
                "conversation_id": str(conversation_id),
                "message_id": str(message_id),
            },
        )
        second_seen = await live_harness.ws_expect_type(sender_socket, "message_seen")

        assert first_seen["message_id"] == second_seen["message_id"]
        assert first_seen["seen_at"] == second_seen["seen_at"]
        assert first_seen["seen_count"] == 1
        assert first_seen["total_recipients"] == 1
        assert first_seen["all_recipients_seen"] is True

        message_state = await live_harness.fetch_message_user_state(
            message_id, recipient.id
        )
        assert message_state is not None
        assert message_state["seen_at"] is not None
        assert message_state["delete_after_seen_at"] is not None

        message_row = await live_harness.fetch_message_row(message_id)
        assert message_row is not None
        assert message_row["sender_delete_after_seen_at"] is not None
    finally:
        await sender_socket.close()
        await recipient_socket.close()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_removed_group_member_cannot_send_after_membership_revocation(
    live_harness,
):
    owner = await live_harness.create_user("full_group_owner")
    member = await live_harness.create_user("full_group_member")

    group_id = await live_harness.create_group_conversation(
        owner_id=owner.id,
        member_ids=[member.id],
        key_epoch=1,
        name="Full Group",
    )

    status_code, _payload = await live_harness.request_json(
        "DELETE",
        f"/api/groups/{group_id}/members/{member.id}",
        user=owner,
    )
    assert status_code == 200

    member_socket = await live_harness.ws_connect(member)
    try:
        latest_epoch = await live_harness.get_group_epoch(group_id)

        await live_harness.ws_send_json(
            member_socket,
            {
                "type": "message",
                "conversation_id": str(group_id),
                "group_epoch": latest_epoch,
                "ciphertext": CIPHERTEXT_B64,
                "iv": IV_B64,
            },
        )

        error = await live_harness.ws_expect_type(member_socket, "error")
        assert error["code"] in {"forbidden", "conversation_not_found"}

        persisted_count = await live_harness.count_messages_for_conversation(group_id)
        assert persisted_count == 0
    finally:
        await member_socket.close()
