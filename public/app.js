let selectedConnId = null;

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
    return r.json();
}

function renderList(el, items, renderItem) {
    el.innerHTML = "";
    items.forEach(item => el.appendChild(renderItem(item)));
}

function formatTime(ts) {
    try { return new Date(ts).toLocaleTimeString(); }
    catch { return ""; }
}

async function refresh() {
    const profile = await getJSON("/api/profile");
    document.getElementById("me").textContent = `${profile.avatar || "🧑‍💻"} ${profile.username || "unknown"}`;

    const peers = await getJSON("/api/peers");
    const requests = await getJSON("/api/requests");
    const conns = await getJSON("/api/connections");

    const messagesUrl = selectedConnId ? `/api/messages?connId=${selectedConnId}` : "/api/messages";
    const messages = await getJSON(messagesUrl);

    // Peers
    renderList(document.getElementById("peers"), peers, (p) => {
        const li = document.createElement("li");
        li.textContent = `${p.username} @ ${p.ip}:${p.chatPort}`;

        const btn = document.createElement("button");
        btn.textContent = "Connect";
        btn.onclick = async () => {
            const res = await postJSON("/api/connect", { ip: p.ip, port: p.chatPort });
            if (!res.ok) alert(res.error);
            refresh();
        };

        li.appendChild(btn);
        return li;
    });

    // Requests
    renderList(document.getElementById("requests"), requests, (r) => {
        const li = document.createElement("li");
        const avatar = r.fromAvatar || "🧑‍💻";
        li.textContent = `${avatar} ${r.fromUsername} @ ${r.fromIp}`;

        const a = document.createElement("button");
        a.textContent = "Accept";
        a.onclick = async () => { await postJSON(`/api/requests/${r.requestId}/accept`); refresh(); };

        const x = document.createElement("button");
        x.textContent = "Reject";
        x.onclick = async () => { await postJSON(`/api/requests/${r.requestId}/reject`, { reason: "no" }); refresh(); };

        li.appendChild(a);
        li.appendChild(x);
        return li;
    });

    // Connections
    renderList(document.getElementById("connections"), conns, (c) => {
        const li = document.createElement("li");
        const av = c.peerAvatar || "🧑‍💻";
        li.textContent = `#${c.connId} ${av} ${c.peerUsername} @ ${c.peerIp}`;
        li.style.cursor = "pointer";
        if (selectedConnId === c.connId) li.classList.add("selected");

        li.onclick = () => { selectedConnId = c.connId; refresh(); };
        return li;
    });

    // Messages
    const box = document.getElementById("messages");
    box.innerHTML = "";

    messages.forEach(m => {
        const div = document.createElement("div");
        const av = m.avatar || "";
        div.textContent = `[${formatTime(m.ts)}] (#${m.connId}) ${av} ${m.from}: ${m.text}`;
        box.appendChild(div);
    });

    box.scrollTop = box.scrollHeight;
}

document.getElementById("send").onclick = async () => {
    const text = document.getElementById("msg").value.trim();
    if (!text) return;
    if (!selectedConnId) return alert("Select a connection first");

    await postJSON("/api/send", { connId: selectedConnId, text });
    document.getElementById("msg").value = "";
    refresh();
};

refresh();
setInterval(refresh, 1000);
