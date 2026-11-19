(function () {
  const FAQS = [
    { category: 'buying', q: 'Nigute nsaba cyangwa ngura igicuruzwa kuri Publistic?', a: 'Fungura Marketplace, ukande ku gicuruzwa ushaka, usome ibisobanuro n’ibiciro, hanyuma ukande "Gura" cyangwa "Saba". Uzembe kwemeza ingano, aho uzahabona igicuruzwa n’uburyo bwo kwishyura mu butumwa hamwe n’umucuruzi mbere yo kwishyura.' },
    { category: 'buying', q: 'Nigute menya ko umucuruzi ari wizewe?', a: 'Reba izina rya business, aho aherereye, ibicuruzwa yashyizeho, abamukurikira hamwe n’ibitekerezo by’abakiriya. Kanda "Reba profile yose" kugira ngo ubone byinshi. Ntugemere kohereza amafranga kuri konti utazi.' },
    { category: 'buying', q: 'Nigute nkurikira umucuruzi cyangwa nkabona ibicuruzwa biri hafi yanjye?', a: 'Kanda buto "Follow" kuri profile y’umucuruzi cyangwa mu gicuruzwa. Kugira ngo ubone ibicuruzwa biri hafi, kanda "Nkora hano (GPS)" muri Marketplace cyangwa uhitemo akarere kawe.' },
    { category: 'selling', q: 'Nigute nshyira ibicuruzwa byanjye kugira ngo bigurwe?', a: 'Injira muri Dashboard, hitamo Products, wongere igicuruzwa, ushyire ifoto nziza, izina, igiciro, ibisobanuro n’aho kiri. Icyemezo cy’igicuruzwa kizahita kiboneka kuri Marketplace.' },
    { category: 'selling', q: 'Nigute nongera amafoto cyangwa video ku gicuruzwa?', a: 'Muri Products, kanda Edit ku gicuruzwa, hanyuma wongere amafoto cyangwa ushyire URL ya video. Amafoto n’amavideo byose bizagaragara muri gallery y’igicuruzwa kuri Marketplace.' },
    { category: 'selling', q: 'Nigute nakoresha Poster Studio?', a: 'Muri Dashboard, fungura Poster Studio. Hitamo igicuruzwa, imiterere y’iposita n’ibara, uhindure inyandiko, hanyuma ukande Generate. Ushobora kuzigama iposita kugira ngo uyikoreshe mu kwamamaza.' },
    { category: 'account', q: 'Nabuze ijambobanga, nkora iki?', a: 'Kanda "Forgot password" ku ipaji yo kwinjira, wandike imeyili yawe, hanyuma ukurikire ubutumwa buzoherezwa. Niba ubutumwa butazakoze, fungura ticket hano.' },
    { category: 'account', q: 'Nigute nhindura izina, telefone cyangwa ifoto ya profile?', a: 'Injira, fungura Marketplace cyangwa Dashboard, hanyuma ujye mu Settings/Profile. Hindura ibyo ukeneye, ukande Save. Izina rya business rikoreshwa kuri posita no kuri store yawe.' },
    { category: 'account', q: 'Nigute nsohora (logout)?', a: 'Kanda izina ryawe mu mwanya wo hejuru, hanyuma ukande Logout. Niba uri kuri mobile, fungura menu ya hamburger mbere yo kanda Logout.' },
    { category: 'payments', q: 'Kwishyura kuri mobile money bikora gute?', a: 'Publistic ntiyishyurwa n’umucuruzi mu buryo bwikoreye kuri iyi marketplace. Iyo wemeje icyifuzo, umucuruzi akumenyesha uburyo bwo kwishyura (MTN MoMo cyangwa Airtel Money), hanyuma ukemeza kugura. Baza ibisobanuro byose mbere yo kohereza amafranga.' },
    { category: 'payments', q: 'Ese nshobora kubona invoice cyangwa ikimenyetso cy’icyishyurwa?', a: 'Saba umucuruzi invoice cyangwa ubutumwa bw’icyemezo cyo kwishyura muri chat. Niba ari ibijyanye n’ubwishyu bwa subscription ya Publistic, fungura ticket hamwe n’izina rya konti n’itariki.' },
    { category: 'safety', q: 'Nigute ntakorerwa uburiganya?', a: 'Ntugemere kohereza PIN ya mobile money, kode y’imeyili cyangwa ijambobanga. Koresha chat ya Publistic kugira ngo ubike ibimenyetso, kandi usabe kumenya izina rya business n’aho umucuruzi aherereye.' },
    { category: 'safety', q: 'Nigute n tangaza ikibazo cyangwa umucuruzi ushakisha kwiba?', a: 'Fungura ticket hano ushyiremo izina rya business, ikicuruzwa n’ibimenyetso by’ibyo byabaye. Itsinda rya Publistic rizasuzuma kandi rigafata ingamba zikwiye.' }
  ];

  const state = {
    category: 'all',
    query: '',
    user: null,
    token: '',
    settings: {},
    settingsPromise: null,
    tickets: null,
    ticketsPromise: null,
    busy: false,
    history: [],
    conversationId: ''
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function icon(name, className) {
    if (!window.IconLoader || typeof window.IconLoader.icon !== 'function') return '';
    return window.IconLoader.icon(name).replace('class="icon"', 'class="' + (className || 'w-5 h-5') + '"');
  }

  function applyIcons(root) {
    if (window.IconLoader && typeof window.IconLoader.apply === 'function') {
      window.IconLoader.apply(root || document);
    }
  }

  function getEl(id) {
    return document.getElementById(id);
  }

  function toast(message, type) {
    const box = getEl('helpToast');
    if (!box) return;
    const el = document.createElement('div');
    const tone = type === 'error' ? 'bg-rose-600' : type === 'success' ? 'bg-emerald-600' : 'bg-slate-900';
    el.className = tone + ' text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold max-w-sm';
    el.textContent = message;
    box.appendChild(el);
    setTimeout(function () { el.remove(); }, 3800);
  }

  function readUser() {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (error) { return null; }
  }

  function authHeaders(json) {
    const headers = {};
    if (json) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return headers;
  }

  function newConversationId() {
    return 'help' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function conversationId() {
    if (!state.conversationId) {
      try {
        state.conversationId = localStorage.getItem('pb_help_ai_convo_v1') || newConversationId();
        localStorage.setItem('pb_help_ai_convo_v1', state.conversationId);
      } catch (error) {
        state.conversationId = newConversationId();
      }
    }
    return state.conversationId;
  }

  function greeting() {
    return {
      role: 'bot',
      content: 'Muraho! Ndi Publistic AI. Ndabasha kugufasha ku bicuruzwa, abacuruzi, konti, kwishyura n’umutekano. Andika ikibazo cyawe cyangwa ukande kimwe mu byatanzwe hano hasi.'
    };
  }

  function loadAiHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem('pb_help_ai_history_v1') || '[]');
      state.history = Array.isArray(saved) && saved.length
        ? saved.slice(-16).filter(function (m) { return m && (m.role === 'user' || m.role === 'bot') && typeof m.content === 'string'; })
        : [greeting()];
    } catch (error) {
      state.history = [greeting()];
    }
  }

  function saveAiHistory() {
    try { localStorage.setItem('pb_help_ai_history_v1', JSON.stringify(state.history.slice(-16))); } catch (error) { }
  }

  function renderAiMessages() {
    const box = getEl('helpAiMessages');
    if (!box) return;
    box.innerHTML = state.history.map(function (item) {
      return '<div class="ai-msg ' + (item.role === 'user' ? 'user' : 'bot') + '"><div class="whitespace-pre-wrap">' + esc(item.content) + '</div></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function showTyping() {
    const box = getEl('helpAiMessages');
    if (!box) return null;
    const el = document.createElement('div');
    el.className = 'ai-msg bot';
    el.innerHTML = '<span class="inline-flex items-center gap-1 text-slate-400"><i data-icon="spinner" class="animate-spin w-4 h-4"></i> Ndandika...</span>';
    box.appendChild(el);
    applyIcons(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }

  function setAiBusy(busy) {
    state.busy = busy;
    const btn = getEl('helpAiSendBtn');
    if (btn) btn.disabled = busy;
  }

  function clearHelpAiChat() {
    state.history = [greeting()];
    try {
      localStorage.removeItem('pb_help_ai_history_v1');
      localStorage.removeItem('pb_help_ai_convo_v1');
    } catch (error) {
      state.conversationId = '';
    }
    state.conversationId = '';
    const suggestions = getEl('helpAiSuggestions');
    if (suggestions) suggestions.classList.remove('hidden');
    renderAiMessages();
  }

  function askHelpAi(text) {
    const input = getEl('helpAiQuestion');
    if (input) input.value = String(text || '');
    sendHelpAiQuestion();
  }

  async function sendHelpAiQuestion() {
    if (state.busy) return;
    const input = getEl('helpAiQuestion');
    const question = String(input ? input.value : '').trim();
    if (!question) {
      if (input) input.focus();
      return;
    }

    state.history.push({ role: 'user', content: question });
    saveAiHistory();
    renderAiMessages();
    if (input) input.value = '';
    const suggestions = getEl('helpAiSuggestions');
    if (suggestions) suggestions.classList.add('hidden');

    setAiBusy(true);
    const typing = showTyping();

    try {
      const context = state.history
        .slice(-9, -1)
        .filter(function (m) { return m.role === 'user' || m.role === 'bot'; })
        .map(function (m) { return { role: m.role === 'user' ? 'user' : 'assistant', content: m.content }; });

      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          question: question,
          language: 'rw',
          deep: false,
          history: context,
          conversationId: conversationId(),
          page: { path: '/help', title: 'Help Center' }
        })
      });
      const data = await response.json().catch(function () { return {}; });
      const answer = data.text || data.answer;
      if (!response.ok || data.success === false || !answer) {
        throw new Error(data.error || 'AI answer unavailable');
      }
      state.history.push({ role: 'bot', content: String(answer) });
    } catch (error) {
      state.history.push({ role: 'bot', content: 'Sinzigiye kugufasha muri aka ganya. Ongera ugerageza cyangwa fungura ticket kugira ngo itsinda ry’abantu rigufashe.' });
    } finally {
      if (typing && typing.parentNode) typing.parentNode.removeChild(typing);
      saveAiHistory();
      renderAiMessages();
      setAiBusy(false);
    }
  }

  const CATEGORIES = [
    { id: 'all', label: 'All help' },
    { id: 'buying', label: 'Buying' },
    { id: 'selling', label: 'Selling' },
    { id: 'account', label: 'Account' },
    { id: 'payments', label: 'Payments' },
    { id: 'safety', label: 'Safety' }
  ];

  function renderFaqCategories() {
    const box = getEl('helpFaqCategories');
    if (!box) return;
    box.innerHTML = CATEGORIES.map(function (cat) {
      const active = state.category === cat.id;
      return '<button type="button" onclick="setHelpFaqCategory(\'' + cat.id + '\')" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ' + (active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200') + '">' + esc(cat.label) + '</button>';
    }).join('');
  }

  function setHelpFaqCategory(category) {
    state.category = category;
    renderFaqCategories();
    filterHelpFaqs();
  }

  function toggleHelpFaq(button) {
    const item = button ? button.closest('.faq-item') : null;
    if (!item) return;
    const answer = item.querySelector('.faq-a');
    const isOpen = item.classList.contains('open');
    document.querySelectorAll('.faq-item.open').forEach(function (openItem) {
      openItem.classList.remove('open');
      const openAnswer = openItem.querySelector('.faq-a');
      if (openAnswer) openAnswer.style.maxHeight = '';
    });
    if (!isOpen) {
      item.classList.add('open');
      if (answer) answer.style.maxHeight = answer.scrollHeight + 'px';
    }
  }

  function filterHelpFaqs() {
    const search = getEl('helpFaqSearch');
    state.query = String(search ? search.value : state.query).trim().toLowerCase();
    const matches = FAQS.filter(function (faq) {
      const categoryMatch = state.category === 'all' || faq.category === state.category;
      const haystack = (faq.q + ' ' + faq.a + ' ' + faq.category).toLowerCase();
      return categoryMatch && (!state.query || haystack.indexOf(state.query) !== -1);
    });

    const list = getEl('helpFaqList');
    const empty = getEl('helpFaqEmpty');
    if (list) {
      list.innerHTML = matches.map(function (faq, index) {
        return '<div class="faq-item" data-help-faq="' + index + '">' +
          '<button type="button" class="faq-q" onclick="toggleHelpFaq(this)"><span>' + esc(faq.q) + '</span><span class="faq-icon">' + icon('plus', 'w-4 h-4') + '</span></button>' +
          '<div class="faq-a"><div class="faq-a-inner">' + esc(faq.a) + '</div></div>' +
          '</div>';
      }).join('');
      applyIcons(list);
    }
    if (empty) empty.classList.toggle('hidden', matches.length > 0);
  }

  function loadSettings() {
    if (state.settingsPromise) return state.settingsPromise;
    state.settingsPromise = fetch('/api/client/settings')
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        const map = {};
        (data.settings || []).forEach(function (setting) { map[setting.key] = setting.value; });
        state.settings = map;
        renderContact();
        return map;
      })
      .catch(function () {
        state.settings = {};
        renderContact();
        return state.settings;
      })
      .finally(function () { state.settingsPromise = null; });
    return state.settingsPromise;
  }

  function pick(keys) {
    for (const key of keys) {
      if (state.settings[key]) return String(state.settings[key]).trim();
    }
    return '';
  }

  function contactInfo() {
    return {
      phone: pick(['supportPhone', 'contactPhone', 'phone', 'support_phone', 'contact_phone', 'footer_phone']),
      email: pick(['supportEmail', 'contactEmail', 'support_email', 'contact_email', 'footer_email']),
      whatsapp: pick(['supportWhatsapp', 'contactWhatsapp', 'whatsapp', 'support_whatsapp', 'contact_whatsapp']),
      address: pick(['footer_address', 'contactAddress', 'address']),
      hours: pick(['support_hours', 'supportHours', 'contact_hours'])
    };
  }

  function contactCard(href, label, value, iconName, color) {
    if (!href || !value) return '';
    return '<a href="' + esc(href) + '" target="' + (href.indexOf('http') === 0 ? '_blank' : '_self') + '" rel="noopener" class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 hover:border-brand-300 hover:bg-slate-50 transition">' +
      '<span class="w-9 h-9 rounded-lg text-white flex items-center justify-center ' + color + '">' + icon(iconName, 'w-4 h-4') + '</span>' +
      '<span class="min-w-0"><span class="block text-[11px] font-bold uppercase tracking-wide text-slate-400">' + esc(label) + '</span><span class="block text-sm font-semibold text-slate-800 truncate">' + esc(value) + '</span></span>' +
      '</a>';
  }

  function renderContact() {
    const box = getEl('helpContactLinks');
    const meta = getEl('helpContactMeta');
    if (!box) return;
    const info = contactInfo();
    const digits = String(info.whatsapp || info.phone || '').replace(/[^0-9]/g, '');
    const phoneDigits = String(info.phone || '').replace(/[^0-9+]/g, '');

    const links = [
      contactCard(digits ? 'https://wa.me/' + digits : '', 'WhatsApp', info.whatsapp || info.phone, 'whatsapp', 'bg-emerald-500'),
      contactCard(phoneDigits ? 'tel:' + phoneDigits : '', 'Phone', info.phone, 'phone', 'bg-brand-600'),
      contactCard(info.email ? 'mailto:' + info.email : '', 'Email', info.email, 'message', 'bg-slate-800')
    ].join('');

    box.innerHTML = links || '<p class="text-sm text-slate-500 col-span-full">Official contact details have not been configured yet. Use the ticket form below.</p>';
    applyIcons(box);

    if (meta) {
      const rows = [];
      if (info.hours) rows.push('<p><span class="font-bold">Support hours:</span> ' + esc(info.hours) + '</p>');
      if (info.address) rows.push('<p><span class="font-bold">Office:</span> ' + esc(info.address) + '</p>');
      if (!rows.length) rows.push('<p>We reply during business days. Guests can use the ticket form; signed-in users can follow replies in My tickets.</p>');
      meta.innerHTML = rows.join('');
    }
  }

  function renderNavAuth() {
    const box = getEl('helpNavAuth');
    if (!box) return;
    if (state.user) {
      const name = state.user.name || state.user.email || 'Account';
      box.innerHTML = '<span class="hidden sm:block text-xs text-white/70 max-w-[120px] truncate">' + esc(name) + '</span>' +
        '<button type="button" onclick="helpLogout()" class="text-xs font-bold text-white/85 hover:text-white">Logout</button>';
      return;
    }
    box.innerHTML = '<a href="/login?redirect=/help" class="text-xs font-bold text-white/85 hover:text-white">Login</a>' +
      '<a href="/register" class="px-3 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-bold hover:bg-slate-100">Sign up</a>';
  }

  function renderGuestFields() {
    const box = getEl('helpGuestFields');
    if (!box) return;
    box.innerHTML = state.user ? '' : '<input id="helpTicketName" type="text" maxlength="100" required placeholder="Your name" class="px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">' +
      '<input id="helpTicketEmail" type="email" maxlength="160" required placeholder="you@example.com" class="px-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/50">';
  }

  function renderTickets() {
    const box = getEl('helpTicketList');
    if (!box) return;
    if (!state.token) {
      box.innerHTML = '<p class="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">Ticket history is available after login. Guests can still send a request above.</p>';
      return;
    }
    if (!Array.isArray(state.tickets)) {
      box.innerHTML = '<p class="text-xs text-slate-400">Loading tickets...</p>';
      return;
    }
    if (!state.tickets.length) {
      box.innerHTML = '<p class="text-xs text-slate-400">You have no support tickets yet.</p>';
      return;
    }
    box.innerHTML = state.tickets.map(function (ticket) {
      const status = String(ticket.status || 'pending');
      const statusClass = status === 'resolved' || status === 'closed' ? 'bg-emerald-100 text-emerald-700' : status === 'replied' ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-700';
      const date = (function () {
        try { return new Date(ticket.createdAt).toLocaleDateString(); } catch (error) { return ''; }
      })();
      return '<div class="rounded-xl border border-slate-200 p-3">' +
        '<div class="flex items-center justify-between gap-2"><p class="text-sm font-bold text-slate-800 truncate">' + esc(ticket.subject || 'Support request') + '</p><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + statusClass + '">' + esc(status) + '</span></div>' +
        '<p class="text-[11px] text-slate-400 mt-0.5">' + esc(date) + '</p>' +
        '<p class="text-xs text-slate-600 mt-2 line-clamp-2">' + esc(ticket.message || '') + '</p>' +
        (ticket.reply ? '<p class="text-xs text-brand-700 mt-2 rounded-lg bg-brand-50 p-2"><span class="font-bold">Reply:</span> ' + esc(ticket.reply) + '</p>' : '') +
        '</div>';
    }).join('');
  }

  function loadTickets() {
    if (!state.token) {
      state.tickets = [];
      renderTickets();
      return Promise.resolve([]);
    }
    if (state.ticketsPromise) return state.ticketsPromise;
    renderTickets();
    state.ticketsPromise = fetch('/api/support/tickets', { headers: authHeaders(false) })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        state.tickets = Array.isArray(data.tickets) ? data.tickets : [];
        renderTickets();
        return state.tickets;
      })
      .catch(function () {
        state.tickets = [];
        renderTickets();
        return state.tickets;
      })
      .finally(function () { state.ticketsPromise = null; });
    return state.ticketsPromise;
  }

  function setTicketStatus(message, type) {
    const el = getEl('helpTicketStatus');
    if (!el) return;
    el.textContent = message;
    el.className = 'text-xs mt-2 ' + (type === 'error' ? 'text-rose-600' : 'text-emerald-700');
  }

  async function submitHelpTicket(event) {
    if (event) event.preventDefault();
    const submit = getEl('helpTicketSubmit');
    const subject = String((getEl('helpTicketSubject') || {}).value || '').trim();
    const message = String((getEl('helpTicketMessage') || {}).value || '').trim();

    if (!subject || !message) {
      setTicketStatus('Please add a subject and message.', 'error');
      return;
    }

    let endpoint = '/api/support/tickets';
    let payload = { subject: subject, message: message };

    if (!state.user) {
      const name = String((getEl('helpTicketName') || {}).value || '').trim();
      const email = String((getEl('helpTicketEmail') || {}).value || '').trim();
      if (!name || !email) {
        setTicketStatus('Please add your name and email.', 'error');
        return;
      }
      endpoint = '/api/client/help';
      payload = { name: name, email: email, subject: subject, message: message };
    }

    if (submit) submit.disabled = true;
    setTicketStatus('Sending request...', 'info');

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(function () { return {}; });
      if (!response.ok || data.success === false) throw new Error(data.error || 'Could not send request');

      setTicketStatus(data.message || 'Request sent. We will reply shortly.', 'success');
      toast(data.message || 'Request sent.', 'success');
      const form = getEl('helpTicketForm');
      if (form) form.reset();
      renderGuestFields();
      state.tickets = null;
      loadTickets();
    } catch (error) {
      setTicketStatus(error.message || 'Could not send request.', 'error');
      toast(error.message || 'Could not send request.', 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  function scrollToHelp(id) {
    const el = getEl(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function helpLogout() {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (error) { }
    try {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } catch (error) { }
    state.user = null;
    state.token = '';
    state.tickets = null;
    renderNavAuth();
    renderGuestFields();
    renderTickets();
  }

  function init() {
    try {
      state.token = localStorage.getItem('token') || '';
      state.user = readUser();
    } catch (error) { }

    renderNavAuth();
    renderGuestFields();
    renderFaqCategories();
    filterHelpFaqs();
    renderAiMessages();
    renderContact();
    renderTickets();
    loadSettings();
    loadTickets();
    applyIcons(document);

    const copyright = getEl('helpCopyright');
    if (copyright) copyright.textContent = '\u00a9 ' + new Date().getFullYear() + ' Publistic Business. All rights reserved.';
  }

  window.scrollToHelp = scrollToHelp;
  window.filterHelpFaqs = filterHelpFaqs;
  window.setHelpFaqCategory = setHelpFaqCategory;
  window.toggleHelpFaq = toggleHelpFaq;
  window.askHelpAi = askHelpAi;
  window.sendHelpAiQuestion = sendHelpAiQuestion;
  window.clearHelpAiChat = clearHelpAiChat;
  window.submitHelpTicket = submitHelpTicket;
  window.helpLogout = helpLogout;

  loadAiHistory();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
