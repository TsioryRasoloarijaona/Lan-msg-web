// src/chatServer.js
const net = require("net");

function attachLineReader(socket, onLine) {
    socket.setEncoding("utf8");
    socket.setNoDelay(true);

    let buf = "";
    const onData = (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
            let line = buf.slice(0, idx);
            buf = buf.slice(idx + 1);
            line = line.replace(/\r$/, ""); // Windows \r\n
            if (line.length) onLine(line);
        }
    };

    socket.on("data", onData);

    // Return cleanup
    return () => socket.off("data", onData);
}

function sendJson(socket, obj) {
    socket.write(JSON.stringify(obj) + "\n");
}

function startChatServer({ port = 5000, onConnection } = {}) {
    const server = net.createServer((socket) => onConnection?.(socket));
    server.listen(port, "0.0.0.0");
    return server;
}

function connectToPeer({ ip, port }) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: ip, port }, () => resolve(socket));
        socket.on("error", reject);
    });
}

module.exports = { startChatServer, connectToPeer, attachLineReader, sendJson };
