# chat_room

This is a lite chat room project running on the browser.
While being fast, it is also stunning and visually pleasing to look as any modern website.

#Requirements:

In this project you will need to meet the follwing requirements:

User:

- Be able to send a message using unicode and other languages and Emoji support.
- Recieve and send message quickly without no delay
- Once a user is disconnected the other user will be too.
- To join a room, you should give the key of the room.
- Let the user know in friendly language, easy to understand if a problem has occured and how to solve them.

System:
- Responsible with resouce handling, every one gets an equal turn in the server.
- Response between two clients send and recieve at best should be instant.
- A chat room will be closed if either side is disconnected.
- 


Coding Instructions:
You are to make a beautiful and modern and sleek and user-friendly chat messaging app.

- You should make the codebase easy to understand and do not make it overly complex.
- You should not have a very long file
- It is better to split up code into other files.
- Prioritize cohesion and decoupling, this project will be adapted on more and more code.
- Use classes, and good programming practices.
- 

Tech Stack:
Frontend: React, HTML/CSS, JS
Backend: Django, Python

You may wish to add more.

# Development

- Install backend deps: `pip install django channels daphne`
- Run backend: `python src/backend/manage.py runserver`
- WebSocket endpoint: `ws://localhost:8000/ws/chat/`
- Optional: set `window.CHAT_WS_URL` in `src/frontend/index.html` if the backend runs elsewhere.
- Run tests: `python -m unittest discover -s tests`
