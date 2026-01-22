// public/setup.js
const AVATARS = ["🥷","🕶️","🧑‍💻","👨‍💻","👩‍💻","🕵️‍♂️","🕵️‍♀️","👾","🤖","🧠","🔐","🗝️","📡","💻","🖥️","🛰️","⚡"];
let selected = "🧑‍💻";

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

function renderAvatars() {
    const box = document.getElementById("avatars");
    box.innerHTML = "";
    AVATARS.forEach(a => {
        const div = document.createElement("div");
        div.className = "avatar" + (a === selected ? " selected" : "");
        div.textContent = a;
        div.onclick = () => { selected = a; renderAvatars(); };
        box.appendChild(div);
    });
}

(async function init() {
    const prof = await getJSON("/api/profile");
    document.getElementById("username").value = prof.username || "";
    selected = prof.avatar || "🧑‍💻";
    renderAvatars();
})();

document.getElementById("save").onclick = async () => {
    const username = document.getElementById("username").value.trim();
    const errBox = document.getElementById("err");
    errBox.textContent = "";

    const res = await postJSON("/api/profile", { username, avatar: selected });
    if (!res.ok) {
        errBox.textContent = res.error || "Error";
        return;
    }

    window.location.href = "/";
};
