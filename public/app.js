// public/app.js
let selectedConnId = null;
let selectedPeerLabel = "Select a connection";

async function getJSON(url) {
    const r = await fetch(url);
    return r.json();
}

async function postJSON(url, body) {
    const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
    });

    let data = null;
    try { data = await r.json(); } catch {}
    if (!r.ok) return { ok: false, error: data?.error || `HTTP ${r.status}` };
    return data;
}

function el(tag, cls) {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    return x;
}

function formatTime(ts) {
    try { return new Date(ts).toLocaleTimeString(); } catch { return ""; }
}

function renderPeers(peers) {
    const root = document.getElementById("peers");
    root.innerHTML = "";

    peers.forEach(p => {
        const item = el("div", "item");
        const main = el("div", "itemMain");
        const title = el("div", "itemTitle");
        title.textContent = `🛰️ ${p.username}`;
        const sub = el("div", "itemSub");
        sub.textContent = `${p.ip}:${p.chatPort}`;
        main.appendChild(title);
        main.appendChild(sub);

        const btn = el("button", "btn btnGreen");
        btn.textContent = "CONNECT";
        btn.onclick = async () => {
            const res = await postJSON("/api/connect", { ip: p.ip, port: p.chatPort });
            if (!res.ok) alert(res.error);
            refresh();
        };

        item.appendChild(main);
        item.appendChild(btn);
        root.appendChild(item);
    });

    if (!peers.length) {
        const empty = el("div", "item");
        empty.innerHTML = `<div class="itemMain"><div class="itemTitle">—</div><div class="itemSub">No peers discovered yet</div></div>`;
        root.appendChild(empty);
    }
}

function renderRequests(reqs) {
    const root = document.getElementById("requests");
    root.innerHTML = "";

    reqs.forEach(r => {
        const item = el("div", "item");
        const main = el("div", "itemMain");
        const title = el("div", "itemTitle");
        title.textContent = `${r.fromAvatar || "🧑‍💻"} ${r.fromUsername}`;
        const sub = el("div", "itemSub");
        sub.textContent = `${r.fromIp}`;
        main.appendChild(title);
        main.appendChild(sub);

        const actions = el("div");
        actions.style.display = "flex";
        actions.style.gap = "8px";

        const a = el("button", "btn btnGreen");
        a.textContent = "ACCEPT";
        a.onclick = async () => { await postJSON(`/api/requests/${r.requestId}/accept`); refresh(); };

        const x = el("button", "btn btnRed");
        x.textContent = "REJECT";
        x.onclick = async () => { await postJSON(`/api/requests/${r.requestId}/reject`, { reason: "rejected" }); refresh(); };

        actions.appendChild(a);
        actions.appendChild(x);

        item.appendChild(main);
        item.appendChild(actions);
        root.appendChild(item);
    });

    if (!reqs.length) {
        const empty = el("div", "item");
        empty.innerHTML = `<div class="itemMain"><div class="itemTitle">—</div><div class="itemSub">No pending requests</div></div>`;
        root.appendChild(empty);
    }
}

function renderConnections(conns) {
    const root = document.getElementById("connections");
    root.innerHTML = "";

    conns.forEach(c => {
        const item = el("div", "item");
        item.style.cursor = "pointer";

        const main = el("div", "itemMain");
        const title = el("div", "itemTitle");
        title.textContent = `${c.peerAvatar || "🧑‍💻"} ${c.peerUsername}`;
        const sub = el("div", "itemSub");
        sub.textContent = `${c.peerIp}  •  conn #${c.connId}`;
        main.appendChild(title);
        main.appendChild(sub);

        const badge = el("div", "badge");
        badge.textContent = (selectedConnId === c.connId) ? "OPEN" : "ONLINE";

        item.onclick = () => {
            selectedConnId = c.connId;
            selectedPeerLabel = `${c.peerAvatar || "🧑‍💻"} ${c.peerUsername}`;
            refresh();
        };

        item.appendChild(main);
        item.appendChild(badge);
        root.appendChild(item);
    });

    // If selected conn disappeared
    if (selectedConnId && !conns.some(c => c.connId === selectedConnId)) {
        selectedConnId = null;
        selectedPeerLabel = "Select a connection";
    }

    if (!conns.length) {
        const empty = el("div", "item");
        empty.innerHTML = `<div class="itemMain"><div class="itemTitle">—</div><div class="itemSub">No active connections</div></div>`;
        root.appendChild(empty);
    }
}

function renderMessages(profile, messages) {
    const box = document.getElementById("messages");
    const title = document.getElementById("chatTitle");
    const meta = document.getElementById("chatMeta");

    title.textContent = selectedPeerLabel;
    meta.textContent = selectedConnId ? `CONNECTION #${selectedConnId}  •  ${profile.avatar} ${profile.username}` : "—";

    box.innerHTML = "";

    if (!selectedConnId) {
        const empty = el("div", "empty");
        empty.innerHTML = `
      <div class="emptyTitle">No active chat selected</div>
      <div class="emptySub">Click a connection on the left to open the conversation.</div>
    `;
        box.appendChild(empty);
        return;
    }

    if (!messages.length) {
        const empty = el("div", "empty");
        empty.innerHTML = `
      <div class="emptyTitle">Conversation empty</div>
      <div class="emptySub">Send the first message to start.</div>
    `;
        box.appendChild(empty);
        return;
    }

    messages.forEach(m => {
        const bubble = el("div", "bubble" + (m.from === profile.username ? " me" : ""));
        const head = el("div", "bubbleHead");
        head.textContent = `${m.avatar || ""} ${m.from}  •  ${formatTime(m.ts)}`;

        const text = el("div", "bubbleText");
        text.textContent = m.text;

        bubble.appendChild(head);
        bubble.appendChild(text);
        box.appendChild(bubble);
    });

    box.scrollTop = box.scrollHeight;
}

async function refresh() {
    const profile = await getJSON("/api/profile");
    document.getElementById("mePill").textContent = `${profile.avatar || "🧑‍💻"} ${profile.username || "unknown"}`;

    const peers = await getJSON("/api/peers").catch(() => []);
    const requests = await getJSON("/api/requests").catch(() => []);
    const conns = await getJSON("/api/connections").catch(() => []);

    renderPeers(peers || []);
    renderRequests(requests || []);
    renderConnections(conns || []);

    const messagesUrl = selectedConnId ? `/api/messages?connId=${selectedConnId}` : "/api/messages?connId=0";
    const messages = selectedConnId ? await getJSON(messagesUrl).catch(() => []) : [];
    renderMessages(profile, messages);
}

async function sendCurrent() {
    const input = document.getElementById("msg");
    const text = input.value.trim();
    if (!text) return;

    if (!selectedConnId) {
        alert("Select a connection first.");
        return;
    }

    const res = await postJSON("/api/send", { connId: selectedConnId, text });
    if (!res.ok) alert(res.error);

    input.value = "";
    refresh();
}

document.getElementById("send").onclick = sendCurrent;
document.getElementById("msg").addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendCurrent();
});

refresh();
setInterval(refresh, 900);
