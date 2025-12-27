from dataclasses import dataclass, field
from datetime import datetime
from typing import Dict, Optional, Set
from uuid import uuid4

from errors import RoomError
from messages import ChatMessage, SystemNotice


@dataclass
class Room:
    key: str
    clients: Set[str] = field(default_factory=set)
    created_at: datetime = field(default_factory=datetime.utcnow)
    turn_client_id: Optional[str] = None


@dataclass(frozen=True)
class DisconnectResult:
    notice: Optional[SystemNotice]
    remaining_client_id: Optional[str]


class RoomManager:
    def __init__(self, max_clients_per_room=2):
        self._rooms: Dict[str, Room] = {}
        self._client_to_room: Dict[str, str] = {}
        self._max_clients = max_clients_per_room
        self._handoff_tokens: Dict[str, str] = {}
        self._handoff_clients: Set[str] = set()
        self._pending_handoff_by_room: Dict[str, str] = {}

    def join_room(
        self,
        room_key: str,
        client_id: str,
        handoff_token: Optional[str] = None,
    ) -> SystemNotice:
        if not room_key:
            raise RoomError("room_key_required", "Please enter the room key to join.")
        if client_id in self._client_to_room:
            raise RoomError("already_in_room", "You are already in a room.")

        room = self._rooms.get(room_key)
        if room is None:
            room = Room(key=room_key)
            self._rooms[room_key] = room

        if handoff_token:
            old_client_id = self._handoff_tokens.get(handoff_token)
            if not old_client_id:
                raise RoomError("invalid_handoff", "That handoff request expired. Try again.")
            old_room_key = self._client_to_room.get(old_client_id)
            if old_room_key != room_key or old_client_id not in room.clients:
                raise RoomError("invalid_handoff", "That handoff request expired. Try again.")
            room.clients.discard(old_client_id)
            self._client_to_room.pop(old_client_id, None)
            self._handoff_clients.discard(old_client_id)
            self._handoff_tokens.pop(handoff_token, None)
            if self._pending_handoff_by_room.get(room_key) == old_client_id:
                self._pending_handoff_by_room.pop(room_key, None)
            room.clients.add(client_id)
            self._client_to_room[client_id] = room_key
            return SystemNotice(
                room_key=room.key,
                content="You moved your chat to a new window.",
                created_at=datetime.utcnow(),
            )

        if len(room.clients) >= self._max_clients:
            pending_client = self._pending_handoff_by_room.get(room_key)
            if pending_client and pending_client in room.clients:
                room.clients.discard(pending_client)
                self._client_to_room.pop(pending_client, None)
                self._handoff_clients.discard(pending_client)
                self._pending_handoff_by_room.pop(room_key, None)
                room.clients.add(client_id)
                self._client_to_room[client_id] = room_key
                return SystemNotice(
                    room_key=room.key,
                    content="You moved your chat to a new window.",
                    created_at=datetime.utcnow(),
                )
            raise RoomError("room_full", "This room is full. Try a different key.")

        room.clients.add(client_id)
        self._client_to_room[client_id] = room_key

        if room.turn_client_id is None:
            room.turn_client_id = client_id

        if len(room.clients) == 1:
            notice = "You joined the room. Waiting for someone else to join."
        else:
            notice = "You joined the room. Say hello!"
        return SystemNotice(room_key=room.key, content=notice, created_at=datetime.utcnow())

    def prepare_handoff(self, client_id: str) -> str:
        room_key = self._client_to_room.get(client_id)
        if not room_key:
            raise RoomError("not_in_room", "Join a room before popping out.")
        token = uuid4().hex
        self._handoff_tokens[token] = client_id
        self._handoff_clients.add(client_id)
        self._pending_handoff_by_room[room_key] = client_id
        return token

    def disconnect(self, client_id: str) -> DisconnectResult:
        room_key = self._client_to_room.pop(client_id, None)
        if room_key is None:
            return DisconnectResult(notice=None, remaining_client_id=None)

        room = self._rooms.get(room_key)
        if room is None:
            return DisconnectResult(notice=None, remaining_client_id=None)

        room.clients.discard(client_id)
        if client_id in self._handoff_clients:
            self._handoff_clients.discard(client_id)
            expired_tokens = [
                token for token, stored_id in self._handoff_tokens.items() if stored_id == client_id
            ]
            for token in expired_tokens:
                self._handoff_tokens.pop(token, None)
            if self._pending_handoff_by_room.get(room_key) == client_id:
                self._pending_handoff_by_room.pop(room_key, None)
            if not room.clients:
                self._rooms.pop(room_key, None)
            return DisconnectResult(notice=None, remaining_client_id=None)

        if not room.clients:
            self._rooms.pop(room_key, None)
            return DisconnectResult(notice=None, remaining_client_id=None)

        remaining_client_id = next(iter(room.clients))
        self._rooms.pop(room_key, None)
        self._client_to_room.pop(remaining_client_id, None)
        return DisconnectResult(
            notice=SystemNotice(
                room_key=room_key,
                content="The other participant disconnected. The room is now closed.",
                created_at=datetime.utcnow(),
            ),
            remaining_client_id=remaining_client_id,
        )

    def send_message(self, client_id: str, content) -> ChatMessage:
        room_key = self._client_to_room.get(client_id)
        if room_key is None:
            raise RoomError("not_in_room", "Join a room before sending a message.")

        room = self._rooms.get(room_key)
        if room is None:
            raise RoomError("room_closed", "That room has been closed. Join again.")

        if isinstance(content, str):
            if not content.strip():
                raise RoomError(
                    "empty_message",
                    "Please enter a message before sending.",
                )
        elif not isinstance(content, dict):
            raise RoomError("empty_message", "Please enter a message before sending.")

        message = ChatMessage(
            room_key=room_key,
            sender_id=client_id,
            content=content,
            created_at=datetime.utcnow(),
        )
        return message

    def get_room(self, room_key: str) -> Optional[Room]:
        return self._rooms.get(room_key)

    def get_room_key_for_client(self, client_id: str) -> Optional[str]:
        return self._client_to_room.get(client_id)
