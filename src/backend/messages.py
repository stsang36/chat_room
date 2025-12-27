from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class ChatMessage:
    room_key: str
    sender_id: str
    content: str
    created_at: datetime


@dataclass(frozen=True)
class SystemNotice:
    room_key: str
    content: str
    created_at: datetime

