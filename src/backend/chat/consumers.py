from channels.generic.websocket import AsyncJsonWebsocketConsumer

from room_manager import RoomManager
from errors import RoomError


ROOM_MANAGER = RoomManager()


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.client_id = self.channel_name
        self.room_key = None
        await self.accept()

    async def receive_json(self, content, **kwargs):
        message_type = content.get("type")
        if message_type == "join":
            await self._handle_join(content)
        elif message_type == "chat":
            await self._handle_chat(content)
        elif message_type == "signal":
            await self._handle_signal(content)
        elif message_type == "handoff_prepare":
            await self._handle_handoff_prepare()
        else:
            await self._send_error(
                "unknown_message_type",
                "We did not understand that request.",
            )

    async def disconnect(self, code):
        if not self.room_key:
            return

        await self.channel_layer.group_discard(self._group_name(self.room_key), self.channel_name)
        result = ROOM_MANAGER.disconnect(self.client_id)
        if result.notice and result.remaining_client_id:
            await self.channel_layer.send(
                result.remaining_client_id,
                {"type": "force_close", "notice": result.notice.content},
            )

    async def force_close(self, event):
        await self.send_json({"type": "system", "content": event["notice"]})
        await self.close()

    async def chat_message(self, event):
        await self.send_json(
            {
                "type": "message",
                "room_key": event["room_key"],
                "sender_id": event["sender_id"],
                "content": event["content"],
                "created_at": event["created_at"],
            }
        )

    async def signal_message(self, event):
        await self.send_json(
            {
                "type": "signal",
                "sender_id": event["sender_id"],
                "payload": event["payload"],
            }
        )

    async def peer_ready(self, event):
        await self.send_json(
            {
                "type": "peer_ready",
                "sender_id": event["sender_id"],
            }
        )

    async def _handle_join(self, content):
        if self.room_key:
            await self._send_error("already_joined", "You are already connected.")
            return

        room_key = (content.get("room_key") or "").strip()
        handoff_token = content.get("handoff_token")
        try:
            notice = ROOM_MANAGER.join_room(room_key, self.client_id, handoff_token=handoff_token)
        except RoomError as exc:
            await self._send_error(exc.code, exc.detail)
            return

        self.room_key = room_key
        await self.channel_layer.group_add(self._group_name(room_key), self.channel_name)
        room = ROOM_MANAGER.get_room(room_key)
        room_size = len(room.clients) if room else 0
        await self.send_json(
            {
                "type": "system",
                "content": notice.content,
                "room_key": room_key,
                "client_id": self.client_id,
                "room_size": room_size,
            }
        )
        if room_size == 2:
            await self.channel_layer.group_send(
                self._group_name(room_key),
                {
                    "type": "peer_ready",
                    "sender_id": self.client_id,
                },
            )

    async def _handle_handoff_prepare(self):
        try:
            token = ROOM_MANAGER.prepare_handoff(self.client_id)
        except RoomError as exc:
            await self._send_error(exc.code, exc.detail)
            return
        await self.send_json({"type": "handoff_ready", "token": token})

    async def _handle_chat(self, content):
        if not self.room_key:
            await self._send_error("not_connected", "Join a room before sending a message.")
            return

        message_text = content.get("content")
        try:
            message = ROOM_MANAGER.send_message(self.client_id, message_text)
        except RoomError as exc:
            await self._send_error(exc.code, exc.detail)
            return

        await self.channel_layer.group_send(
            self._group_name(self.room_key),
            {
                "type": "chat_message",
                "room_key": message.room_key,
                "sender_id": message.sender_id,
                "content": message.content,
                "created_at": message.created_at.isoformat(),
            },
        )

    async def _handle_signal(self, content):
        if not self.room_key:
            await self._send_error("not_connected", "Join a room before signaling.")
            return

        payload = content.get("payload")
        if payload is None:
            await self._send_error("invalid_signal", "Signal payload is missing.")
            return

        await self.channel_layer.group_send(
            self._group_name(self.room_key),
            {
                "type": "signal_message",
                "sender_id": self.client_id,
                "payload": payload,
            },
        )

    async def _send_error(self, code, detail):
        await self.send_json({"type": "error", "code": code, "detail": detail})

    @staticmethod
    def _group_name(room_key):
        return f"room_{room_key}"
