import asyncio
import base64
from uuid import UUID, uuid4

import pytest


CIPHERTEXT_B64 = base64.b64encode(b"integration-message").decode("ascii")
IV_B64 = base64.b64encode(b"0123456789ab").decode("ascii")


@pytest.mark.integration
@pytest.mark.smoke
@pytest.mark.asyncio
async def test_ws_subscribe_user_reconnect_restores_subscriptions(live_harness):
    alice = await live_harness.create_user("smoke_alice")
    bob = await live_harness.create_user("smoke_bob")

    await live_harness.create_direct_conversation([alice.id, bob.id])

    socket = await live_harness.ws_connect(alice)
    try:
        await live_harness.ws_send_json(socket, {"type": "subscribe_user"})
        subscribed = await live_harness.ws_expect_type(socket, "user_subscribed")
        assert subscribed["conversation_count"] == 1
    finally:
        await socket.close()

    reconnect_socket = await live_harness.ws_connect(alice)
    try:
        await live_harness.ws_send_json(reconnect_socket, {"type": "subscribe_user"})
        reconnected = await live_harness.ws_expect_type(
            reconnect_socket, "user_subscribed"
        )
        assert reconnected["conversation_count"] == 1
    finally:
        await reconnect_socket.close()


@pytest.mark.integration
@pytest.mark.smoke
@pytest.mark.asyncio
async def test_group_stale_epoch_message_is_rejected(live_harness):
    owner = await live_harness.create_user("smoke_group_owner")
    member = await live_harness.create_user("smoke_group_member")

    group_id = await live_harness.create_group_conversation(
        owner_id=owner.id,
        member_ids=[member.id],
        key_epoch=2,
        name="Smoke Group",
    )

    socket = await live_harness.ws_connect(owner)
    try:
        await live_harness.ws_send_json(
            socket,
            {
                "type": "message",
                "conversation_id": str(group_id),
                "group_epoch": 1,
                "ciphertext": CIPHERTEXT_B64,
                "iv": IV_B64,
            },
        )
        error = await live_harness.ws_expect_type(socket, "error")
        assert error["code"] == "stale_group_epoch"
    finally:
        await socket.close()


@pytest.mark.integration
@pytest.mark.smoke
@pytest.mark.asyncio
async def test_first_message_reaches_recipient_without_pre_subscription(live_harness):
    sender = await live_harness.create_user("smoke_sender")
    recipient = await live_harness.create_user("smoke_recipient")

    sender_socket = await live_harness.ws_connect(sender)
    recipient_socket = await live_harness.ws_connect(recipient)

    conversation_id = str(uuid4())

    try:
        await live_harness.ws_send_json(recipient_socket, {"type": "subscribe_user"})
        user_subscribed = await live_harness.ws_expect_type(
            recipient_socket, "user_subscribed"
        )
        assert user_subscribed["conversation_count"] == 0

        await live_harness.ws_send_json(
            sender_socket,
            {
                "type": "message",
                "conversation_id": conversation_id,
                "recipient_id": str(recipient.id),
                "client_message_id": "smoke-first-message",
                "ciphertext": CIPHERTEXT_B64,
                "iv": IV_B64,
            },
        )

        sender_ack = await live_harness.ws_expect_type(sender_socket, "message_sent")
        assert sender_ack["conversation_id"] == conversation_id

        recipient_message = await live_harness.ws_expect_type(
            recipient_socket, "message"
        )
        assert recipient_message["conversation_id"] == conversation_id

        with pytest.raises(asyncio.TimeoutError):
            await live_harness.ws_expect_type(
                recipient_socket,
                "message",
                timeout=0.35,
            )
    finally:
        await sender_socket.close()
        await recipient_socket.close()


@pytest.mark.integration
@pytest.mark.smoke
@pytest.mark.asyncio
async def test_rest_send_delivers_realtime_message_to_connected_recipient(live_harness):
    sender = await live_harness.create_user("smoke_rest_sender")
    recipient = await live_harness.create_user("smoke_rest_recipient")

    recipient_socket = await live_harness.ws_connect(recipient)
    try:
        await live_harness.ws_send_json(recipient_socket, {"type": "subscribe_user"})
        initial = await live_harness.ws_expect_type(recipient_socket, "user_subscribed")
        assert initial["conversation_count"] == 0

        conversation_id = uuid4()
        status_code, response_body = await live_harness.request_json(
            "POST",
            "/api/messages",
            payload={
                "conversation_id": str(conversation_id),
                "recipient_id": str(recipient.id),
                "ciphertext": CIPHERTEXT_B64,
                "iv": IV_B64,
            },
            user=sender,
        )

        assert status_code == 201
        assert response_body["conversation_id"] == str(conversation_id)

        incoming = await live_harness.ws_expect_type(recipient_socket, "message")
        assert incoming["id"] == response_body["id"]
        assert incoming["conversation_id"] == str(conversation_id)
    finally:
        await recipient_socket.close()
