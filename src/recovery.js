// src/recovery.js
const dgram = require("dgram");
const os = require("os");
const crypto = require("crypto");
const EventEmitter = require("events");

function now() { return Date.now(); }

function listIPv4Interfaces() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const n of nets[name] || []) {
      if (n.family === "IPv4" && !n.internal) out.push({ name, ip: n.address, netmask: n.netmask });
    }
  }
  return out;
}

function calcDirectedBroadcast(ip, netmask) {
  const a = ip.split(".").map(Number);
  const m = netmask.split(".").map(Number);
  const b = a.map((oct, i) => (oct | (255 ^ m[i])));
  return b.join(".");
}

function getBroadcastTargetsAuto() {
  const targets = new Set(["255.255.255.255"]);
  for (const itf of listIPv4Interfaces()) {
    if (!itf.ip || !itf.netmask) continue;
    targets.add(calcDirectedBroadcast(itf.ip, itf.netmask));
  }
  return [...targets];
}

function startRecovery({
                         username = os.hostname(),
                         discoveryPort = 41234,
                         helloIntervalMs = 1000,
                         peerTimeoutMs = 5000,
                         chatPort = 5000,
                         bindIp = process.env.BIND_IP,
                         netmask = process.env.NETMASK,
                         debug = process.env.DEBUG_RECOVERY === "1",
                       } = {}) {
  const instanceId = crypto.randomUUID();
  const emitter = new EventEmitter();
  const peers = new Map();

  // ✅ username mutable
  let currentUsername = username;

  const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });

  function snapshotPeers() {
    return [...peers.values()].sort((a, b) => a.username.localeCompare(b.username));
  }

  function cleanupPeers() {
    const t = now();
    let changed = false;
    for (const [id, p] of peers.entries()) {
      if (t - p.lastSeen > peerTimeoutMs) {
        peers.delete(id);
        changed = true;
      }
    }
    if (changed) emitter.emit("peers:update", snapshotPeers());
  }

  sock.on("error", (err) => emitter.emit("error", err));

  sock.on("message", (msg, rinfo) => {
    let data;
    try { data = JSON.parse(msg.toString("utf8")); } catch { return; }
    if (!data || data.type !== "HELLO") return;
    if (data.instanceId === instanceId) return;

    const prev = peers.get(data.instanceId);
    const updated = {
      instanceId: data.instanceId,
      username: String(data.username || "unknown"),
      ip: rinfo.address,
      chatPort: Number(data.chatPort || chatPort),
      lastSeen: now(),
    };

    const changed =
        !prev ||
        prev.username !== updated.username ||
        prev.ip !== updated.ip ||
        prev.chatPort !== updated.chatPort;

    peers.set(data.instanceId, updated);
    if (changed) emitter.emit("peers:update", snapshotPeers());
  });

  const usingManualWindowsMode = Boolean(bindIp && netmask);
  const bindAddress = usingManualWindowsMode ? bindIp : "0.0.0.0";
  const targets = usingManualWindowsMode
      ? [calcDirectedBroadcast(bindIp, netmask), "255.255.255.255"]
      : getBroadcastTargetsAuto();

  sock.bind(discoveryPort, bindAddress, () => {
    sock.setBroadcast(true);

    if (debug) {
      console.log("[recovery] instanceId:", instanceId);
      console.log("[recovery] bind:", `${bindAddress}:${discoveryPort}`);
      console.log("[recovery] targets:", targets);
    }

    const helloTimer = setInterval(() => {
      const hello = JSON.stringify({
        type: "HELLO",
        instanceId,
        username: currentUsername, // ✅ dynamic
        chatPort,
        ts: now(),
      });

      for (const addr of targets) sock.send(hello, discoveryPort, addr);
    }, helloIntervalMs);

    const cleanupTimer = setInterval(cleanupPeers, 500);

    emitter.once("stop", () => {
      clearInterval(helloTimer);
      clearInterval(cleanupTimer);
      try { sock.close(); } catch {}
    });
  });

  return {
    instanceId,
    getPeers: () => snapshotPeers(),
    setUsername: (u) => { currentUsername = String(u || "").trim() || os.hostname(); },
    on: (...args) => emitter.on(...args),
    stop: () => emitter.emit("stop"),
  };
}

module.exports = { startRecovery };
