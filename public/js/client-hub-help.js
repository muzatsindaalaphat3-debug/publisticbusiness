(function () {
  const state = {
    tab: 'quick',
    settings: null,
    settingsPromise: null,
    tickets: null,
    aiHistory: [],
    aiBusy: false,
    conversationId: localStorage.getItem('pb_hub_ai_convo_v1') || ''
  };

  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function getUser() {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (_) { return null; }
  }

  function token() {
    return localStorage.getItem('token') || '';
  }

  function authHeaders(json) {
    const headers = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (token()) headers.Authorization = 'Bearer ' + token();
    return headers;
  }

  function toast(message, type) {
    const box = document.getElementById('hubToastContainer');
    if (!box) return;
    const el = document.createElement('div');
    const tone = type === 'error' ? 'bg-red-500' : type === 'success' ? 'bg-emerald-500' : 'bg-slate-900';
    el.className = `${tone} text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold`;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function icon(name, className) {
    if (window.IconLoader && typeof window.IconLoader.icon === 'function') {
      return window.IconLoader.icon(name).replace('class="icon"', `class="${className || 'w-5 h-5'}"`);
    }
    return '';
  }

  function applyIcons(root) {
    if (window.IconLoader && typeof window.IconLoader.apply === 'function') {
      window.IconLoader.apply(root || document.getElementById('hubHelpModal') || document.body);
    }
  }

  function newConversationId() {
    return 'hub' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function conversationId() {
    if (!state.conversationId) {
      state.conversationId = newConversationId();
      localStorage.setItem('pb_hub_ai_convo_v1', state.conversationId);
    }
    return state.conversationId;
  }

  function loadSettings() {
    if (state.settings) return Promise.resolve(state.settings);
    if (state.settingsPromise) return state.settingsPromise;
    state.settingsPromise = fetch('/api/client/settings')
      .then((res) => res.json())
      .then((data) => {
        const map = {};
        (data.settings || []).forEach((setting) => { map[setting.key] = setting.value; });
        state.settings = map;
        return map;
      })
      .catch(() => {
        state.settings = {};
        return state.settings;
      })
      .finally(() => { state.settingsPromise = null; });
    return state.settingsPromise;
  }

  function pick(map, keys) {
    for (const key of keys) {
      if (map && map[key]) return String(map[key]).trim();
    }
    return '';
  }

  function contactInfo() {
    const map = state.settings || {};
    return {
      phone: pick(map, ['supportPhone', 'contactPhone', 'phone', 'support_phone', 'contact_phone', 'footer_phone']),
      email: pick(map, ['supportEmail', 'contactEmail', 'support_email', 'contact_email', 'footer_email']),
      whatsapp: pick(map, ['supportWhatsapp', 'contactWhatsapp', 'whatsapp', 'support_whatsapp', 'contact_whatsapp']),
      address: pick(map, ['footer_address', 'contactAddress', 'address']),
      hours: pick(map, ['support_hours', 'supportHours', 'contact_hours'])
    };
  }

  function digits(value) {
    return String(value || '').replace(/[^0-9]/g, '');
  }

  const TABS = [
    { id: 'quick', label: 'Vuba', icon: 'sparkles' },
    { id: 'ai', label: 'Publistic AI', icon: 'robot' },
    { id: 'contact', label: 'Twandikire', icon: 'phone' },
    { id: 'tickets', label: 'Ibyifuzo byawe', icon: 'card' }
  ];

  const FAQS = [
    {
      q: 'Nigute nsaba cyangwa ngura igicuruzwa muri Client Hub?',
      a: 'Kanda ku gicuruzwa urebe ibisobanuro, hanyuma ukoreshe "Saba cyangwa gura". Hitamo "Gura" niba ushaka kugura ako kanya cyangwa "Saba" niba ushaka kubaza ibijyanye n\'igicuruzwa, shyiramo ingano n\'ubutumwa, ukande "Ohereza icyifuzo". Umucuruzi azakumenyesha uko mwahura.'
    },
    {
      q: 'Nigute nshyira aho ndi kugira ngo mbone ibicuruzwa biri hafi?',
      a: 'Kanda buto "Nkora hano (GPS)" hejuru y\'umukandara wa Client Hub, wemere browser kubona aho uri. Ibyo bidafashije, hitamo akarere kawe mu ipaji ya Marketplace. Aho uri nikimenyekana, "Most seen aho uri" izakwereka ibicuruzwa abakiriya bari hafi yawe bareba cyane.'
    },
    {
      q: 'Kwishyura bikorwa gute?',
      a: 'Kwishyura bikorwa mu buryo bwemejwe n\'umucuruzi, ahanini mobile money (MTN MoMo cyangwa Airtel Money) cyangwa cash. Muri Client Hub usaba cyangwa ugura, umucuruzi akagusubiza n\'amabwiriza y\'ubwishyu. Ntukishyure uwo utigeze uhuza n\'ubuyobozi bwa Publistic.'
    },
    {
      q: 'Nigute nkurikira umucuruzi cyangwa nkunda igicuruzwa?',
      a: 'Kanda "Follow" ku mucuruzi cyangwa "Like" ku gicuruzwa. Ibyo ukunze urabisanga muri Favorites, n\'ibicuruzwa bishya by\'abacuruzi ukurikira bikagaragara mu gice "Biva ku bacuruzi ukurikira" kuri Client Hub.'
    },
    {
      q: 'Comment na Share bikora gute?',
      a: 'Fungura igicuruzwa ukande "Comment" wandike igitekerezo cyawe; umucuruzi ahita abona ubutumwa. "Share" ikwemerera kohereza link y\'igicuruzwa kuri WhatsApp, Facebook, X cyangwa ukayikoporora. Umubare w\'ababonye n\'abasangije ugaragara kuri Client Hub.'
    },
    {
      q: 'Nabuze ijambobanga cyangwa konti yanjye ifunze, nkora iki?',
      a: 'Koresha "Wibagiwe ijambobanga" ku ipaji yo kwinjira. Ntibikunda, fungura ticket hano cyangwa uvugane n\'ubufasha kuri telefone/WhatsApp. Umuyobozi ashobora kukugarurira konti mu buryo butekanye.'
    }
  ];

  function renderShell() {
    const tabsEl = document.getElementById('hubHelpTabs');
    if (tabsEl) {
      tabsEl.innerHTML = TABS.map((tab) => `
        <button data-help-tab="${tab.id}" class="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition ${state.tab === tab.id ? 'bg-brand-600 text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
          ${icon(tab.icon, 'w-4 h-4')} ${tab.label}
        </button>`).join('');
    }
    const body = document.getElementById('hubHelpBody');
    if (!body) return;
    if (state.tab === 'ai') body.innerHTML = aiView();
    else if (state.tab === 'contact') body.innerHTML = contactView();
    else if (state.tab === 'tickets') body.innerHTML = ticketsView();
    else body.innerHTML = quickView();
    applyIcons(body);

    if (state.tab === 'ai') {
      renderAiMessages();
      setTimeout(() => {
        const input = document.getElementById('hubAiQuestion');
        if (input) input.focus();
      }, 120);
    }
    if (state.tab === 'tickets' && token()) loadTickets();
  }

  function quickView() {
    const user = getUser();
    const name = user && (user.name || user.businessName) ? String(user.name || user.businessName).split(' ')[0] : '';
    return `
      <div class="space-y-5">
        <div class="rounded-2xl bg-gradient-to-r from-brand-600 to-violet-600 text-white p-5">
          <p class="text-xs font-bold uppercase tracking-wide text-white/70">Help Center</p>
          <h3 class="text-xl font-extrabold mt-1">${name ? `Muraho ${esc(name)}!` : 'Muraho!'} Ukeneye iki?</h3>
          <p class="text-sm text-white/80 mt-1">Hitamo uburyo bworoshye bwo kubona ubufasha ku bijyanye n\'isoko, ibicuruzwa cyangwa konti yawe.</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button onclick="switchHubHelpTab('ai')" class="text-left rounded-2xl border border-brand-200 bg-brand-50 hover:bg-brand-100 p-4 transition">
            <span class="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center mb-3">${icon('robot', 'w-5 h-5')}</span>
            <p class="font-extrabold text-slate-900">Baza Publistic AI</p>
            <p class="text-xs text-slate-600 mt-1">Amakuru ku isoko, kwishyura, kugura no gucuruza &mdash; ako kanya.</p>
          </button>
          <button onclick="switchHubHelpTab('tickets')" class="text-left rounded-2xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 p-4 transition">
            <span class="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center mb-3">${icon('card', 'w-5 h-5')}</span>
            <p class="font-extrabold text-slate-900">Fungura icyifuzo</p>
            <p class="text-xs text-slate-600 mt-1">Ohereza ikibazo ku buyobozi, urebe igisubizo n\'intera byateye.</p>
          </button>
          <button onclick="switchHubHelpTab('contact')" class="text-left rounded-2xl border border-amber-200 bg-amber-50 hover:bg-amber-100 p-4 transition">
            <span class="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center mb-3">${icon('phone', 'w-5 h-5')}</span>
            <p class="font-extrabold text-slate-900">Vugana n\'ubufasha</p>
            <p class="text-xs text-slate-600 mt-1">Telefone, WhatsApp cyangwa email &mdash; duhamagara.</p>
          </button>
          <a href="/client" class="text-left rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 p-4 transition">
            <span class="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center mb-3">${icon('store', 'w-5 h-5')}</span>
            <p class="font-extrabold text-slate-900">Marketplace yuzuye</p>
            <p class="text-xs text-slate-600 mt-1">Shakisha ibicuruzwa, abacuruzi n\'ibindi bikorwa byose.</p>
          </a>
        </div>

        <div>
          <div class="flex items-center justify-between gap-2 mb-2">
            <h4 class="font-extrabold text-slate-900 flex items-center gap-2">${icon('message', 'w-5 h-5 text-brand-600')} Ibibazo bikunze kubazwa</h4>
            <a href="/client#help" class="text-xs font-bold text-brand-600 hover:text-brand-800">Help yuzuye &rarr;</a>
          </div>
          <div class="space-y-2">
            ${FAQS.map((faq) => `
              <details class="faq-item">
                <summary>${esc(faq.q)}</summary>
                <p class="text-sm text-slate-600 mt-2 pt-2">${esc(faq.a)}</p>
              </details>`).join('')}
          </div>
        </div>

        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex items-start gap-2">
          ${icon('lock', 'w-4 h-4 text-slate-500 flex-shrink-0')}
          <p>Ntukigeze utanga ijambobanga cyangwa PIN ya mobile money ku muntu utigeze uhuza n'ubuyobozi bwa Publistic. Buri ticket yoherejwe hano ihita iboneka ku buyobozi.</p>
        </div>
      </div>`;
  }

  function contactView() {
    const info = contactInfo();
    const phone = info.phone;
    const whatsapp = digits(info.whatsapp || info.phone);
    const email = info.email;
    return `
      <div class="space-y-4">
        <div>
          <h3 class="text-lg font-extrabold text-slate-900">Twandikire cyangwa tuvugishe</h3>
          <p class="text-sm text-slate-500">Turi hano kugufasha kuva ku munsi ku munsi. Hitamo uburyo bukurushijeho.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          ${whatsapp ? `
            <a href="https://wa.me/${esc(whatsapp)}" target="_blank" rel="noopener" class="flex items-center gap-3 rounded-2xl bg-green-500 hover:bg-green-600 text-white p-4 transition">
              <span class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">${icon('whatsapp', 'w-5 h-5')}</span>
              <span><span class="block font-extrabold text-sm">WhatsApp</span><span class="block text-xs text-white/80">${esc(info.whatsapp || phone)}</span></span>
            </a>` : ''}
          ${phone ? `
            <a href="tel:${esc(phone)}" class="flex items-center gap-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white p-4 transition">
              <span class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">${icon('phone', 'w-5 h-5')}</span>
              <span><span class="block font-extrabold text-sm">Hamagara</span><span class="block text-xs text-white/80">${esc(phone)}</span></span>
            </a>` : ''}
          ${email ? `
            <a href="mailto:${esc(email)}" class="flex items-center gap-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white p-4 transition">
              <span class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">${icon('message', 'w-5 h-5')}</span>
              <span><span class="block font-extrabold text-sm">Email</span><span class="block text-xs text-white/80 break-all">${esc(email)}</span></span>
            </a>` : ''}
          <a href="/client" class="flex items-center gap-3 rounded-2xl bg-white border border-slate-200 hover:border-brand-300 text-slate-800 p-4 transition">
            <span class="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">${icon('chat', 'w-5 h-5')}</span>
            <span><span class="block font-extrabold text-sm">Chat mu isoko</span><span class="block text-xs text-slate-500">Vugana n'umucuruzi ku gicuruzwa</span></span>
          </a>
        </div>
        ${info.address || info.hours ? `
          <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-600 space-y-1">
            ${info.address ? `<p class="flex items-center gap-2">${icon('mapPin', 'w-4 h-4 text-slate-400')} ${esc(info.address)}</p>` : ''}
            ${info.hours ? `<p class="flex items-center gap-2">${icon('clock', 'w-4 h-4 text-slate-400')} ${esc(info.hours)}</p>` : ''}
          </div>` : ''}
        <div class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p class="font-extrabold text-emerald-900 text-sm">Icyifuzo kibonetse ku buyobozi</p>
            <p class="text-xs text-emerald-700 mt-0.5">Andika ikibazo cyawe, turasubiza vuba.</p>
          </div>
          <button onclick="switchHubHelpTab('tickets')" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition">Fungura ticket</button>
        </div>
      </div>`;
  }

  function statusBadge(status) {
    const value = String(status || '').toLowerCase();
    if (value === 'resolved' || value === 'replied' || value === 'closed') {
      return '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-extrabold uppercase">Yasubijwe</span>';
    }
    return '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-extrabold uppercase">Itegereje</span>';
  }

  function ticketsView() {
    const user = getUser();
    if (!token() || !user) {
      return `
        <div class="space-y-4">
          <div class="rounded-2xl bg-brand-50 border border-brand-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div class="flex items-start gap-2">
              ${icon('lock', 'w-5 h-5 text-brand-600 flex-shrink-0')}
              <div>
                <p class="font-extrabold text-brand-900 text-sm">Ufite konti? Injira ukurikire ibyifuzo byawe.</p>
                <p class="text-xs text-brand-700 mt-0.5">Nk'umushyitsi ushobora kohereza ikibazo; igisubizo kizagera kuri email yawe.</p>
              </div>
            </div>
            <div class="flex gap-2 flex-shrink-0">
              <a href="/login?redirect=/client/hub" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold">Injira</a>
              <a href="/register" class="px-3.5 py-2 rounded-xl bg-white border border-brand-200 text-brand-700 text-sm font-bold">Fungura konti</a>
            </div>
          </div>

          <form id="hubTicketForm" onsubmit="submitHubTicket(event)" class="rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <h3 class="font-extrabold text-slate-900 flex items-center gap-2">${icon('message', 'w-5 h-5 text-brand-600')} Fungura ikibazo</h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input id="hubGuestName" type="text" maxlength="120" required placeholder="Amazina yawe" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">
              <input id="hubGuestEmail" type="email" maxlength="160" required placeholder="Email yawe" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">
            </div>
            <input id="hubTicketSubject" type="text" maxlength="160" required placeholder="Insanganyamatsiko (urugero: Ntabwo nshobora kugura)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">
            <textarea id="hubTicketMessage" required maxlength="5000" rows="4" placeholder="Sobanura ikibazo cyawe mu magambo..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50"></textarea>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-[11px] text-slate-400">Ntukigeze utanga ijambobanga cyangwa PIN ya mobile money.</p>
              <button type="submit" class="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2">${icon('send', 'w-4 h-4')} Ohereza</button>
            </div>
          </form>
        </div>`;
    }

    const name = user.name || user.businessName || '';
    const tickets = state.tickets;
    return `
      <div class="space-y-4">
        <form id="hubTicketForm" onsubmit="submitHubTicket(event)" class="rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h3 class="font-extrabold text-slate-900 flex items-center gap-2">${icon('message', 'w-5 h-5 text-brand-600')} Fungura ikibazo gishya</h3>
          <input id="hubTicketSubject" type="text" maxlength="160" required placeholder="Insanganyamatsiko (urugero: Ntabwo nshobora kugura)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">
          <textarea id="hubTicketMessage" required maxlength="5000" rows="4" placeholder="Sobanura ikibazo cyawe mu magambo..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50"></textarea>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] text-slate-400">Turasubiza kuri ${esc(user.email || 'email yawe')} no muri iyi paji.</p>
            <button type="submit" class="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold flex items-center gap-2">${icon('send', 'w-4 h-4')} Ohereza</button>
          </div>
        </form>

        <div>
          <div class="flex items-center justify-between mb-2">
            <h4 class="font-extrabold text-slate-900 text-sm">Ibyifuzo byawe</h4>
            <button onclick="loadHubTickets(true)" class="text-xs font-bold text-brand-600 hover:text-brand-800 flex items-center gap-1">${icon('refresh', 'w-3.5 h-3.5')} Refresh</button>
          </div>
          <div id="hubTicketList" class="space-y-2">
            ${tickets === null
              ? '<div class="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-400">Kurura ibyifuzo...</div>'
              : tickets.length
                ? tickets.map(ticketRow).join('')
                : '<div class="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">Nta cyifuzo urafungura. Koresha ifishi hejuru ku ikibazo cya mbere.</div>'}
          </div>
        </div>
      </div>`;
  }

  function ticketRow(ticket) {
    const when = ticket.createdAt ? new Date(ticket.createdAt).toLocaleString() : '';
    return `
      <details class="faq-item">
        <summary class="flex items-center gap-2">
          <span class="flex-1 truncate">${esc(ticket.subject || 'Ikibazo')}</span>
          ${statusBadge(ticket.status)}
        </summary>
        <div class="mt-2 pt-2 space-y-2">
          <p class="text-[11px] text-slate-400">${esc(when)}</p>
          <p class="text-sm text-slate-700 whitespace-pre-line">${esc(ticket.message || '')}</p>
          ${ticket.reply ? `
            <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <p class="text-[11px] font-extrabold text-emerald-700 uppercase mb-1">Igisubizo</p>
              <p class="text-sm text-emerald-900 whitespace-pre-line">${esc(ticket.reply)}</p>
            </div>` : ''}
        </div>
      </details>`;
  }

  function aiView() {
    return `
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-lg font-extrabold text-slate-900 flex items-center gap-2">${icon('robot', 'w-5 h-5 text-brand-600')} Publistic AI <span class="ai-badge">AI</span></h3>
            <p class="text-sm text-slate-500">Baza ikibazo cyose ku isoko, kwishyura, ibicuruzwa cyangwa konti yawe.</p>
          </div>
          <button onclick="clearHubAiChat()" class="text-xs font-bold text-slate-400 hover:text-slate-600">Gusiba</button>
        </div>
        <div class="ai-chat-box">
          <div id="hubAiMessages" class="ai-messages"></div>
          <div id="hubAiSuggs" class="ai-suggests">
            ${['Nigute nsaba igicuruzwa?', 'Kwishyura kuri mobile money bikora gute?', 'Nigute nkurikira umucuruzi?', 'Nabuze ijambobanga nkora iki?'].map((text) => `
              <button class="ai-chip" onclick="askHubAi(${JSON.stringify(text).replace(/"/g, '&quot;')})">${esc(text)}</button>`).join('')}
          </div>
          <div class="ai-input-row">
            <input id="hubAiQuestion" type="text" maxlength="500" placeholder="Andika ikibazo cyawe..." onkeydown="if(event.key==='Enter'){event.preventDefault();sendHubAiQuestion();}">
            <button id="hubAiSendBtn" onclick="sendHubAiQuestion()" class="ai-send" title="Ohereza">${icon('send', 'w-5 h-5')}</button>
          </div>
        </div>
        <p class="text-[11px] text-slate-400">AI ishobora kwibeshya. Ku byemejwe cyangwa ibibazo by'ubwishyu, koresha ticket cyangwa uvugane n'ubufasha.</p>
      </div>`;
  }

  function renderAiMessages() {
    const box = document.getElementById('hubAiMessages');
    if (!box) return;
    box.innerHTML = '';
    const welcome = document.createElement('div');
    welcome.className = 'ai-msg bot';
    welcome.textContent = 'Muraho! Ndi Publistic AI. Baza ikibazo cyawe, ndimo nkugira ubufasha!';
    box.appendChild(welcome);
    state.aiHistory.forEach((turn) => {
      const bubble = document.createElement('div');
      bubble.className = 'ai-msg ' + (turn.role === 'user' ? 'user' : 'bot');
      bubble.textContent = turn.content;
      box.appendChild(bubble);
    });
    box.scrollTop = box.scrollHeight;
  }

  function appendAiBubble(role, text, extraClass) {
    const box = document.getElementById('hubAiMessages');
    if (!box) return null;
    const bubble = document.createElement('div');
    bubble.className = 'ai-msg ' + role + (extraClass ? ' ' + extraClass : '');
    bubble.textContent = text;
    box.appendChild(bubble);
    box.scrollTop = box.scrollHeight;
    return bubble;
  }

  async function askAi(question) {
    const text = String(question || '').trim();
    if (!text || state.aiBusy) return;
    const input = document.getElementById('hubAiQuestion');
    const sendBtn = document.getElementById('hubAiSendBtn');
    const suggs = document.getElementById('hubAiSuggs');
    state.aiBusy = true;
    if (input) input.value = '';
    if (sendBtn) sendBtn.disabled = true;
    if (suggs) suggs.style.display = 'none';

    state.aiHistory.push({ role: 'user', content: text });
    appendAiBubble('user', text);
    const typing = appendAiBubble('bot', '... nimo ndibona ...', 'ai-typing');

    try {
      const language = window.I18n && typeof window.I18n.getLang === 'function' ? window.I18n.getLang() : 'rw';
      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: text,
          language,
          history: state.aiHistory.slice(-20, -1),
          conversationId: conversationId(),
          page: {
            path: window.location.pathname,
            title: document.title,
            description: 'Client Hub - marketplace, trending products, most seen products near the buyer, likes, comments, shares, orders and help.'
          }
        })
      });
      const data = await res.json().catch(() => ({}));
      const answerText = data.text || data.answer;
      let answer;
      if (res.ok && data.success !== false && answerText) {
        answer = String(answerText);
        state.aiHistory.push({ role: 'assistant', content: answer });
        if (state.aiHistory.length > 60) state.aiHistory = state.aiHistory.slice(-60);
      } else {
        answer = data.error || 'Hari ikibazo cyabaye. Gerageza nyuma cyangwa ukoreshe ticket.';
        state.aiHistory.pop();
      }
      if (typing) {
        typing.textContent = answer;
        typing.classList.remove('ai-typing');
      } else {
        appendAiBubble('bot', answer);
      }
      const box = document.getElementById('hubAiMessages');
      if (box) box.scrollTop = box.scrollHeight;
    } catch (err) {
      if (typing) {
        typing.textContent = 'Ntibyakunze. Reba internet yawe cyangwa ukoreshe ticket.';
        typing.classList.remove('ai-typing');
      }
    } finally {
      state.aiBusy = false;
      if (sendBtn) sendBtn.disabled = false;
      if (suggs) suggs.style.display = 'flex';
    }
  }

  async function loadTickets(force) {
    if (!token()) return;
    if (state.tickets && !force) return;
    const list = document.getElementById('hubTicketList');
    try {
      const res = await fetch('/api/support/tickets', { headers: authHeaders(false) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed');
      state.tickets = Array.isArray(data.tickets) ? data.tickets : [];
    } catch (err) {
      state.tickets = state.tickets || [];
      if (list) list.innerHTML = '<div class="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">Ntibyakunze kurura ibyifuzo. Gerageza Refresh.</div>';
      return;
    }
    const target = document.getElementById('hubTicketList');
    if (target) {
      target.innerHTML = state.tickets.length
        ? state.tickets.map(ticketRow).join('')
        : '<div class="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">Nta cyifuzo urafungura. Koresha ifishi hejuru ku ikibazo cya mbere.</div>';
      applyIcons(target);
    }
  }

  window.openHubHelp = async function (tab) {
    const modal = document.getElementById('hubHelpModal');
    if (!modal) return;
    state.tab = TABS.some((item) => item.id === tab) ? tab : 'quick';
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';
    renderShell();
    await loadSettings();
    if (state.tab === 'contact' || state.tab === 'quick') renderShell();
  };

  window.closeHubHelp = function () {
    const modal = document.getElementById('hubHelpModal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    document.body.style.overflow = '';
  };

  window.switchHubHelpTab = function (tab) {
    state.tab = TABS.some((item) => item.id === tab) ? tab : 'quick';
    renderShell();
  };

  window.sendHubAiQuestion = function () {
    const input = document.getElementById('hubAiQuestion');
    if (input) askAi(input.value);
  };

  window.askHubAi = function (question) {
    askAi(question);
  };

  window.clearHubAiChat = function () {
    state.aiHistory = [];
    state.conversationId = newConversationId();
    localStorage.setItem('pb_hub_ai_convo_v1', state.conversationId);
    renderAiMessages();
    const suggs = document.getElementById('hubAiSuggs');
    if (suggs) suggs.style.display = 'flex';
  };

  window.loadHubTickets = function (force) {
    loadTickets(force);
  };

  window.submitHubTicket = async function (event) {
    event.preventDefault();
    const user = getUser();
    const loggedIn = Boolean(token() && user);
    const subjectEl = document.getElementById('hubTicketSubject');
    const messageEl = document.getElementById('hubTicketMessage');
    const subject = subjectEl ? subjectEl.value.trim() : '';
    const message = messageEl ? messageEl.value.trim() : '';
    if (!subject || !message) {
      toast('Uzuza insanganyamatsiko n\'ubutumwa.', 'error');
      return;
    }
    const guestNameEl = document.getElementById('hubGuestName');
    const guestEmailEl = document.getElementById('hubGuestEmail');
    const guestName = guestNameEl ? guestNameEl.value.trim() : '';
    const guestEmail = guestEmailEl ? guestEmailEl.value.trim() : '';
    if (!loggedIn && (!guestName || !guestEmail)) {
      toast('Uzuza amazina na email yawe.', 'error');
      return;
    }
    const submit = event.target.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const url = loggedIn ? '/api/support/tickets' : '/api/client/help';
      const body = loggedIn
        ? { subject, message }
        : { name: guestName, email: guestEmail, subject, message };
      const res = await fetch(url, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Ntibyakunze.');
      if (subjectEl) subjectEl.value = '';
      if (messageEl) messageEl.value = '';
      toast(data.message || 'Icyifuzo cyoherejwe!', 'success');
      if (loggedIn) await loadTickets(true);
    } catch (err) {
      toast(err.message || 'Byanze.', 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  };

  document.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-help-tab]');
    if (tab) {
      window.switchHubHelpTab(tab.getAttribute('data-help-tab'));
      return;
    }
    if (event.target.closest('[data-close-hub-help]')) {
      window.closeHubHelp();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const modal = document.getElementById('hubHelpModal');
      if (modal && !modal.classList.contains('hidden')) window.closeHubHelp();
    }
  });
})();
