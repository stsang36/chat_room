const { useMemo, useRef, useState } = React;

const DEFAULT_WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.hostname}:8000/ws/chat/`;
const WS_URL = window.CHAT_WS_URL || DEFAULT_WS_URL;
const AES_TAG = "chat-room-aes-gcm";
const AES_ITERATIONS = 120000;

function App() {
  const [roomKey, setRoomKey] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [isJoined, setIsJoined] = useState(false);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([
    {
      id: 1,
      author: "System",
      content: "Welcome! Use a room key to start chatting.",
      tone: "system",
    },
  ]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("idle");
  const [pendingJoin, setPendingJoin] = useState(false);
  const [clientId, setClientId] = useState(null);
  const [incomingNotice, setIncomingNotice] = useState("");
  const [joinNotice, setJoinNotice] = useState("");
  const [isPopup, setIsPopup] = useState(false);
  const [popupLock, setPopupLock] = useState(false);
  const [fileTransfers, setFileTransfers] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [pendingHandoff, setPendingHandoff] = useState("");
  const wsRef = useRef(null);
  const isJoinedRef = useRef(isJoined);
  const pendingJoinRef = useRef(pendingJoin);
  const roomKeyRef = useRef(roomKey);
  const clientIdRef = useRef(clientId);
  const cryptoReadyRef = useRef(false);
  const noticeTimerRef = useRef(null);
  const joinNoticeTimerRef = useRef(null);
  const peerRef = useRef(null);
  const dataChannelRef = useRef(null);
  const pendingIceRef = useRef([]);
  const incomingFileRef = useRef(null);
  const chatBodyRef = useRef(null);
  const autoScrollRef = useRef(true);
  const popupRef = useRef(null);
  const popupTimerRef = useRef(null);
  const handoffRoomRef = useRef("");
  const popoutTimeoutRef = useRef(null);
  const pendingHandoffRef = useRef("");
  const popoutUrlRef = useRef("");
  const returnAckRef = useRef(null);
  const postOrigin = location.origin === "null" ? "*" : location.origin;
  const baseUrl = (() => {
    if (location.origin === "null") {
      return location.href.split("?")[0];
    }
    if (location.pathname.endsWith("/")) {
      return `${location.origin}${location.pathname}index.html`;
    }
    return `${location.origin}${location.pathname}`;
  })();

  const quickHints = useMemo(
    () => [
      "Room keys can be shared with someone you trust.",
      "Emoji and any language are supported.",
      "If your partner disconnects, the room closes automatically.",
    ],
    []
  );

  const appendNotice = (text) => {
    setIncomingNotice(text);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setIncomingNotice("");
    }, 3000);
  };

  const appendJoinNotice = (text) => {
    setJoinNotice(text);
    if (joinNoticeTimerRef.current) {
      clearTimeout(joinNoticeTimerRef.current);
    }
    joinNoticeTimerRef.current = setTimeout(() => {
      setJoinNotice("");
    }, 2500);
  };

  const appendMessage = (payload) => {
    setMessages((current) => [
      ...current,
      {
        id: Date.now() + Math.random(),
        ...payload,
      },
    ]);
  };

  const scrollToBottom = () => {
    const container = chatBodyRef.current;
    if (!container) {
      return;
    }
    container.scrollTop = container.scrollHeight;
  };

  const handleScroll = () => {
    const container = chatBodyRef.current;
    if (!container) {
      return;
    }
    const threshold = 18;
    const atBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight <=
      threshold;
    setIsAtBottom(atBottom);
    autoScrollRef.current = atBottom;
    if (atBottom) {
      setUnreadCount(0);
    }
  };

  const bufferToBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    bytes.forEach((value) => {
      binary += String.fromCharCode(value);
    });
    return btoa(binary);
  };

  const base64ToBuffer = (value) => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  };

  const deriveKey = async (salt) => {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(roomKeyRef.current),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations: AES_ITERATIONS,
        hash: "SHA-256",
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  };

  const encryptMessage = async (plainText) => {
    const encoder = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(salt);
    const cipherBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(plainText)
    );
    return {
      tag: AES_TAG,
      salt: bufferToBase64(salt),
      iv: bufferToBase64(iv),
      payload: bufferToBase64(cipherBuffer),
    };
  };

  const decryptMessage = async (payload) => {
    if (!payload || payload.tag !== AES_TAG) {
      throw new Error("Unsupported encrypted payload.");
    }
    const salt = new Uint8Array(base64ToBuffer(payload.salt));
    const iv = new Uint8Array(base64ToBuffer(payload.iv));
    const data = base64ToBuffer(payload.payload);
    const key = await deriveKey(salt);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      data
    );
    return new TextDecoder().decode(plainBuffer);
  };

  const closeSocket = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  };

  const closePeer = () => {
    if (dataChannelRef.current) {
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }
    if (peerRef.current) {
      peerRef.current.close();
      peerRef.current = null;
    }
    pendingIceRef.current = [];
    incomingFileRef.current = null;
  };

  const disconnectSession = () => {
    closeSocket();
    closePeer();
    setIsJoined(false);
    isJoinedRef.current = false;
    setStatus("idle");
    setUnreadCount(0);
    appendMessage({
      author: "System",
      content: "You disconnected. Join a room to start again.",
      tone: "system",
    });
  };

  const disconnectForHandoff = () => {
    closeSocket();
    closePeer();
    setIsJoined(false);
    isJoinedRef.current = false;
    setStatus("idle");
    setUnreadCount(0);
  };

  const requestHandoff = (mode) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError("Reconnect before popping out.");
      return;
    }
    setPendingHandoff(mode);
    wsRef.current.send(JSON.stringify({ type: "handoff_prepare" }));
  };

  const sendSignal = (payload) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    wsRef.current.send(JSON.stringify({ type: "signal", payload }));
  };

  const flushPendingIce = async (peerConnection) => {
    for (const candidate of pendingIceRef.current) {
      try {
        await peerConnection.addIceCandidate(candidate);
      } catch (error) {
        setError("We could not finalize the secure file channel.");
      }
    }
    pendingIceRef.current = [];
  };

  const setupDataChannel = (channel) => {
    channel.binaryType = "arraybuffer";
    channel.onopen = () => {
      appendNotice("Secure file channel is ready.");
    };
    channel.onmessage = (event) => {
      if (typeof event.data === "string") {
        try {
          const meta = JSON.parse(event.data);
          if (meta.type === "file-meta") {
            incomingFileRef.current = {
              name: meta.name,
              size: meta.size,
              mime: meta.mime,
              received: 0,
              chunks: [],
            };
          }
        } catch (error) {
          setError("We received a file we could not read.");
        }
        return;
      }

      const fileState = incomingFileRef.current;
      if (!fileState) {
        return;
      }
      fileState.chunks.push(event.data);
      fileState.received += event.data.byteLength;
      if (fileState.received >= fileState.size) {
        const blob = new Blob(fileState.chunks, { type: fileState.mime });
        const url = URL.createObjectURL(blob);
        setFileTransfers((current) => [
          ...current,
          {
            id: Date.now(),
            name: fileState.name,
            url,
          },
        ]);
        appendNotice(`File received: ${fileState.name}`);
        incomingFileRef.current = null;
      }
    };
  };

  const createPeer = () => {
    if (peerRef.current) {
      return peerRef.current;
    }
    const peer = new RTCPeerConnection();
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({ action: "ice", candidate: event.candidate });
      }
    };
    peer.ondatachannel = (event) => {
      dataChannelRef.current = event.channel;
      setupDataChannel(event.channel);
    };
    peerRef.current = peer;
    return peer;
  };

  const startOffer = async () => {
    const peer = createPeer();
    if (!dataChannelRef.current) {
      dataChannelRef.current = peer.createDataChannel("files");
      setupDataChannel(dataChannelRef.current);
    }
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    sendSignal({ action: "offer", sdp: peer.localDescription });
  };

  const handleSignal = async (payload) => {
    const peer = createPeer();
    if (payload.action === "offer") {
      await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      sendSignal({ action: "answer", sdp: peer.localDescription });
      await flushPendingIce(peer);
    } else if (payload.action === "answer") {
      await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      await flushPendingIce(peer);
    } else if (payload.action === "ice") {
      const candidate = new RTCIceCandidate(payload.candidate);
      if (peer.remoteDescription) {
        await peer.addIceCandidate(candidate);
      } else {
        pendingIceRef.current.push(candidate);
      }
    }
  };

  const connectSocket = (nextRoomKey, options = {}) => {
    closeSocket();
    closePeer();
    setStatus("connecting");
    setPendingJoin(true);
    pendingJoinRef.current = true;
    roomKeyRef.current = nextRoomKey;
    cryptoReadyRef.current = Boolean(roomKeyRef.current);
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      const payload = { type: "join", room_key: nextRoomKey };
      if (options.handoffToken) {
        payload.handoff_token = options.handoffToken;
      }
      ws.send(JSON.stringify(payload));
    });

    ws.addEventListener("message", async (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch (parseError) {
        setError("We received a response we could not read.");
        return;
      }

      if (payload.type === "system") {
        if (payload.client_id) {
          setClientId(payload.client_id);
          clientIdRef.current = payload.client_id;
        }
        if (pendingJoinRef.current && payload.room_key === roomKeyRef.current) {
          setIsJoined(true);
          isJoinedRef.current = true;
          setPendingJoin(false);
          pendingJoinRef.current = false;
          setStatus("connected");
        }
        if (payload.room_size === 2) {
          startOffer().catch(() => {
            setError("We could not start the file channel.");
          });
        }
        appendMessage({
          author: "System",
          content: payload.content,
          tone: "system",
        });
        if (isPopup && window.opener) {
          window.opener.postMessage({ type: "POPUP_ACTIVE" }, postOrigin);
        }
        if (returnAckRef.current) {
          returnAckRef.current.postMessage({ type: "POPUP_RETURN_ACK" }, postOrigin);
          returnAckRef.current = null;
        }
      } else if (payload.type === "message") {
        const isSelf = payload.sender_id === clientIdRef.current;
        let decrypted = "";
        try {
          decrypted = await decryptMessage(payload.content);
        } catch (decryptError) {
          setError("We could not decrypt a message. Check the room key.");
          return;
        }
        appendMessage({
          author: isSelf ? displayName || "You" : "Partner",
          content: decrypted,
          tone: isSelf ? "self" : "partner",
        });
        if (!isSelf) {
          appendNotice("New message arrived.");
          if (!autoScrollRef.current) {
            setUnreadCount((count) => count + 1);
          }
        }
      } else if (payload.type === "peer_ready") {
        if (payload.sender_id !== clientIdRef.current) {
          createPeer();
        }
      } else if (payload.type === "signal") {
        if (payload.sender_id === clientIdRef.current) {
          return;
        }
        handleSignal(payload.payload).catch(() => {
          setError("We could not complete the secure file channel.");
        });
      } else if (payload.type === "error") {
        setError(payload.detail || "Something went wrong.");
        if (pendingHandoff) {
          setPendingHandoff("");
        }
        if (!isJoinedRef.current) {
          setPendingJoin(false);
          pendingJoinRef.current = false;
          setStatus("idle");
          closeSocket();
        }
      } else if (payload.type === "handoff_ready") {
        if (pendingHandoff === "popout") {
          setPendingHandoff("");
          if (popoutTimeoutRef.current) {
            window.clearTimeout(popoutTimeoutRef.current);
            popoutTimeoutRef.current = null;
          }
          if (popupRef.current && !popupRef.current.closed) {
            const params = new URLSearchParams();
            params.set("popup", "1");
            params.set("room", roomKeyRef.current);
            params.set("token", payload.token);
            if (displayName) {
              params.set("name", displayName);
            }
            popupRef.current.location = `${baseUrl}?${params.toString()}`;
          }
        } else if (pendingHandoff === "handback" && window.opener) {
          setPendingHandoff("");
          window.opener.postMessage(
            { type: "POPUP_RETURN", room: roomKeyRef.current, token: payload.token },
            postOrigin
          );
        }
      }
    });

    ws.addEventListener("close", () => {
      setStatus("idle");
      setPendingJoin(false);
      pendingJoinRef.current = false;
      if (isJoinedRef.current) {
        setIsJoined(false);
        isJoinedRef.current = false;
        appendMessage({
          author: "System",
          content: "Connection closed. Rejoin with the same key to continue.",
          tone: "system",
        });
      }
    });
  };

  const handleJoin = (event) => {
    event.preventDefault();
    if (!roomKey.trim()) {
      setError("Please enter the room key you were given.");
      return;
    }
    setError("");
    connectSocket(roomKey.trim());
  };

  const handleGenerateKey = () => {
    const chunk = () => Math.random().toString(36).slice(2, 6);
    setRoomKey(`${chunk()}-${chunk()}`);
  };

  const handleCopyKey = () => {
    if (!roomKey.trim()) {
      setError("There is no room key to copy yet.");
      return;
    }
    navigator.clipboard
      .writeText(roomKey.trim())
      .then(() => appendJoinNotice("Room key copied."))
      .catch(() => setError("We could not copy the room key."));
  };

  const handleSend = (event) => {
    event.preventDefault();
    if (!message.trim()) {
      setError("Your message is empty. Try adding a few words.");
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError("You are not connected. Join the room again.");
      return;
    }
    setError("");
    if (!cryptoReadyRef.current) {
      setError("Encryption is not ready. Please reconnect.");
      return;
    }
    const messageText = message.trim();
    setMessage("");
    encryptMessage(messageText)
      .then((encrypted) => {
        wsRef.current.send(
          JSON.stringify({
            type: "chat",
            content: encrypted,
          })
        );
      })
      .catch(() => {
        setError("We could not encrypt your message. Please try again.");
      });
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend(event);
    }
  };

  const handleFileSelect = (event) => {
    const file = event.target.files[0];
    if (!file) {
      return;
    }
    if (!dataChannelRef.current || dataChannelRef.current.readyState !== "open") {
      setError("Secure file channel is not ready yet.");
      return;
    }
    const fileMeta = JSON.stringify({
      type: "file-meta",
      name: file.name,
      size: file.size,
      mime: file.type || "application/octet-stream",
    });
    dataChannelRef.current.send(fileMeta);

    const chunkSize = 16 * 1024;
    const reader = new FileReader();
    reader.onload = () => {
      const buffer = reader.result;
      let offset = 0;
      while (offset < buffer.byteLength) {
        const slice = buffer.slice(offset, offset + chunkSize);
        dataChannelRef.current.send(slice);
        offset += chunkSize;
      }
      appendNotice(`File sent: ${file.name}`);
    };
    reader.onerror = () => {
      setError("We could not read that file.");
    };
    reader.readAsArrayBuffer(file);
    event.target.value = "";
  };

  const handlePopout = () => {
    if (!roomKey.trim()) {
      setError("Add a room key before popping out.");
      return;
    }
    if (!isJoined) {
      setError("Join the room before popping out.");
      return;
    }
    if (popupLock || isPopup) {
      return;
    }
    setError("");
    handoffRoomRef.current = roomKeyRef.current;
    const params = new URLSearchParams();
    params.set("popup", "1");
    params.set("room", roomKeyRef.current);
    if (displayName) {
      params.set("name", displayName);
    }
    popoutUrlRef.current = `${baseUrl}?${params.toString()}`;
    const popupWindow = window.open("", "chatroom", "width=520,height=780");
    if (!popupWindow) {
      appendJoinNotice("If nothing opened, allow pop-ups for this site.");
      return;
    }
    popupRef.current = popupWindow;
    try {
      popupRef.current.document.write(
        "<!doctype html><html><head><title>Connecting...</title></head><body style='font-family: Space Grotesk, sans-serif; padding:24px; background:#f6efe6; color:#1d1c1a;'><h2>Connecting to your room...</h2><p>Keep this window open while we move your chat.</p></body></html>"
      );
      popupRef.current.document.close();
    } catch (error) {
      // Ignore cross-window write errors.
    }
    setPopupLock(true);
    requestHandoff("popout");
    window.setTimeout(() => {
      if (popupRef.current && !popupRef.current.closed) {
        popupRef.current.location = popoutUrlRef.current;
      }
    }, 150);
    if (popoutTimeoutRef.current) {
      window.clearTimeout(popoutTimeoutRef.current);
    }
    popoutTimeoutRef.current = window.setTimeout(() => {
      if (pendingHandoffRef.current === "popout") {
        setPendingHandoff("");
        appendJoinNotice("Pop-out is taking longer. Keep this window open.");
      }
    }, 6000);
    if (popupTimerRef.current) {
      window.clearInterval(popupTimerRef.current);
    }
    popupTimerRef.current = window.setInterval(() => {
      if (!popupRef.current || popupRef.current.closed) {
        window.clearInterval(popupTimerRef.current);
        popupTimerRef.current = null;
        popupRef.current = null;
        setPopupLock(false);
        if (handoffRoomRef.current && !isJoinedRef.current) {
          appendNotice("Pop-out closed. Rejoining room.");
          connectSocket(handoffRoomRef.current);
        }
      }
    }, 400);
  };

  const handleReturnToMain = () => {
    if (!isPopup) {
      return;
    }
    requestHandoff("handback");
  };

  React.useEffect(() => {
    isJoinedRef.current = isJoined;
  }, [isJoined]);

  React.useEffect(() => {
    pendingJoinRef.current = pendingJoin;
  }, [pendingJoin]);

  React.useEffect(() => {
    pendingHandoffRef.current = pendingHandoff;
  }, [pendingHandoff]);

  React.useEffect(() => {
    clientIdRef.current = clientId;
  }, [clientId]);

  React.useEffect(() => {
    roomKeyRef.current = roomKey;
  }, [roomKey]);

  React.useEffect(() => {
    return () => {
      closeSocket();
      closePeer();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
      if (joinNoticeTimerRef.current) {
        clearTimeout(joinNoticeTimerRef.current);
      }
      if (popupTimerRef.current) {
        window.clearInterval(popupTimerRef.current);
      }
      if (popoutTimeoutRef.current) {
        window.clearTimeout(popoutTimeoutRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (autoScrollRef.current) {
      scrollToBottom();
    }
  }, [messages]);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const popup = params.get("popup") === "1";
    const presetRoom = params.get("room") || "";
    const presetToken = params.get("token") || "";
    const presetName = params.get("name") || "";
    if (popup) {
      setIsPopup(true);
    }
    if (presetRoom && !roomKey) {
      setRoomKey(presetRoom);
    }
    if (presetName && !displayName) {
      setDisplayName(presetName);
    }
    if (popup && presetRoom && !isJoined) {
      connectSocket(presetRoom, presetToken ? { handoffToken: presetToken } : {});
    }
  }, []);

  React.useEffect(() => {
    if (isPopup) {
      return undefined;
    }
    const onMessage = (event) => {
      if (postOrigin !== "*" && event.origin !== postOrigin) {
        return;
      }
      if (event.data && event.data.type === "POPUP_ACTIVE") {
        setPopupLock(true);
        setIsJoined(false);
        isJoinedRef.current = false;
        setStatus("idle");
        closeSocket();
      } else if (event.data && event.data.type === "POPUP_RETURN") {
        returnAckRef.current = event.source;
        setPopupLock(true);
        connectSocket(event.data.room, { handoffToken: event.data.token });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [isPopup]);

  React.useEffect(() => {
    if (!isPopup) {
      return undefined;
    }
    const onMessage = (event) => {
      if (postOrigin !== "*" && event.origin !== postOrigin) {
        return;
      }
      if (event.data && event.data.type === "POPUP_RETURN_ACK") {
        disconnectForHandoff();
        window.close();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [isPopup]);

  const handleJumpToLatest = () => {
    scrollToBottom();
    setUnreadCount(0);
    setIsAtBottom(true);
    autoScrollRef.current = true;
  };

  return (
    <div
      className={`page ${isJoined ? "joined" : ""} ${isPopup ? "popup" : ""} ${
        popupLock ? "locked" : ""
      }`}
    >
      {popupLock && (
        <div className="lock-banner">
          Chat is open in a pop-out window. Close it to continue here.
        </div>
      )}
      <header className="hero">
        <div>
          <p className="eyebrow">Realtime chat</p>
          <h1>Keep it light. Keep it instant.</h1>
          <p className="hero-copy">
            A sleek two-person room that closes the moment someone leaves. Built
            for clarity and speed.
          </p>
        </div>
        <div className="hero-card">
          <h2>Join a room</h2>
          <p>Use the key to connect with the person on the other side.</p>
          <form className="join-form" onSubmit={handleJoin}>
            <label>
              Room key
              <input
                type="text"
                value={roomKey}
                onChange={(event) => setRoomKey(event.target.value)}
                placeholder="ex: moss-482"
                className={isJoined ? "room-key joined" : "room-key"}
                disabled={isJoined}
              />
            </label>
            <div className="row-buttons">
              <button type="button" className="ghost" onClick={handleGenerateKey} disabled={isJoined}>
                Generate key
              </button>
              <button type="button" className="ghost" onClick={handleCopyKey} disabled={!roomKey.trim()}>
                Copy key
              </button>
            </div>
            {joinNotice && <div className="join-notice">{joinNotice}</div>}
            <label>
              Display name
              <input
                type="text"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <button type="submit" disabled={status === "connecting" || isJoined}>
              {status === "connecting" ? "Connecting..." : "Enter room"}
            </button>
          </form>
        </div>
      </header>

      <main className="chat-shell">
        <section className="chat-panel">
          <div className="chat-header">
            <div>
              <h3>{isJoined ? `Room ${roomKey || "—"}` : "Not connected"}</h3>
              <p>
                {isJoined
                  ? "You are live."
                  : status === "connecting"
                  ? "Connecting..."
                  : "Join a room to begin."}
              </p>
            </div>
            <div className="header-actions">
              {!isPopup && (
                <button type="button" className="ghost pop" onClick={handlePopout} disabled={popupLock}>
                  Pop out
                </button>
              )}
              {isPopup && (
                <button type="button" className="ghost pop" onClick={handleReturnToMain}>
                  Return
                </button>
              )}
              <button type="button" className="ghost pop" onClick={disconnectSession} disabled={!isJoined}>
                Disconnect
              </button>
              <div className="status-pill">
                {isJoined ? "Connected" : status === "connecting" ? "Connecting" : "Idle"}
              </div>
            </div>
          </div>

          <div className="chat-body" ref={chatBodyRef} onScroll={handleScroll}>
            {messages.map((item) => (
              <article key={item.id} className={`bubble ${item.tone}`}>
                <p className="author">{item.author}</p>
                <p>{item.content}</p>
              </article>
            ))}
          </div>
          <div className="jump-row">
            {!isAtBottom && (
              <button type="button" className="ghost jump" onClick={handleJumpToLatest}>
                {unreadCount > 0 ? `${unreadCount} new messages` : "Jump to latest"}
              </button>
            )}
          </div>
          {incomingNotice && <div className="incoming-notice">{incomingNotice}</div>}
          {fileTransfers.length > 0 && (
            <div className="file-list">
              <p>Received files</p>
              {fileTransfers.map((file) => (
                <a key={file.id} href={file.url} download={file.name}>
                  {file.name}
                </a>
              ))}
            </div>
          )}

          <form className="composer" onSubmit={handleSend}>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                isJoined
                  ? "Type your message..."
                  : "Join a room before sending"
              }
              disabled={!isJoined || popupLock}
              rows={2}
            />
            <label className="file-button">
              <input type="file" onChange={handleFileSelect} disabled={!isJoined || popupLock} />
              Send file
            </label>
            <button type="submit" disabled={!isJoined || popupLock}>
              Send
            </button>
          </form>
          {error && <p className="error">{error}</p>}
        </section>

        <aside className="side-panel">
          <h3>Quick tips</h3>
          <ul>
            {quickHints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
          <div className="notice">
            <h4>Need help?</h4>
            <p>
              If something goes wrong, refresh the page and rejoin with the same
              key.
            </p>
          </div>
          {!isPopup && (
            <button type="button" className="ghost" onClick={handlePopout} disabled={!isJoined || popupLock}>
              Pop out chat
            </button>
          )}
        </aside>
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
