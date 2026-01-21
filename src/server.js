// src/server.js
const express = require("express");
const os = require("os");
const path = require("path");
const fs = require("fs");

const { startRecovery } = require("./recovery");
const { startChatServer } = require("./chatServer");
const { createP2P } = require("./p2p");

const HTTP_PORT = 3000;
const CHAT_PORT = 5000;

const PROFILE_PATH = path.join(__dirname, "..", "profile.json");

function loadProfile() {
    try {
        const raw = fs.readFileSync(PROFILE_PATH, "utf8");
        const p = JSON.parse(raw);
        if (p && p.username && p.avatar) return { ...p, configured: true };
    } catch {}
    return { username: os.hostname(), avatar: "🧑‍💻", configured: false };
}

function saveProfile(p) {
    fs.writeFileSync(PROFILE_PATH, JSON.stringify(p, null, 2), "utf8");
}

let profile = loadProfile();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// Redirect root to setup if not configured
app.get("/", (req, res, next) => {
    if (!profile.configured) return res.redirect("/setup");
    return next();
});

// Setup page
app.get("/setup", (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "setup.html"));
});

// Start recovery + p2p with dynamic profile
const recovery = startRecovery({ username: profile.username, chatPort: CHAT_PORT });

const p2p = createP2P({
    instanceId: recovery.instanceId,
    getProfile: () => profile,
});

// TCP server
startChatServer({
    port: CHAT_PORT,
    onConnection: (socket) => p2p.handleIncoming(socket),
});

// ---- API ----
app.get("/api/profile", (req, res) => res.json(profile));

app.post("/api/profile", (req, res) => {
    const username = String(req.body?.username || "").trim();
    const avatar = String(req.body?.avatar || "🧑‍💻").trim();

    if (username.length < 2 || username.length > 24) {
        return res.status(400).json({ ok: false, error: "username length must be 2..24" });
    }

    profile = { username, avatar, configured: true };
    saveProfile(profile);

    // update recovery broadcast
    recovery.setUsername(profile.username);

    return res.json({ ok: true, profile });
});

app.get("/api/peers", (req, res) => res.json(recovery.getPeers()));
app.get("/api/requests", (req, res) => res.json(p2p.getRequests()));
app.get("/api/connections", (req, res) => res.json(p2p.getConnections()));

app.get("/api/messages", (req, res) => {
    const messages = p2p.getMessages(req.query.connId ? Number(req.query.connId) : null);
    res.json(messages);
});

app.post("/api/connect", async (req, res) => {
    const { ip, port } = req.body || {};
    try {
        const out = await p2p.requestConnection({ ip, port: Number(port || CHAT_PORT) });
        res.json({ ok: true, ...out });
    } catch (e) {
        res.status(400).json({ ok: false, error: e.message });
    }
});

app.post("/api/requests/:id/accept", (req, res) => res.json({ ok: p2p.accept(req.params.id) }));
app.post("/api/requests/:id/reject", (req, res) =>
    res.json({ ok: p2p.reject(req.params.id, req.body?.reason || "rejected") })
);

app.post("/api/send", (req, res) => {
    const { connId, text } = req.body || {};
    res.json({ ok: p2p.sendMessage(Number(connId), String(text || "")) });
});

app.listen(HTTP_PORT, () => {
    console.log(`UI: http://localhost:${HTTP_PORT}`);
    console.log(`P2P TCP listening on :${CHAT_PORT}`);
});
