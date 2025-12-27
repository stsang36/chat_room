import unittest

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "backend"))

from errors import RoomError
from room_manager import RoomManager


class RoomManagerTests(unittest.TestCase):
    def setUp(self):
        self.manager = RoomManager()

    def test_join_requires_room_key(self):
        with self.assertRaises(RoomError) as context:
            self.manager.join_room("", "client-a")
        self.assertEqual(context.exception.code, "room_key_required")

    def test_join_and_send_message_turns(self):
        self.manager.join_room("orchid-1", "client-a")
        self.manager.join_room("orchid-1", "client-b")

        message = self.manager.send_message("client-a", "Hi there! 👋")
        self.assertEqual(message.sender_id, "client-a")

        follow_up = self.manager.send_message("client-a", "Double send")
        self.assertEqual(follow_up.sender_id, "client-a")

        response = self.manager.send_message("client-b", "Hello back!")
        self.assertEqual(response.sender_id, "client-b")

    def test_disconnect_closes_room(self):
        self.manager.join_room("orchid-2", "client-a")
        self.manager.join_room("orchid-2", "client-b")

        result = self.manager.disconnect("client-a")
        self.assertIsNotNone(result.notice)
        self.assertEqual(
            result.notice.content,
            "The other participant disconnected. The room is now closed.",
        )

        with self.assertRaises(RoomError):
            self.manager.send_message("client-b", "Are you there?")


if __name__ == "__main__":
    unittest.main()
