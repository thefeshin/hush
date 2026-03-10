# Decentralization Research: Matrix, Synapse, Element X vs. Hush

## Overview

This document explores how the Matrix protocol, the Synapse reference server, and the Element X messenger achieve decentralization through federation. It then compares this to the current architecture of Hush and outlines the extensive changes required to transition Hush from a centralized encrypted relay into a decentralized, federated network.

## 1. Matrix, Synapse, and Element X Architecture

### 1.1 Matrix Protocol & Federation
Matrix is an open standard for interoperable, decentralized, real-time communication. Its core architectural principle is **federation**:
* **Homeservers:** Users do not register on a central server. Instead, they register on a "homeserver" (e.g., `matrix.org`, `mozilla.org`, or a self-hosted instance).
* **Rooms over Servers:** A conversation (room) in Matrix is not hosted on a single server. Instead, it is replicated across all homeservers that have users participating in that room.
* **Server-to-Server (S2S) Federation API:** When a user sends a message, their homeserver appends it to its local copy of the room's history, then pushes the event to all other participating homeservers via HTTPS JSON requests.

### 1.2 The Room DAG (Directed Acyclic Graph)
Because there is no central server coordinating a room, Matrix uses a **Directed Acyclic Graph (DAG)** to model conversation history and resolve conflicts:
* **Event Graph:** Every message (event) points to the IDs of previous events it knows about. If two users on different servers send a message at the same time, the graph branches. The next message to arrive will point to both branches, merging them.
* **State Resolution:** Matrix defines complex algorithms (State Resolution v2) to determine the "true" state of a room (e.g., who is a member, what the room name is) when servers temporarily disagree due to network partitions or concurrent actions.

### 1.3 End-to-End Encryption (Olm and Megolm)
Matrix standardizes E2EE primarily using the Double Ratchet algorithm (similar to Signal).
* **Identity and Device Keys:** Users upload public identity and device keys to their homeserver. When User A wants to message User B, User A's client queries User B's homeserver (via User A's homeserver) for User B's public keys.
* **Olm (1-to-1):** Used to establish secure 1-to-1 channels between specific devices.
* **Megolm (Group):** Used for room encryption. A sender generates a symmetric "session key" and encrypts it individually for every device in the room using their 1-to-1 Olm channels. The sender then encrypts the actual room message once with the Megolm session key.
* **Cross-Signing:** To prevent man-in-the-middle attacks by malicious homeservers, users can verify each other's devices (or their own new devices) using cross-signing keys.

### 1.4 Synapse and Element X
* **Synapse:** The original and most widely deployed Matrix homeserver, written in Python/Twisted. It implements the Client-Server API (for clients like Element) and the Server-Server API (for federation).
* **Element X:** The next-generation Matrix client built on the `matrix-rust-sdk`. It heavily utilizes a feature called **Sliding Sync (MSC3575)** to provide instant login and sync times, resolving long-standing performance issues in older clients dealing with heavily federated, large rooms.

---

## 2. Current Hush Architecture

Hush is currently a **centralized, zero-knowledge relay**:
* **Single Authority:** There is one Postgres database and one FastAPI backend.
* **Simple State:** Conversations (`conversations`, `conversation_participants`) and Messages (`messages`) are stored linearly in relational tables. There are no branches or conflict resolution mechanisms.
* **Blind Relay Encryption:** Clients handle encryption (Argon2id + HKDF + AES-GCM) entirely out-of-band of the server. The server receives a base64 `ciphertext` and `iv` and blindly stores/forwards them.
* **Realtime:** Achieved via simple WebSockets. The server acts as a central pub/sub hub.

---

## 3. Path to Decentralization: What Needs to Change in Hush

To make Hush decentralized (federated like Matrix), massive architectural shifts are required. The server can no longer be a dumb relay; it must become a participant in a distributed consensus network.

### 3.1 Identity and Discovery
* **Current:** Users are uniquely identified by a UUID and a `username` string local to the single server.
* **Required Change:** Users must be identified by a URI that includes their homeserver (e.g., `@alice:hush1.example.com`).
* **Server Discovery:** Hush instances must implement a mechanism (like `.well-known` or SRV records) to discover the IP/domain of other Hush servers given a user's ID.

### 3.2 Server-to-Server Federation Protocol
* **Current:** Only a Client-Server REST/WebSocket API exists.
* **Required Change:** A robust S2S HTTP API must be built. When Alice on `Server A` messages Bob on `Server B`, `Server A` must cryptographically sign the event, resolve `Server B`'s address, and push the event over TLS to `Server B`.
* **Server Authentication:** Servers must hold keypairs to sign their federation traffic. Other servers must fetch public keys to verify inbound federation requests to prevent spoofing.

### 3.3 Data Structure & Conflict Resolution (The DAG)
* **Current:** Linear SQL tables with simple chronological `created_at` sorting.
* **Required Change:** Hush must abandon strict chronological ordering for a **DAG model**.
    * Database tables must store "previous event" IDs.
    * The backend must implement a state resolution algorithm to handle merge conflicts (e.g., if two admins kick each other simultaneously during a network split, who wins?).
    * Servers must be able to request missing historical events from other servers to fill gaps in their DAG.

### 3.4 Key Distribution & E2EE Changes
* **Current:** Hush servers know nothing about cryptographic keys. Key exchange happens out-of-band or via a heavily restricted manual channel between clients.
* **Required Change:** For seamless federation, the server *must* facilitate public key distribution.
    * Hush backends need endpoints to allow clients to upload public keys.
    * Hush backends must be able to request public keys from *other* federated servers on behalf of their local clients.
    * This introduces complexity: How do clients verify that a foreign server isn't lying about its users' public keys? Hush would need to implement cross-signing or a manual verification UI similar to Matrix.

### 3.5 Conversation/Room State Replication
* **Current:** Creating a group simply inserts rows into `conversation_participants`.
* **Required Change:** Creating a group involving remote users means the group state must be replicated to remote servers.
    * A "join ritual" protocol is needed. `Server B` must request to join a conversation hosted by `Server A`, and `Server A` must provide the entire cryptographic history and DAG state of the room.
    * "Leaves" and "Bans" must be broadcasted and verified by all participating servers.

## Conclusion
Decentralizing Hush using a federation model like Matrix is not a simple feature addition; it is a fundamental rewrite of the backend architecture. It shifts the project from a lightweight, centralized zero-knowledge relay into a complex distributed system requiring cryptographic event signing, DAG-based state resolution, and public key infrastructure.
