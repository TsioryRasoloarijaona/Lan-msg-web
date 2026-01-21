// src/index.js
const os = require("os");
const { startRecovery } = require("./recovery");
const { startChatServer, connectToPeer, attachLineReader } = require("./chatServer");
const { createCli, printPeers } = require("./cli");

const CHAT_PORT = 5000;

(async function main() {
    const username = process.argv[2] || os.hostname();
    console.log(`Me: ${username}`);

    const recovery = startRecovery({ username, chatPort: CHAT_PORT });
    recovery.on("error", (e) => console.error("recovery error:", e.message));

    const { rl } = createCli();


    const connections = new Map(); // id -> socket
    let nextId = 0;

    function addConnection(socket, label) {
        const id = ++nextId;
        connections.set(id, socket);

        console.log(`\n[+] Connected #${id} (${label}) ${socket.remoteAddress}:${socket.remotePort}`);

        // Ping visible (test)
        socket.write(`[PING from ${username}]` + "\n");

        attachLineReader(socket, (line) => {
            process.stdout.write(`\n[#${id} ${socket.remoteAddress}] < ${line}\n`);
            rl.prompt(true);
        });

        socket.on("close", () => {
            connections.delete(id);
            process.stdout.write(`\n[-] Disconnected #${id}\n`);
            rl.prompt(true);
        });

        socket.on("error", (e) => {
            connections.delete(id);
            process.stdout.write(`\n[!] Socket error #${id}: ${e.message}\n`);
            rl.prompt(true);
        });

        return id;
    }

    function listConnections() {
        console.log("\nConnections:");
        if (connections.size === 0) console.log("  (none)");
        for (const [id, s] of connections.entries()) {
            console.log(`  #${id} ${s.remoteAddress}:${s.remotePort}`);
        }
        console.log("");
    }

    function sendTo(id, text) {
        const sock = connections.get(id);
        if (!sock) return console.log("Unknown connection id.");
        sock.write(text + "\n");
    }

    function sendToAll(text) {
        if (connections.size === 0) return console.log("(no active peers)");
        for (const s of connections.values()) s.write(text + "\n");
    }

    // TCP server accepts multiple incoming connections
    startChatServer({
        port: CHAT_PORT,
        onConnection: (socket) => addConnection(socket, "incoming"),
    });
    console.log(`Chat server listening on :${CHAT_PORT}`);

    function help() {
        console.log("\nCommands:");
        console.log("  /peers                 show discovered peers");
        console.log("  /connect <index>        connect to a discovered peer");
        console.log("  /list                  list active TCP connections");
        console.log("  /to <id> <msg>          send to one connection");
        console.log("  /all <msg>              send to all connections");
        console.log("  /exit                  quit");
        console.log("If you type a normal message, it sends to ALL.\n");
    }

    help();
    rl.setPrompt("> ");
    rl.prompt();

    rl.on("line", async (line) => {
        const msg = line.trim();
        if (!msg) return rl.prompt();

        if (msg === "/exit") process.exit(0);

        if (msg === "/help") {
            help();
            return rl.prompt();
        }

        if (msg === "/peers") {
            const peers = recovery.getPeers();
            printPeers(peers);
            return rl.prompt();
        }

        if (msg.startsWith("/connect ")) {
            const idx = Number(msg.split(" ")[1]);
            const peers = recovery.getPeers();

            if (!Number.isInteger(idx) || idx < 0 || idx >= peers.length) {
                console.log("Usage: /connect <index>  (use /peers to see indexes)");
                return rl.prompt();
            }

            const peer = peers[idx];
            try {
                const socket = await connectToPeer({ ip: peer.ip, port: peer.chatPort });
                addConnection(socket, `outgoing -> ${peer.username}`);
            } catch (e) {
                console.log("Connect failed:", e.message);
            }
            return rl.prompt();
        }

        if (msg === "/list") {
            listConnections();
            return rl.prompt();
        }

        if (msg.startsWith("/to ")) {
            const parts = msg.split(" ");
            const id = Number(parts[1]);
            const text = parts.slice(2).join(" ");
            if (!Number.isInteger(id) || !text) {
                console.log("Usage: /to <id> <msg>");
                return rl.prompt();
            }
            sendTo(id, text);
            return rl.prompt();
        }

        if (msg.startsWith("/all ")) {
            const text = msg.slice(5);
            if (!text) return rl.prompt();
            sendToAll(text);
            return rl.prompt();
        }


        sendToAll(msg);
        rl.prompt();
    });
})();
