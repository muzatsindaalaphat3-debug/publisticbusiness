(function () {
  'use strict';

  const API = '/api/media/youtube-trading';
  const TRENDING_API = '/api/media/trending-rwanda';
  const VIDEO_API = '/api/media/youtube-video';
  const SOCIAL = [
    { key: 'social_youtube', icon: 'youtube', label: 'YouTube' },
    { key: 'social_facebook', icon: 'facebook', label: 'Facebook' },
    { key: 'social_instagram', icon: 'instagram', label: 'Instagram' },
    { key: 'social_tiktok', icon: 'tiktok', label: 'TikTok' },
    { key: 'social_linkedin', icon: 'linkedin', label: 'LinkedIn' }
  ];

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function icon(name, className) {
    if (window.IconLoader && typeof window.IconLoader.icon === 'function') {
      return window.IconLoader.icon(name, className || 'w-4 h-4');
    }
    return '';
  }

  function formatCount(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n >= 1000000000) return `${(n / 1000000000).toFixed(1).replace(/\.0$/, '')}B`;
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(n);
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function embedFor(id) {
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`;
  }

  function thumbFor(video) {
    const thumb = video && video.thumbnail;
    if (typeof thumb === 'string' && thumb) return thumb;
    if (thumb && typeof thumb === 'object' && thumb.url) return String(thumb.url);
    if (video && video.id) return `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
    return '/og-default.png';
  }

  function card(video, options) {
    const opts = options || {};
    const id = video && video.id ? String(video.id) : '';
    if (!id) return '';
    const href = opts.hrefBase ? `${opts.hrefBase}/${encodeURIComponent(id)}` : '';
    const title = video.title || 'Untitled video';
    const channel = video.channelTitle || '';
    const date = formatDate(video.publishedAt);
    const views = formatCount(video.viewCount);
    const meta = [channel, views ? `${views} views` : '', date].filter(Boolean).join(' &middot; ');
    const summary = String(video.description || '').replace(/\s+/g, ' ').trim().slice(0, 130);
    const inner = `
      <div class="yt-thumb">
        <img src="${esc(thumbFor(video))}" alt="${esc(title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/og-default.png'">
        <span class="yt-play" aria-hidden="true">${icon('play', 'w-5 h-5')}</span>
        ${channel ? `<span class="yt-badge">${esc(channel)}</span>` : ''}
      </div>
      <div class="yt-body">
        <h3 class="yt-title">${esc(title)}</h3>
        <p class="yt-meta">${meta || 'YouTube video'}</p>
        ${summary ? `<p class="yt-summary">${esc(summary)}${String(video.description || '').length > 130 ? '&hellip;' : ''}</p>` : ''}
      </div>`;
    if (href) {
      return `<a class="yt-card" href="${esc(href)}">${inner}</a>`;
    }
    const description = String(video.description || '').slice(0, 600);
    return `<button type="button" class="yt-card yt-card-button" data-yt-open data-yt-id="${esc(id)}" data-yt-title="${esc(title)}" data-yt-channel="${esc(channel)}" data-yt-date="${esc(date)}" data-yt-views="${esc(video.viewCount == null ? '' : video.viewCount)}" data-yt-description="${esc(description)}">${inner}</button>`;
  }

  function skeletonGrid(count) {
    const total = Math.max(1, Number(count) || 6);
    return Array.from({ length: total }, () => '<div class="video-skeleton"></div>').join('');
  }

  function emptyState(message) {
    return `<div class="video-state video-state-empty">
      <div class="video-state-icon">${icon('youtube', 'w-7 h-7')}</div>
      <h3>No videos to show</h3>
      <p>${esc(message || 'Try a different search term.')}</p>
    </div>`;
  }

  function errorState(message) {
    return `<div class="video-state video-state-error">
      <div class="video-state-icon">${icon('sad', 'w-7 h-7')}</div>
      <h3>YouTube could not be reached</h3>
      <p>${esc(message || 'Please try again in a moment.')}</p>
    </div>`;
  }

  async function parseResponse(response) {
    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }
    if (!response.ok) {
      const err = new Error((data && (data.error || data.message)) || `Request failed (${response.status})`);
      err.code = data && data.code ? data.code : null;
      err.status = response.status;
      throw err;
    }
    return data || {};
  }

  async function fetchVideos(query, limit) {
    const params = new URLSearchParams();
    params.set('q', String(query || 'trading').slice(0, 100));
    params.set('limit', String(Math.min(Math.max(Number(limit) || 12, 1), 24)));
    const response = await fetch(`${API}?${params.toString()}`, { credentials: 'same-origin' });
    const data = await parseResponse(response);
    const videos = Array.isArray(data.videos) ? data.videos.slice(0) : [];
    videos.source = data.source || null;
    videos.degraded = Boolean(data.degraded);
    return videos;
  }

  async function fetchTrending(options) {
    const opts = options || {};
    const params = new URLSearchParams();
    if (opts.q) params.set('q', String(opts.q).slice(0, 100));
    if (opts.category) params.set('category', String(opts.category).slice(0, 40));
    params.set('limit', String(Math.min(Math.max(Number(opts.limit) || 12, 1), 25)));
    const headers = {};
    const token = localStorage.getItem('token');
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${TRENDING_API}?${params.toString()}`, { credentials: 'same-origin', headers });
    return parseResponse(response);
  }

  async function fetchVideo(id) {
    const response = await fetch(`${VIDEO_API}/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
    const data = await parseResponse(response);
    return data.video || null;
  }

  async function renderFooterSocial() {
    const holder = document.getElementById('footerSocial');
    if (!holder) return;
    try {
      const response = await fetch('/api/client/settings', { credentials: 'same-origin' });
      const data = await response.json();
      const rows = Array.isArray(data.settings) ? data.settings : [];
      const map = {};
      rows.forEach((row) => { if (row && row.key) map[row.key] = row.value; });
      holder.innerHTML = SOCIAL
        .filter((item) => map[item.key] && String(map[item.key]).trim())
        .map((item) => `<a class="footer-social-btn" href="${esc(map[item.key])}" target="_blank" rel="noopener noreferrer" aria-label="${esc(item.label)}" title="${esc(item.label)}">${icon(item.icon, 'w-4 h-4')}</a>`)
        .join('');
    } catch (error) {
      holder.innerHTML = '';
    }
  }

  function ensureOverlay() {
    let overlay = document.getElementById('ytPlayerOverlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'ytPlayerOverlay';
    overlay.className = 'yt-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="yt-overlay-card">
        <div class="yt-overlay-head">
          <div>
            <p class="yt-overlay-kicker">Now playing</p>
            <h3 class="yt-overlay-title"></h3>
          </div>
          <button type="button" class="yt-overlay-close" aria-label="Close video">&times;</button>
        </div>
        <div class="yt-overlay-frame"></div>
        <div class="yt-overlay-meta"></div>
        <div class="yt-overlay-actions">
          <a class="yt-overlay-action yt-overlay-external" href="#" target="_blank" rel="noopener noreferrer">Open on YouTube</a>
          <button type="button" class="yt-overlay-action yt-overlay-copy">Copy link</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('.yt-overlay-close')) closePlayer();
    });
    return overlay;
  }

  function openPlayer(video) {
    if (!video || !video.id) return;
    const overlay = ensureOverlay();
    overlay.querySelector('.yt-overlay-title').textContent = video.title || 'YouTube video';
    const frame = overlay.querySelector('.yt-overlay-frame');
    frame.innerHTML = `<iframe src="${esc(embedFor(video.id))}" title="${esc(video.title || 'YouTube video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    const meta = overlay.querySelector('.yt-overlay-meta');
    const views = video.views != null && video.views !== '' ? video.views : video.viewCount;
    const parts = [video.channel, video.date || formatDate(video.publishedAt), views ? `${formatCount(views)} views` : ''].filter(Boolean);
    meta.innerHTML = parts.map((part) => `<span>${esc(part)}</span>`).join('<span class="dot">&middot;</span>');
    const external = overlay.querySelector('.yt-overlay-external');
    if (external) external.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    const copy = overlay.querySelector('.yt-overlay-copy');
    if (copy) copy.setAttribute('data-yt-url', `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`);
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    const closeBtn = overlay.querySelector('.yt-overlay-close');
    if (closeBtn) closeBtn.focus();
  }

  function closePlayer() {
    const overlay = document.getElementById('ytPlayerOverlay');
    if (!overlay) return;
    overlay.classList.remove('open');
    const frame = overlay.querySelector('.yt-overlay-frame');
    if (frame) frame.innerHTML = '';
    document.body.style.overflow = '';
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-yt-open]');
    if (!trigger) return;
    event.preventDefault();
    openPlayer({
      id: trigger.getAttribute('data-yt-id'),
      title: trigger.getAttribute('data-yt-title'),
      channel: trigger.getAttribute('data-yt-channel'),
      date: trigger.getAttribute('data-yt-date'),
      views: trigger.getAttribute('data-yt-views'),
      description: trigger.getAttribute('data-yt-description')
    });
  });

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('.yt-overlay-copy');
    if (!trigger) return;
    const url = trigger.getAttribute('data-yt-url') || '';
    if (!url) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => { trigger.textContent = 'Copied'; });
      setTimeout(() => { trigger.textContent = 'Copy link'; }, 1600);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePlayer();
  });

  window.YoutubeUI = {
    api: API,
    esc,
    icon,
    formatCount,
    formatDate,
    embedFor,
    thumbFor,
    card,
    skeletonGrid,
    emptyState,
    errorState,
    fetchVideos,
    fetchTrending,
    fetchVideo,
    renderFooterSocial,
    openPlayer,
    closePlayer
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderFooterSocial);
  } else {
    renderFooterSocial();
  }
})();
