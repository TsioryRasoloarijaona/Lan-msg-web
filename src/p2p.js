// src/p2p.js
const crypto = require("crypto");
const EventEmitter = require("events");
const { sendJson, connectToPeer, attachLineReader } = require("./chatServer");

function createP2P({ instanceId, getProfile }) {
    const emitter = new EventEmitter();

    const pending = new Map();
    const connections = new Map();

    const messages = [];
    const MAX_MESSAGES = 300;
    let nextConnId = 0;

    function pushMessage(item) {
        messages.push(item);
        if (messages.length > MAX_MESSAGES) messages.shift();
        emitter.emit("messages:update", item);
    }

    function snapshotPending() {
        return [...pending.values()].map((p) => ({
            requestId: p.requestId,
            fromIp: p.meta.ip,
            fromUsername: p.meta.username,
            fromAvatar: p.meta.avatar,
            fromInstanceId: p.meta.instanceId,
            createdAt: p.createdAt,
        }));
    }

    function snapshotConnections() {
        return [...connections.values()].map((c) => ({
            connId: c.connId,
            peerUsername: c.peerUsername,
            peerAvatar: c.peerAvatar,
            peerInstanceId: c.peerInstanceId,
            peerIp: c.peerIp,
            createdAt: c.createdAt,
        }));
    }

    function getMessages(connId = null) {
        if (connId == null) return messages;
        return messages.filter((m) => m.connId === connId);
    }

    function addConnection(socket, peerMeta) {
        const connId = ++nextConnId;

        connections.set(connId, {
            connId,
            socket,
            peerUsername: peerMeta.username || "unknown",
            peerAvatar: peerMeta.avatar || "🧑‍💻",
            peerInstanceId: peerMeta.instanceId || "",
            peerIp: peerMeta.ip || socket.remoteAddress,
            createdAt: Date.now(),
        });

        const stopReader = attachLineReader(socket, (line) => {
            let msg;
            try { msg = JSON.parse(line); } catch { return; }

            if (msg?.type === "MSG") {
                const peer = connections.get(connId);
                pushMessage({
                    connId,
                    from: peer?.peerUsername || "peer",
                    avatar: peer?.peerAvatar || "🧑‍💻",
                    text: String(msg.text ?? ""),
                    ts: Number(msg.ts || Date.now()),
                });
            }
        });

        socket.on("close", () => {
            stopReader();
            connections.delete(connId);
            emitter.emit("connections:update", snapshotConnections());
        });

        socket.on("error", () => {
            stopReader();
            connections.delete(connId);
            emitter.emit("connections:update", snapshotConnections());
        });

        emitter.emit("connections:update", snapshotConnections());
        return connId;
    }

    function sendIntro(socket) {
        const { username, avatar } = getProfile();
        sendJson(socket, { type: "INTRO", instanceId, username, avatar });
    }

    function handleIncoming(socket) {
        const meta = { ip: socket.remoteAddress, username: "unknown", avatar: "🧑‍💻", instanceId: "" };
        let requestId = null;

        sendIntro(socket);

        const stopReader = attachLineReader(socket, (line) => {
            let msg;
            try { msg = JSON.parse(line); } catch { return; }

            if (msg.type === "INTRO") {
                meta.username = String(msg.username || "unknown");
                meta.avatar = String(msg.avatar || "🧑‍💻");
                meta.instanceId = String(msg.instanceId || "");
                return;
            }

            if (msg.type === "CONN_REQUEST") {
                requestId = String(msg.requestId || crypto.randomUUID());

                pending.set(requestId, {
                    requestId,
                    socket,
                    meta,
                    createdAt: Date.now(),
                    stopReader,
                });

                emitter.emit("requests:update", snapshotPending());
            }
        });

        socket.on("close", () => {
            if (requestId && pending.has(requestId)) {
                pending.delete(requestId);
                emitter.emit("requests:update", snapshotPending());
            }
            try { stopReader(); } catch {}
        });

        socket.on("error", () => {
            if (requestId && pending.has(requestId)) {
                pending.delete(requestId);
                emitter.emit("requests:update", snapshotPending());
            }
            try { stopReader(); } catch {}
        });
    }

    async function requestConnection({ ip, port }) {
        const socket = await connectToPeer({ ip, port: Number(port) });
        const requestId = crypto.randomUUID();
        const peerMeta = { ip, username: "unknown", avatar: "🧑‍💻", instanceId: "" };

        sendIntro(socket);
        sendJson(socket, { type: "CONN_REQUEST", requestId });

        return new Promise((resolve, reject) => {
            let decided = false;

            const stopReader = attachLineReader(socket, (line) => {
                let msg;
                try { msg = JSON.parse(line); } catch { return; }

                if (msg.type === "INTRO") {
                    peerMeta.username = String(msg.username || "unknown");
                    peerMeta.avatar = String(msg.avatar || "🧑‍💻");
                    peerMeta.instanceId = String(msg.instanceId || "");
                    return;
                }

                if (msg.type === "ACCEPT" && msg.requestId === requestId) {
                    decided = true;
                    stopReader();
                    const connId = addConnection(socket, peerMeta);
                    resolve({ connId, peer: peerMeta });
                    return;
                }

                if (msg.type === "REJECT" && msg.requestId === requestId) {
                    decided = true;
                    stopReader();
                    socket.destroy();
                    reject(new Error(String(msg.reason || "Rejected")));
                }
            });

            socket.on("close", () => {
                if (!decided) {
                    try { stopReader(); } catch {}
                    reject(new Error("Peer closed before decision"));
                }
            });

            socket.on("error", (e) => {
                if (!decided) {
                    try { stopReader(); } catch {}
                    reject(e);
                }
            });
        });
    }

    function accept(requestId) {
        const req = pending.get(requestId);
        if (!req) return false;

        pending.delete(requestId);
        emitter.emit("requests:update", snapshotPending());

        try { req.stopReader?.(); } catch {}

        sendJson(req.socket, { type: "ACCEPT", requestId });
        addConnection(req.socket, req.meta);
        return true;
    }

    function reject(requestId, reason = "rejected") {
        const req = pending.get(requestId);
        if (!req) return false;

        pending.delete(requestId);
        emitter.emit("requests:update", snapshotPending());

        try { req.stopReader?.(); } catch {}
        sendJson(req.socket, { type: "REJECT", requestId, reason });
        req.socket.destroy();
        return true;
    }

    function sendMessage(connId, text) {
        const c = connections.get(connId);
        if (!c) return false;

        const { username, avatar } = getProfile();
        const ts = Date.now();

        sendJson(c.socket, { type: "MSG", text: String(text || ""), ts });

        // store as sent
        pushMessage({ connId, from: username, avatar, text: String(text || ""), ts });
        return true;
    }

    return {
        on: (...args) => emitter.on(...args),
        handleIncoming,
        requestConnection,
        accept,
        reject,
        sendMessage,
        getRequests: snapshotPending,
        getConnections: snapshotConnections,
        getMessages,
    };
}

module.exports = { createP2P };
