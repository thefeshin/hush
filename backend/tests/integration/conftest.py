import asyncio
import json
import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib import error as urllib_error
from urllib import request as urllib_request
from uuid import UUID, uuid4

import asyncpg
import pytest_asyncio
from jose import jwt
import websockets


BASE_HTTP_URL = os.getenv("INTEGRATION_BASE_URL", "http://127.0.0.1:8000")
BASE_WS_URL = os.getenv("INTEGRATION_WS_URL", "ws://127.0.0.1:8000/ws")
DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql://hush:hush@127.0.0.1:5432/hush_ci"
)
JWT_SECRET = os.getenv(
    "INTEGRATION_JWT_SECRET", os.getenv("JWT_SECRET", "ci-jwt-secret")
)
JWT_ALGORITHM = os.getenv("INTEGRATION_JWT_ALGORITHM", "HS256")


@dataclass(frozen=True)
class UserRecord:
    id: UUID
    username: str


class LiveIntegrationHarness:
    def __init__(self, db_pool: asyncpg.Pool):
        self._db_pool = db_pool

    def create_access_token(self, user: UserRecord) -> str:
        now = datetime.now(timezone.utc)
        payload = {
            "sub": str(user.id),
            "username": user.username,
            "type": "access",
            "iat": now,
            "exp": now + timedelta(minutes=30),
        }
        return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

    def auth_cookie(self, user: UserRecord) -> str:
        return f"access_token={self.create_access_token(user)}"

    async def create_user(self, username: str | None = None) -> UserRecord:
        normalized_username = (username or f"user_{uuid4().hex[:12]}").lower()
        async with self._db_pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                INSERT INTO users (username, password_hash)
                VALUES ($1, $2)
                RETURNING id, username
                """,
                normalized_username,
                "integration-password-hash",
            )

        return UserRecord(id=row["id"], username=row["username"])

    async def create_direct_conversation(
        self,
        participant_ids: list[UUID],
        conversation_id: UUID | None = None,
    ) -> UUID:
        if len(participant_ids) < 2:
            raise ValueError("direct conversation requires at least two participants")

        convo_id = conversation_id or uuid4()

        async with self._db_pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO conversations (id, kind) VALUES ($1, 'direct') ON CONFLICT DO NOTHING",
                    convo_id,
                )
                for participant_id in participant_ids:
                    await conn.execute(
                        """
                        INSERT INTO conversation_participants (conversation_id, user_id)
                        VALUES ($1, $2)
                        ON CONFLICT DO NOTHING
                        """,
                        convo_id,
                        participant_id,
                    )

        return convo_id

    async def create_group_conversation(
        self,
        *,
        owner_id: UUID,
        member_ids: list[UUID],
        key_epoch: int = 1,
        name: str = "Integration Group",
    ) -> UUID:
        if key_epoch < 1:
            raise ValueError("key_epoch must be >= 1")

        group_id = uuid4()
        ordered_members = [owner_id] + [
            member_id for member_id in member_ids if member_id != owner_id
        ]

        async with self._db_pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO conversations (id, kind, group_name)
                    VALUES ($1, 'group', $2)
                    """,
                    group_id,
                    name,
                )
                await conn.execute(
                    """
                    INSERT INTO groups (id, created_by, key_epoch)
                    VALUES ($1, $2, $3)
                    """,
                    group_id,
                    owner_id,
                    key_epoch,
                )

                for member_id in ordered_members:
                    role = "owner" if member_id == owner_id else "member"
                    await conn.execute(
                        """
                        INSERT INTO conversation_participants (conversation_id, user_id)
                        VALUES ($1, $2)
                        ON CONFLICT DO NOTHING
                        """,
                        group_id,
                        member_id,
                    )
                    await conn.execute(
                        """
                        INSERT INTO group_members (group_id, user_id, role)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (group_id, user_id)
                        DO UPDATE SET role = EXCLUDED.role, removed_at = NULL
                        """,
                        group_id,
                        member_id,
                        role,
                    )

        return group_id

    async def ws_connect(self, user: UserRecord):
        return await websockets.connect(
            BASE_WS_URL,
            extra_headers={"Cookie": self.auth_cookie(user)},
            open_timeout=10,
            close_timeout=2,
        )

    async def ws_send_json(self, websocket, payload: dict[str, Any]) -> None:
        await websocket.send(json.dumps(payload))

    async def ws_recv_until(
        self,
        websocket,
        predicate: Callable[[dict[str, Any]], bool],
        *,
        timeout: float = 5.0,
    ) -> dict[str, Any]:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        seen: list[dict[str, Any]] = []

        while True:
            remaining = deadline - loop.time()
            if remaining <= 0:
                raise asyncio.TimeoutError(
                    f"Timed out waiting for websocket event. Seen events: {seen!r}"
                )

            raw = await asyncio.wait_for(websocket.recv(), timeout=remaining)
            message = json.loads(raw)
            if predicate(message):
                return message

            seen.append(message)

    async def ws_expect_type(
        self, websocket, event_type: str, *, timeout: float = 5.0
    ) -> dict[str, Any]:
        return await self.ws_recv_until(
            websocket,
            lambda message: message.get("type") == event_type,
            timeout=timeout,
        )

    async def request_json(
        self,
        method: str,
        path: str,
        *,
        payload: dict[str, Any] | None = None,
        user: UserRecord | None = None,
    ) -> tuple[int, Any]:
        cookie = self.auth_cookie(user) if user else None
        return await asyncio.to_thread(
            self._request_json_sync,
            method.upper(),
            path,
            payload,
            cookie,
        )

    @staticmethod
    def _request_json_sync(
        method: str,
        path: str,
        payload: dict[str, Any] | None,
        cookie: str | None,
    ) -> tuple[int, Any]:
        normalized_path = path if path.startswith("/") else f"/{path}"
        url = f"{BASE_HTTP_URL.rstrip('/')}{normalized_path}"
        body = json.dumps(payload).encode("utf-8") if payload is not None else None

        headers = {"Accept": "application/json"}
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if cookie:
            headers["Cookie"] = cookie

        request = urllib_request.Request(
            url,
            data=body,
            headers=headers,
            method=method,
        )

        def parse_response_bytes(raw_bytes: bytes) -> Any:
            if not raw_bytes:
                return None
            decoded = raw_bytes.decode("utf-8")
            try:
                return json.loads(decoded)
            except json.JSONDecodeError:
                return decoded

        try:
            with urllib_request.urlopen(request, timeout=10) as response:
                return response.status, parse_response_bytes(response.read())
        except urllib_error.HTTPError as exc:
            return exc.code, parse_response_bytes(exc.read())

    async def fetch_message_row(self, message_id: UUID):
        async with self._db_pool.acquire() as conn:
            return await conn.fetchrow(
                """
                SELECT id, sender_id, conversation_id, sender_delete_after_seen_at
                FROM messages
                WHERE id = $1
                """,
                message_id,
            )

    async def fetch_message_user_state(self, message_id: UUID, user_id: UUID):
        async with self._db_pool.acquire() as conn:
            return await conn.fetchrow(
                """
                SELECT seen_at, delete_after_seen_at, deleted_at
                FROM message_user_state
                WHERE message_id = $1 AND user_id = $2
                """,
                message_id,
                user_id,
            )

    async def get_group_epoch(self, group_id: UUID) -> int:
        async with self._db_pool.acquire() as conn:
            epoch = await conn.fetchval(
                "SELECT key_epoch FROM groups WHERE id = $1",
                group_id,
            )
        if epoch is None:
            raise RuntimeError("Group not found")
        return int(epoch)

    async def count_messages_for_conversation(self, conversation_id: UUID) -> int:
        async with self._db_pool.acquire() as conn:
            count = await conn.fetchval(
                "SELECT COUNT(*) FROM messages WHERE conversation_id = $1",
                conversation_id,
            )
        return int(count)


@pytest_asyncio.fixture(scope="session")
async def db_pool() -> asyncpg.Pool:
    pool = await asyncpg.create_pool(
        DATABASE_URL,
        min_size=1,
        max_size=5,
    )
    try:
        yield pool
    finally:
        await pool.close()


@pytest_asyncio.fixture(autouse=True)
async def reset_database_state(db_pool: asyncpg.Pool):
    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            TRUNCATE TABLE
                message_user_state,
                messages,
                group_key_envelopes,
                group_members,
                groups,
                conversation_participants,
                conversations,
                refresh_tokens,
                users,
                auth_failures,
                blocked_ips
            RESTART IDENTITY CASCADE
            """
        )

    yield


@pytest_asyncio.fixture
async def live_harness(db_pool: asyncpg.Pool) -> LiveIntegrationHarness:
    return LiveIntegrationHarness(db_pool)
