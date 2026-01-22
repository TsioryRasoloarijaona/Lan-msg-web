// src/server.js
const express = require("express");
const os = require("os");
const path = require("path");

const { startRecovery } = require("./recovery");
const { startChatServer } = require("./chatServer");
const { createP2P } = require("./p2p");

const HTTP_PORT = 3000;
const CHAT_PORT = 5000;

// in-memory profile only
let profile = { username: os.hostname(), avatar: "🧑‍💻" };

// runtime services (start only after initialize)
let recovery = null;
let p2p = null;
let tcpServer = null;
let started = false;

function startNetworkServices() {
    if (started) return;

    recovery = startRecovery({ username: profile.username, chatPort: CHAT_PORT });

    p2p = createP2P({
        instanceId: recovery.instanceId,
        getProfile: () => profile,
    });

    tcpServer = startChatServer({
        port: CHAT_PORT,
        onConnection: (socket) => p2p.handleIncoming(socket),
    });

    started = true;
    console.log(`[NET] Started: UDP recovery + TCP chat on :${CHAT_PORT}`);
}

const app = express();
app.use(express.json());

// ✅ Serve static assets under /static ONLY (not at /)
app.use("/static", express.static(path.join(__dirname, "..", "public")));

// ✅ Force setup first (every server restart)
app.get("/", (req, res) => {
    if (!started) return res.redirect("/setup");
    return res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.get("/setup", (req, res) => {
    return res.sendFile(path.join(__dirname, "..", "public", "setup.html"));
});

// ✅ Prevent bypass: block direct /index.html when not initialized
app.get("/index.html", (req, res) => {
    if (!started) return res.redirect("/setup");
    return res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

// ---- API ----
app.get("/api/status", (req, res) => res.json({ started }));
app.get("/api/profile", (req, res) => res.json({ ...profile, started }));

app.post("/api/profile", (req, res) => {
    const username = String(req.body?.username || "").trim();
    const avatar = String(req.body?.avatar || "🧑‍💻").trim();

    if (username.length < 2 || username.length > 24) {
        return res.status(400).json({ ok: false, error: "username length must be 2..24" });
    }

    profile = { username, avatar };
    startNetworkServices();
    return res.json({ ok: true, profile, started });
});

function requireNetwork(req, res, next) {
    if (!started || !recovery || !p2p) {
        return res.status(409).json({ ok: false, error: "System not initialized. Go to /setup." });
    }
    next();
}

app.get("/api/peers", requireNetwork, (req, res) => res.json(recovery.getPeers()));
app.get("/api/requests", requireNetwork, (req, res) => res.json(p2p.getRequests()));
app.get("/api/connections", requireNetwork, (req, res) => res.json(p2p.getConnections()));

app.get("/api/messages", requireNetwork, (req, res) => {
    const connId = req.query.connId ? Number(req.query.connId) : null;
    res.json(p2p.getMessages(connId));
});

app.post("/api/connect", requireNetwork, async (req, res) => {
    const { ip, port } = req.body || {};
    if (!ip) return res.status(400).json({ ok: false, error: "Missing ip" });

    try {
        const out = await p2p.requestConnection({ ip, port: Number(port || CHAT_PORT) });
        res.json({ ok: true, ...out });
    } catch (e) {
        res.status(400).json({ ok: false, error: e.message });
    }
});

app.post("/api/requests/:id/accept", requireNetwork, (req, res) =>
    res.json({ ok: p2p.accept(req.params.id) })
);

app.post("/api/requests/:id/reject", requireNetwork, (req, res) =>
    res.json({ ok: p2p.reject(req.params.id, req.body?.reason || "rejected") })
);

app.post("/api/send", requireNetwork, (req, res) => {
    const { connId, text } = req.body || {};
    res.json({ ok: p2p.sendMessage(Number(connId), String(text || "")) });
});

app.listen(HTTP_PORT, () => {
    console.log(`UI: http://localhost:${HTTP_PORT}`);
    console.log(`[BOOT] Setup required. Network OFF until Initialize.`);
});
