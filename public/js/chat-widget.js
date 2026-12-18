// ============================================
// PUBLICTIC - GLOBAL CHAT WIDGET (all pages)
// Self-contained: renders its own HTML, connects
// to Socket.io, loads conversations by role.
// SELLER: chats for their products
// ADMIN: all conversations on the platform
// CLIENT: their own conversations
// ============================================
(function () {
  let socket = null;
  let currentUser = null;
  let currentRoom = null;
  let conversations = [];
  let chatLoaded = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function mimeFromUrl(url) {
    const u = String(url || '').toLowerCase();
    if (/\.m4a$/.test(u)) return 'audio/mp4';
    if (/\.mp3$/.test(u)) return 'audio/mpeg';
    if (/\.weba$/.test(u)) return 'audio/webm';
    if (/\.wav$/.test(u)) return 'audio/wav';
    if (/\.oga$/.test(u) || /\.ogg$/.test(u)) return 'audio/ogg';
    if (/\.mp4$/.test(u)) return 'video/mp4';
    if (/\.webm$/.test(u)) return 'video/webm';
    if (/\.ogv$/.test(u)) return 'video/ogg';
    if (/\.mov$/.test(u)) return 'video/quicktime';
    if (/\.jpe?g$/.test(u)) return 'image/jpeg';
    if (/\.png$/.test(u)) return 'image/png';
    if (/\.gif$/.test(u)) return 'image/gif';
    if (/\.webp$/.test(u)) return 'image/webp';
    return '';
  }

  function mediaErrorHTML() {
    return '<div class="chat-media chat-media-err">Ntiyakinanze</div>';
  }

  function decorateMedia(root) {
    if (!root) return;
    root.querySelectorAll('video, audio, img').forEach((el) => {
      if (el.dataset.pbDeco) return;
      el.dataset.pbDeco = '1';
      if (el.tagName !== 'IMG') {
        const t = mimeFromUrl(el.getAttribute('src'));
        if (t) el.setAttribute('type', t);
        el.addEventListener('error', () => {
          const p = el.classList.contains('chat-media') ? el.parentElement : null;
          if (p && p.classList.contains('chat-media-wrap')) {
            el.style.display = 'none';
            const play = p.querySelector('.chat-media-play');
            if (play) play.style.display = 'none';
            if (!p.querySelector('.chat-media-err')) p.insertAdjacentHTML('beforeend', mediaErrorHTML());
          } else {
            el.outerHTML = mediaErrorHTML();
          }
        });
      } else {
        el.addEventListener('error', () => {
          el.style.display = 'none';
          if (el.parentElement && el.parentElement.classList.contains('chat-media-wrap') && !el.parentElement.querySelector('.chat-media-err')) {
            el.parentElement.insertAdjacentHTML('beforeend', mediaErrorHTML());
          }
        });
      }
    });
  }

  function pauseAllMedia() {
    document.querySelectorAll('#pbMessages video, #pbMessages audio, #pbMediaViewer video, #pbMediaViewer audio').forEach((el) => {
      try { el.pause(); } catch (e) { /* ignore */ }
    });
  }

  function getUser() {
    try { return JSON.parse(localStorage.getItem('user')); } catch (e) { return null; }
  }

  function getToken() { return localStorage.getItem('token'); }

  function attLabel(msg) {
    if (!msg || !msg.attachment) return '';
    const a = msg.attachment;
    if (a.type === 'image') return '[Ifoto]';
    if (a.type === 'video') return '[Video]';
    if (a.type === 'audio') return '[Ijwi]';
    if (a.type === 'file') return '[Dosiye]';
    return '';
  }

  function fmtTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  // ---------- DOM ----------
  function ensureDom() {
    if (document.getElementById('pbChatRoot')) return;
    const root = document.createElement('div');
    root.id = 'pbChatRoot';
    root.innerHTML = `
      <div id="pbChatWindow" class="pb-chat-window" style="display:none">
        <div class="pb-chat-header">
          <div class="flex items-center justify-between px-4 py-3 bg-ink-900 text-white rounded-t-2xl">
            <div class="flex items-center gap-2 min-w-0">
              <button id="pbBackBtn" onclick="window.__pbBackToList&&window.__pbBackToList()" class="text-white hover:bg-ink-800 rounded-lg p-1 transition" title="Subira" style="display:none">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/></svg>
              </button>
              <div class="min-w-0">
                <p class="font-bold text-sm truncate" id="pbChatTitle">Imbuga zituganira</p>
                <p class="text-xs text-white/60 truncate" id="pbChatSub"></p>
              </div>
            </div>
            <button onclick="window.__pbChatClose&&window.__pbChatClose()" class="text-white text-xl leading-none flex-shrink-0">&times;</button>
          </div>
        </div>
        <div id="pbConvList" class="pb-chat-convs" style="display:block"></div>
        <div id="pbThread" style="display:none">
          <div id="pbChatPref" class="chat-pref" style="display:none"></div>
          <div id="pbMessages" class="chat-messages"></div>
          <div class="chat-input-area">
            <input id="pbChatInput" type="text" placeholder="Andika ubutumwa...">
            <button id="pbChatAttach" class="chat-tool-btn" title="Ohereza ifoto cyangwa video">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M4 20h16M6 8a2 2 0 100-4 2 2 0 000 4z"/></svg>
            </button>
            <button id="pbChatMic" class="chat-tool-btn" title="Koherereza ijwi">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11a7 7 0 01-14 0m7 7v4m0-4a4 4 0 004-4m1-2a1 1 0 11-2 0m-3 0v3"/></svg>
            </button>
            <button id="pbChatSend" class="chat-send-btn">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
            </button>
          </div>
        </div>
      </div>
      <button id="pbChatToggle" class="chat-toggle" title="Live Chat">
        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
        <span id="pbChatBadge" class="pb-chat-badge" style="display:none">0</span>
      </button>
      <input id="pbChatFile" type="file" accept="image/*,video/*,audio/*,application/pdf,.pdf" style="display:none">`;
    document.body.appendChild(root);
    chatLoaded = true;

    // Open the fullscreen playable-media viewer when clicking a media bubble.
    root.addEventListener('click', (e) => {
      const t = e.target.closest('.pb-open-media');
      if (!t || !t.dataset.url) return;
      // If the click landed on a <video>/<audio> that has native controls,
      // let those controls handle it (pause/play) instead of the viewer.
      const el = e.target.closest('video, audio');
      if (el && el.controls) return;
      e.preventDefault();
      e.stopPropagation();
      openMedia(t.dataset.type, t.dataset.url, t.dataset.name);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMedia(); });

    document.getElementById('pbChatToggle').addEventListener('click', toggle);
    document.getElementById('pbChatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    document.getElementById('pbChatSend').addEventListener('click', send);
    document.getElementById('pbChatAttach').addEventListener('click', () => pickChatFile());
    document.getElementById('pbChatMic').addEventListener('click', toggleRecording);
    window.__pbChatClose = closeChat;
  }

  let pendingAttachment = null;
  let recorder = null;
  let recordingStart = 0;
  let recorderTimer = null;
  let chatStream = null;

  function prefBar() { return document.getElementById('pbChatPref'); }

  function setPref(html) {
    const el = prefBar();
    if (!el) return;
    el.innerHTML = html;
    el.style.display = html ? 'flex' : 'none';
  }

  function showPending() {
    if (!pendingAttachment) return setPref('');
    const label = pendingAttachment.type === 'image' ? 'Ifoto' : (pendingAttachment.type === 'video' ? 'Video' : (pendingAttachment.type === 'file' ? 'PDF' : 'Ijwi'));
    setPref(`<span class="chat-pref-chip">${label} <b>${esc(pendingAttachment.name || '')}</b>
      <button type="button" onclick="window.__pbClearAttach()" class="chat-pref-x" title="Kuraho">&times;</button></span>`);
  }

  window.__pbClearAttach = () => { pendingAttachment = null; showPending(); };

  // Upload a chat file (image / video / audio) to the server.
  async function uploadChatFile(file) {
    const body = new FormData();
    body.append('file', file);
    const res = await fetch('/api/upload/chat', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + getToken() },
      body
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload ntibyakunze');
    return data; // { success, url, type }
  }

  function pickChatFile() {
    const fi = document.getElementById('pbChatFile');
    if (!fi) return;
    fi.onchange = async () => {
      const f = fi.files && fi.files[0];
      fi.value = '';
      if (!f) return;
      try {
        setPref('<span class="chat-pref-chip">Kupakira...</span>');
        const data = await uploadChatFile(f);
        pendingAttachment = { type: data.type, url: data.url, name: f.name || '' };
        showPending();
      } catch (err) {
        setPref(`<span class="chat-pref-chip chat-pref-err">${esc(err.message || 'Byanze kupakira')}</span>`);
        setTimeout(() => showPending(), 2500);
      }
    };
    fi.click();
  }

  function stopRecordingStream() {
    if (chatStream) { chatStream.getTracks().forEach(t => t.stop()); chatStream = null; }
  }

  function resetRecorderUI() {
    clearInterval(recorderTimer);
    recorderTimer = null;
  }

  function toggleRecording() {
    if (recorder) return stopRecording();
    const Constraints = { audio: true };
    navigator.mediaDevices.getUserMedia(Constraints).then((stream) => {
      chatStream = stream;
      const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = () => {
        resetRecorderUI();
        stopRecordingStream();
        setPref('<span class="chat-pref-chip chat-pref-err">Byanze kurekora</span>');
        setTimeout(() => showPending(), 2500);
      };
      recorder.onstop = async () => {
        resetRecorderUI();
        const duration = Math.round((Date.now() - recordingStart) / 1000);
        const type = (recorder.mimeType || '').split(';')[0] || 'audio/webm';
        const blob = new Blob(chunks, { type });
        const finished = recorder;
        recorder = null;
        stopRecordingStream();
        if (!finished || blob.size < 100) {
          setPref('<span class="chat-pref-chip chat-pref-err">Nta ijwi ryanditswe</span>');
          setTimeout(() => showPending(), 2500);
          return;
        }
        const ext = type.indexOf('mp4') !== -1 ? 'm4a' : (type.indexOf('ogg') !== -1 ? 'ogg' : 'webm');
        const file = new File([blob], 'ijwi-' + Date.now() + '.' + ext, { type });
        try {
          setPref('<span class="chat-pref-chip">Kupakira ijwi...</span>');
          const data = await uploadChatFile(file);
          if (currentRoom && socket) {
            sendSocket({ type: 'audio', url: data.url, name: file.name, duration });
          }
          setPref('');
          if (pendingAttachment) showPending();
        } catch (err) {
          setPref(`<span class="chat-pref-chip chat-pref-err">${esc(err.message || 'Byanze')}</span>`);
          setTimeout(() => showPending(), 2500);
        }
      };
      recordingStart = Date.now();
      try {
        // timeslice (250ms) ensures data is collected during recording so short
        // recordings produce a real, playable blob instead of an empty container.
        recorder.start(250);
      } catch (e) {
        recorder = null;
        stopRecordingStream();
        setPref(`<span class="chat-pref-chip chat-pref-err">${esc(e.message || 'Byanze gukomeza')}</span>`);
        setTimeout(() => showPending(), 2500);
        return;
      }
      setPref(`<span class="chat-pref-chip chat-pref-rec"><span class="rec-dot"></span> Kurekora... ${fmtDur(0)} <button type="button" onclick="window.__pbStopRec()" class="chat-pref-x">Reka</button></span>`);
      recorderTimer = setInterval(() => {
        const s = Math.round((Date.now() - recordingStart) / 1000);
        setPref('<span class="chat-pref-chip chat-pref-rec"><span class="rec-dot"></span> Kurekora... <b class="rec-time">' + fmtDur(s) + '</b> <button type="button" onclick="window.__pbStopRec()" class="chat-pref-x">Reka</button></span>');
      }, 1000);
    }).catch(() => {
      stopRecordingStream();
      setPref(`<span class="chat-pref-chip chat-pref-err">Ntabwo mike ikorana</span>`);
      setTimeout(() => showPending(), 2500);
    });
  }

  window.__pbStopRec = () => { if (recorder) { try { recorder.stop(); } catch (e) { } } };

  function fmtDur(sec) {
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function sendSocket(msg) {
    socket.emit('chat:send', {
      room: currentRoom,
      fromId: currentUser ? currentUser.id : null,
      fromName: currentUser ? currentUser.name : 'Member',
      fromRole: currentUser ? currentUser.role : 'CLIENT',
      avatar: currentUser ? (currentUser.avatar || '') : '',
      text: msg.text || '',
      attachment: msg.attachment || null
    });
  }

  function toggle() {
    const win = document.getElementById('pbChatWindow');
    if (!win) return;
    const hidden = win.style.display === 'none';
    win.style.display = hidden ? 'flex' : 'none';
    win.style.flexDirection = 'column';
    if (hidden && !conversations.length) loadConversations();
    if (!hidden) markBadge(0);
  }

  function closeChat() {
    const win = document.getElementById('pbChatWindow');
    if (win) win.style.display = 'none';
    pauseAllMedia();
    if (currentRoom && socket) socket.emit('chat:history', { room: currentRoom });
  }

  function markBadge(n) {
    const b = document.getElementById('pbChatBadge');
    if (!b) return;
    if (n > 0) { b.style.display = 'flex'; b.textContent = n > 99 ? '99+' : n; }
    else b.style.display = 'none';
  }

  // ---------- Data ----------
  async function loadConversations() {
    const list = document.getElementById('pbConvList');
    if (!list) return;
    list.innerHTML = '<div class="text-center py-8 text-gray-400 text-sm">Kurura ikiganiro...</div>';
    try {
      const res = await fetch('/api/chat/conversations', {
        headers: { 'Authorization': 'Bearer ' + getToken() }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      conversations = data.conversations || [];
      renderConversations(list);
    } catch (err) {
      console.error('Chat conversations:', err);
      list.innerHTML = '<div class="text-center py-8 text-gray-400 text-sm">Ntabwo habonetse ikiganiro.</div>';
    }
  }

  function renderConversations(list) {
    if (!conversations.length) {
      list.innerHTML = '<div class="text-center py-8 text-gray-400 text-sm">Nta kiganiro. Andika umuturage use uyu munsi!</div>';
      return;
    }
    list.innerHTML = conversations.map(c => {
      const p = c.product || {};
      const img = p.imageUrl || '';
      const last = c.lastMessage || {};
      const sellerName = (c.product && c.product.user && (c.product.user.businessName || c.product.user.name)) || 'Umucuruzi';
      const isGlobal = c.isGlobal || c.room === 'global';
      const badge = isGlobal
        ? `<div class="w-11 h-11 rounded-lg bg-gradient-to-br from-ink-800 to-brand-700 text-white flex items-center justify-center flex-shrink-0">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
          </div>`
        : (img
            ? `<img src="${esc(img)}" class="w-11 h-11 rounded-lg object-cover flex-shrink-0">`
            : `<div class="w-11 h-11 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center font-bold flex-shrink-0">${esc((p.name || 'P').charAt(0))}</div>`);
      return `
        <div class="pb-conv" onclick="window.__pbOpenConv('${esc(c.room)}')" style="cursor:pointer">
          <div class="flex items-center gap-3 p-3 hover:bg-gray-50 border-b border-gray-100 transition">
            ${badge}
            <div class="min-w-0 flex-1">
              <div class="flex justify-between items-baseline">
                <p class="font-semibold text-gray-800 text-sm truncate">${esc(p.name || 'Igicuruzwa')}${isGlobal ? ' <span class="text-[10px] text-brand-600 font-bold">RUSANGE</span>' : ''}</p>
                <span class="text-[10px] text-gray-400 flex-shrink-0">${last.time ? fmtTime(last.time) : ''}</span>
              </div>
              <p class="text-xs text-gray-500 truncate"><span class="text-gray-700 font-medium">${esc(last.fromName || '')}:</span> ${attLabel(last) || esc(last.text || 'Nta makuru')}</p>
              ${isGlobal ? '<p class="text-[10px] text-brand-700">Umubare w\'abakoresha</p>' : `<p class="text-[10px] text-brand-600">${esc(sellerName)}</p>`}
            </div>
          </div>
        </div>`;
    }).join('');
  }

  function openConv(room) {
    currentRoom = room;
    const conv = conversations.find(c => c.room === room);
    const p = conv && conv.product || {};
    document.getElementById('pbConvList').style.display = 'none';
    document.getElementById('pbThread').style.display = 'flex';
    document.getElementById('pbThread').style.flexDirection = 'column';
    document.getElementById('pbChatTitle').textContent = p.name || 'Igicuruzwa';
    const sub = document.getElementById('pbChatSub');
    if (sub) {
      if (room === 'global') {
        sub.textContent = 'Abakoresha bose - Kigali group';
      } else if (currentUser && currentUser.role === 'ADMIN') {
        const s = p.user ? (p.user.businessName || p.user.name) : '';
        sub.textContent = s ? 'Umucuruzi: ' + s : 'Ikiganiro cyose';
      } else {
        sub.textContent = (conv && conv.participants && conv.participants.length ? conv.participants.join(', ') : '') + ' | Andika ibyawe';
      }
    }

    const msgs = document.getElementById('pbMessages');
    msgs.innerHTML = '<div class="text-center py-6 text-gray-400 text-sm">Kurura...</div>';
    if (socket) socket.emit('chat:history', { room }, (history) => {
      if (room === 'global') renderGlobalMessages(msgs, history || []);
      else renderMessages(msgs, history || []);
    });
    if (socket) socket.emit('join', { room });
    setTimeout(() => { const i = document.getElementById('pbChatInput'); if (i) i.focus(); }, 150);
  }

  function backToList() {
    currentRoom = null;
    pauseAllMedia();
    document.getElementById('pbThread').style.display = 'none';
    document.getElementById('pbConvList').style.display = 'block';
    document.getElementById('pbChatTitle').textContent = 'Imbuga zituganira';
    renderConversations(document.getElementById('pbConvList'));
  }

  function renderMessages(box, messages) {
    if (!box) return;
    if (!messages.length) {
      box.innerHTML = '<p class="text-center text-xs text-gray-400 py-4">Nta ubutumwa ubu. Andika bwa mbere!</p>';
      return;
    }
    box.innerHTML = messages.map(m => messageRowHTML(m)).join('');
    decorateMedia(box);
    box.scrollTop = box.scrollHeight;
  }

  function avatarHTML(name, avatarUrl, size) {
    const UI = window.PublisticUserUI || {};
    const bubbleSize = size || 24;
    if (UI.avatar) return UI.avatar({ name: name, avatar: avatarUrl }, { size: bubbleSize, fallback: '?' });
    const letter = (name && name.charAt(0)) ? name.charAt(0).toUpperCase() : '?';
    return '<div style="width:' + bubbleSize + 'px;height:' + bubbleSize + 'px;border-radius:50%;background:#6366f1;color:#fff;display:flex;align-items:center;justify-content:center;font-size:' + Math.floor(bubbleSize * 0.5) + 'px;font-weight:700;flex-shrink:0">' + esc(letter) + '</div>';
  }

  function roleLabel(m) {
    const UI = window.PublisticUserUI || {};
    return UI.roleMeta ? UI.roleMeta(m.fromRole).label : (m.fromRole || 'Member');
  }

  function attachmentHTML(att) {
    if (!att || att.url === undefined) return '';
    const url = att.url;
    if (att.type === 'image') {
      return '<div class="chat-media-wrap pb-open-media" data-type="image" data-url="' + esc(url) + '" data-name="' + esc(att.name || '') + '" title="Rambura ifoto">'
        + '<img src="' + esc(url) + '" class="chat-media chat-media-img" loading="lazy" style="max-width:230px;max-height:230px">'
        + '<span class="chat-media-zoom"><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-4.35-4.35M11 8v6m-3-3h6m3-8a7 7 0 11-14 0 7 7 0 0114 0z"/></svg></span>'
        + '</div>';
    }
    if (att.type === 'video') {
      const mt = mimeFromUrl(url);
      return '<div class="chat-media-wrap pb-open-media" data-type="video" data-url="' + esc(url) + '" data-name="' + esc(att.name || '') + '" title="Kina video" style="cursor:pointer">'
        + '<video src="' + esc(url) + '"' + (mt ? ' type="' + esc(mt) + '"' : '') + ' class="chat-media chat-media-video" autoplay muted playsinline preload="auto" style="max-width:230px;max-height:200px"></video>'
        + '<span class="chat-media-play"><svg class="w-7 h-7" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>'
        + '</div>';
    }
    if (att.type === 'audio') {
      const mt = mimeFromUrl(url);
      const dur = typeof att.duration === 'number' ? ' <span class="chat-audio-dur">' + fmtDur(att.duration) + '</span>' : '';
      return '<div class="chat-audio-wrap">'
        + '<div class="chat-media-wrap pb-open-media" data-type="audio" data-url="' + esc(url) + '" data-name="' + esc(att.name || '') + '" title="Kura ijwi" style="cursor:pointer">'
        + '<audio src="' + esc(url) + '"' + (mt ? ' type="' + esc(mt) + '"' : '') + ' class="chat-media chat-media-audio" controls preload="metadata"></audio>'
        + '</div>'
        + dur
        + '</div>';
    }
    if (att.type === 'file') {
      return '<a href="' + esc(url) + '" target="_blank" download class="chat-file-attach flex items-center gap-2 p-2 rounded-lg border border-gray-200 hover:bg-gray-50 transition text-sm text-gray-700" style="max-width:260px"><svg class="w-5 h-5 text-red-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg><span class="truncate">' + esc(att.name || 'Document.pdf') + '</span></a>';
    }
    return '';
  }

  function messageRowHTML(m) {
    const UI = window.PublisticUserUI || {};
    const mine = isMyMessage(m);
    const label = roleLabel(m);
    const roleTag = UI.roleBadge
      ? UI.roleBadge(m.fromRole, { className: 'opacity-80' })
      : (label ? '<span class="opacity-70">' + esc(label) + '</span>' : '');
    const nameRow = '<p class="text-xs font-semibold ' + (mine ? 'text-white/90' : 'text-gray-400') + ' mb-0.5 flex items-center gap-1.5 flex-wrap">' + esc(m.fromName || '') + roleTag + '</p>';
    const body = (m.text ? '<p>' + esc(m.text) + '</p>' : '') + attachmentHTML(m.attachment);
    const time = '<p class="text-[10px] ' + (mine ? 'text-white/90' : 'text-gray-400') + ' text-right mt-0.5">' + fmtTime(m.time) + '</p>';
    return `
      <div class="chat-message ${mine ? 'sent' : 'received'}" style="display:flex;gap:8px;align-items:flex-start">
        ${avatarHTML(m.fromName, m.avatar)}
        <div class="min-w-0 flex-1">
          ${nameRow}
          ${body}
          ${time}
        </div>
      </div>`;
  }

  function renderGlobalMessages(box, messages) {
    if (!box) return;
    if (!messages.length) {
      box.innerHTML = '<p class="text-center text-xs text-gray-400 py-4">Nta ubutumwa ubu. Andika bwa mbere muri group!</p>';
      return;
    }
    box.innerHTML = messages.map(m => messageRowHTML(m)).join('');
    decorateMedia(box);
    box.scrollTop = box.scrollHeight;
  }

  function send() {
    const input = document.getElementById('pbChatInput');
    if (!input || !currentRoom) return;
    const text = input.value.trim();
    const att = pendingAttachment;
    if (!text && !att) return;

    if (!socket) { alert('Chat ntibonetse ubu.'); return; }

    sendSocket({ text: text || '', attachment: att || null });
    input.value = '';
    pendingAttachment = null;
    showPending();
    input.focus();
  }

  function appendMessage(msg) {
    const box = document.getElementById('pbMessages');
    if (!box || document.getElementById('pbThread').style.display === 'none') return;
    if (currentRoom && msg.room === currentRoom) {
      const placeholder = box.querySelector('p.text-center');
      if (placeholder) placeholder.remove();
      box.insertAdjacentHTML('beforeend', messageRowHTML(msg));
      decorateMedia(box);
      box.scrollTop = box.scrollHeight;
    } else {
      // Unread badge for message in another room
      markBadge((parseInt(document.getElementById('pbChatBadge').textContent || '0', 10) || 0) + 1);
    }
  }

  function isMyMessage(msg) {
    if (currentUser && currentUser.id && msg.fromId) return msg.fromId === currentUser.id;
    return msg.fromName && currentUser && msg.fromName === currentUser.name;
  }

  function initSocket() {
    if (typeof io === 'undefined') { console.warn('Socket.io not loaded'); return; }
    try {
      socket = io({ auth: { token: getToken() || '' } });
      socket.on('connect', () => {
        if (currentUser) {
          if (currentUser.role === 'SELLER') socket.emit('join', { room: 'seller-' + currentUser.id });
          if (currentUser.role === 'ADMIN') socket.emit('join', { room: 'admin' });
          socket.emit('join', { room: 'global' });
        }
      });
      socket.on('chat:message', (msg) => appendMessage(msg));
      socket.on('chat:notification', (n) => {
        markBadge((parseInt(document.getElementById('pbChatBadge').textContent || '0', 10) || 0) + (n.count || 1));
      });
    } catch (err) {
      console.error('Chat socket init:', err);
    }
  }

  function init() {
    currentUser = getUser();
    if (!currentUser || !getToken()) return; // only for logged-in users
    ensureDom();
    initSocket();
  }

  // ---------- Playable media viewer (fullscreen lightbox) ----------
  function openMedia(type, url, name) {
    let viewer = document.getElementById('pbMediaViewer');
    if (!viewer) {
      viewer = document.createElement('div');
      viewer.id = 'pbMediaViewer';
      viewer.className = 'pb-media-viewer';
      viewer.style.display = 'none';
      viewer.innerHTML = '<button class="pb-media-close" type="button" title="Funga">&times;</button><div class="pb-media-stage"></div>';
      document.body.appendChild(viewer);
      viewer.querySelector('.pb-media-close').addEventListener('click', (e) => { e.stopPropagation(); closeMedia(); });
      viewer.querySelector('.pb-media-stage').addEventListener('click', (e) => e.stopPropagation());
      viewer.addEventListener('click', () => closeMedia());
    }
    const stage = viewer.querySelector('.pb-media-stage');
    let inner = '';
    if (type === 'image') {
      inner = '<img src="' + esc(url) + '" alt="' + esc(name || '') + '">';
    } else if (type === 'video') {
      const mt = mimeFromUrl(url);
      inner = '<video src="' + esc(url) + '"' + (mt ? ' type="' + esc(mt) + '"' : '') + ' controls autoplay playsinline></video>';
    } else if (type === 'audio') {
      const mt = mimeFromUrl(url);
      inner = '<div class="pb-audio-player"><audio src="' + esc(url) + '"' + (mt ? ' type="' + esc(mt) + '"' : '') + ' controls autoplay></audio></div>';
    }
    stage.innerHTML = inner;
    decorateMedia(stage);
    viewer.style.display = 'flex';
  }

  function closeMedia() {
    const viewer = document.getElementById('pbMediaViewer');
    if (!viewer) return;
    pauseAllMedia();
    viewer.style.display = 'none';
    const stage = viewer.querySelector('.pb-media-stage');
    if (stage) stage.innerHTML = '';
  }

  // expose for inline onclick handlers
  window.__pbOpenConv = openConv;
  window.__pbBackToList = backToList;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();