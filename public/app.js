const el = (id) => document.getElementById(id);

const statusText = el("status");
const sessionsList = el("sessions");
const header = el("header");
const sessionTitle = el("sessionTitle");
const sessionMeta = el("sessionMeta");
const transcript = el("transcript");
const recordingWrap = el("recordingWrap");
const recording = el("recording");

let sessionsById = {};
let transcriptsBySession = {};
let selectedSessionId = null;

function setStatus(text) {
  statusText.textContent = text;
}

function formatTimestamp(iso) {
  const d = new Date(iso);
  return d.toLocaleString();
}

function formatTimeFromMs(ms) {
  const d = new Date(ms);
  return d.toLocaleTimeString();
}

function renderSessions() {
  const sessions = Object.values(sessionsById).sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
  );

  sessionsList.innerHTML = "";
  if (sessions.length === 0) {
    sessionsList.innerHTML = `<div class="muted">No sessions yet</div>`;
    return;
  }

  for (const s of sessions) {
    const row = document.createElement("button");
    row.className = "session" + (s.id === selectedSessionId ? " active" : "");
    row.type = "button";
    row.innerHTML = `
      <div class="sessionId">${s.id}</div>
      <div class="muted">${formatTimestamp(s.created_at)}</div>
      <div class="badge">${s.state || "unknown"}</div>
    `;
    row.addEventListener("click", () => selectSession(s.id));
    sessionsList.appendChild(row);
  }
}

function dedupeKey(data) {
  const ts = data?.timestamp_ms ?? "";
  const sp = data?.speaker_uuid ?? "";
  return `${ts}|${sp}`;
}

function renderTranscripts() {
  if (!selectedSessionId) {
    header.style.display = "none";
    transcript.innerHTML = `<div class="muted">Select a session</div>`;
    recordingWrap.style.display = "none";
    return;
  }

  const session = sessionsById[selectedSessionId];
  header.style.display = "block";
  sessionTitle.textContent = selectedSessionId;
  sessionMeta.textContent = `Started: ${formatTimestamp(session?.created_at)} • State: ${session?.state || "unknown"}`;

  const items = transcriptsBySession[selectedSessionId] || [];
  if (items.length === 0) {
    transcript.innerHTML = `<div class="muted">Waiting for transcript data…</div>`;
    return;
  }

  // sort by timestamp_ms if present, else created_at
  const sorted = [...items].sort((a, b) => {
    const ta = a.data?.timestamp_ms ?? new Date(a.created_at).getTime();
    const tb = b.data?.timestamp_ms ?? new Date(b.created_at).getTime();
    return ta - tb;
  });

  transcript.innerHTML = "";
  for (const t of sorted) {
    const speaker = t.data?.speaker_name || "Unknown";
    const text = t.data?.transcription?.transcript || t.data?.transcript || "";
    const ts = t.data?.timestamp_ms ?? new Date(t.created_at).getTime();

    const div = document.createElement("div");
    div.className = "line";
    div.innerHTML = `
      <div class="lineTop">
        <div class="speaker">${escapeHtml(speaker)}</div>
        <div class="muted">${formatTimeFromMs(ts)}</div>
      </div>
      <div>${escapeHtml(text)}</div>
    `;
    transcript.appendChild(div);
  }

  transcript.scrollTop = transcript.scrollHeight;
}

async function loadInitial() {
  const [sessionsRes, transcriptsRes] = await Promise.all([
    fetch("/api/sessions"),
    fetch("/api/transcripts"),
  ]);

  const sessions = await sessionsRes.json();
  const transcripts = await transcriptsRes.json();

  sessionsById = {};
  for (const s of sessions) sessionsById[s.id] = s;

  transcriptsBySession = {};
  for (const t of transcripts) addTranscript(t);

  renderSessions();

  if (!selectedSessionId) {
    const mostRecent = Object.values(sessionsById).sort(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
    )[0];
    if (mostRecent) selectSession(mostRecent.id);
  }
}

function selectSession(id) {
  selectedSessionId = id;
  renderSessions();
  renderTranscripts();
  maybeLoadRecording();
}

function addTranscript(t) {
  const sid = t.app_session_id;
  if (!sid) return;

  if (!transcriptsBySession[sid]) transcriptsBySession[sid] = [];

  // simple dedupe based on timestamp_ms + speaker_uuid (same as the original intent)
  const key = dedupeKey(t.data);
  const exists = transcriptsBySession[sid].some((x) => dedupeKey(x.data) === key);
  if (!exists) transcriptsBySession[sid].push(t);
}

async function maybeLoadRecording() {
  const s = sessionsById[selectedSessionId];
  if (!s || s.state !== "ended") {
    recordingWrap.style.display = "none";
    return;
  }

  recordingWrap.style.display = "block";
  recordingWrap.querySelector(".muted").textContent = "Loading recording…";

  try {
    const res = await fetch(`/api/sessions/${selectedSessionId}/recording`);
    if (!res.ok) throw new Error("recording fetch failed");
    const data = await res.json();

    if (!data?.url) {
      recordingWrap.style.display = "none";
      return;
    }

    recording.src = data.url;
    recordingWrap.querySelector(".muted").textContent = "";
  } catch {
    recordingWrap.querySelector(".muted").textContent = "Failed to load recording";
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      case "'": return "&#039;";
      default: return c;
    }
  });
}

// ---------------------------
// SSE
// ---------------------------
const es = new EventSource("/stream");

es.onopen = () => setStatus("connected");
es.onerror = () => setStatus("disconnected");

es.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
  
    // ession created/updated from server-side DB events
    if (msg.source === "db" && msg.type === "session.created" && msg.session) {
      sessionsById[msg.session.id] = msg.session;
      renderSessions();
  
      // Optional: auto-select the first session if none selected yet
      if (!selectedSessionId) selectSession(msg.session.id);
      return;
    }
  
    if (msg.source === "db" && msg.type === "session.updated" && msg.session) {
      sessionsById[msg.session.id] = msg.session;
      renderSessions();
      if (msg.session.id === selectedSessionId) {
        renderTranscripts();
        maybeLoadRecording();
      }
      return;
    }
  
    // existing: live state changes (from attendee webhook)
    if (msg.source === "attendee" && msg.trigger === "bot.state_change") {
      const sid = msg.app_session_id;
      if (sid && sessionsById[sid] && msg.data?.new_state) {
        sessionsById[sid].state = msg.data.new_state;
        renderSessions();
        if (sid === selectedSessionId) {
          renderTranscripts();
          maybeLoadRecording();
        }
      }
      return;
    }
  
    // existing: live transcript
    if (msg.source === "attendee" && msg.trigger === "transcript.update") {
      const sid = msg.app_session_id;
      if (sid && msg.data) {
        addTranscript({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          app_session_id: sid,
          created_at: new Date().toISOString(),
          data: msg.data,
        });
        if (sid === selectedSessionId) renderTranscripts();
      }
      return;
    }
  
    // existing: refresh lists when Zoom signals start/stop
    if (
      msg.source === "zoom" &&
      (msg.event === "meeting.rtms_started" || msg.event === "meeting.rtms_stopped")
    ) {
      loadInitial().catch(() => {});
      return;
    }
  };

// init
loadInitial().catch((err) => {
  console.error(err);
});
