(function () {
  'use strict';

  const UI = window.YoutubeUI;
  const grid = document.getElementById('videoGrid');
  const countEl = document.getElementById('videoCount');
  const form = document.getElementById('videoSearchForm');
  const input = document.getElementById('videoSearchInput');
  const titleEl = document.getElementById('videosTitle');
  const subtitleEl = document.getElementById('videosSubtitle');
  const gridTitle = document.getElementById('gridTitle');
  const gridEyebrow = document.getElementById('gridEyebrow');
  const playerSection = document.getElementById('playerSection');
  const playerFrame = document.getElementById('playerFrame');
  const playerTitle = document.getElementById('playerTitle');
  const playerChannel = document.getElementById('playerChannel');
  const playerStats = document.getElementById('playerStats');
  const playerDescription = document.getElementById('playerDescription');
  const externalLink = document.getElementById('videoExternalLink');
  const trendingGrid = document.getElementById('trendingVideoGrid');
  const trendingSection = document.getElementById('trendingSection');

  const parts = window.location.pathname.split('/').filter(Boolean);
  const videoId = parts[0] === 'videos' && parts[1] ? decodeURIComponent(parts[1]) : null;
  const searchParams = new URLSearchParams(window.location.search);
  let currentQuery = (searchParams.get('q') || 'trading').trim() || 'trading';
  let requestToken = 0;

  input.value = currentQuery;

  function t(key, fallback, vars) {
    if (window.I18n && typeof window.I18n.tf === 'function') return window.I18n.tf(key, vars, fallback || key);
    if (window.I18n && typeof window.I18n.t === 'function') return window.I18n.t(key, fallback || key);
    return fallback || key;
  }

  function setCount(text) { countEl.textContent = text; }

  function setMeta(selector, value) {
    const element = document.querySelector(selector);
    if (element && value) element.setAttribute('content', String(value).replace(/\s+/g, ' ').trim().slice(0, 320));
  }

  function absoluteImage(value) {
    if (!value) return new URL('/og-default.png', window.location.origin).href;
    try { return new URL(value, window.location.origin).href; } catch (error) { return value; }
  }

  function updateVideoSeo(video) {
    const title = `${video.title || t('videos.eyebrow', 'Video')} - Publistic Business`;
    const description = String(video.description || '').trim() || t('videos.unavailableDesc', `Watch ${video.title || 'this trading video'} from ${video.channelTitle || 'YouTube'} on Publistic Business.`);
    const image = absoluteImage(video.thumbnail);
    document.title = title;
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:image"]', image);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    setMeta('meta[name="twitter:image"]', image);
  }

  function showSkeletons(target, count) {
    if (target) target.innerHTML = UI.skeletonGrid(count || 6);
  }

  function decorateCards(target) {
    if (!target) return;
    target.querySelectorAll('.yt-card').forEach((card) => {
      if (card.querySelector('.yt-card-actions')) return;
      const href = card.getAttribute('href') || '#';
      const title = card.querySelector('.yt-card-title') ? card.querySelector('.yt-card-title').textContent.trim() : 'Publistic Business';
      const actions = document.createElement('div');
      actions.className = 'yt-card-actions';
      actions.style.cssText = 'display:flex;gap:8px;padding:0 14px 14px;flex-wrap:wrap';
      actions.innerHTML =
        '<button type="button" class="video-share-btn" data-share-url="' + UI.esc(href) + '" data-share-title="' + UI.esc(title) + '" style="padding:7px 10px;border-radius:10px;border:1px solid #e2e8f0;background:#fff;font-size:12px;font-weight:700;color:#334155">' + UI.esc(t('videos.share', 'Share')) + '</button>' +
        '<a href="https://www.youtube.com/@publistic?sub_confirmation=1" target="_blank" rel="noopener noreferrer" class="video-follow-link" style="padding:7px 10px;border-radius:10px;border:1px solid #fecaca;background:#fff1f2;font-size:12px;font-weight:700;color:#be123c;text-decoration:none">' + UI.esc(t('videos.follow', 'Follow')) + ' YouTube</a>';
      card.appendChild(actions);
    });
  }

  async function shareVideo(url, title) {
    const full = new URL(url, window.location.origin).href;
    if (navigator.share) {
      try { await navigator.share({ title: title || t('videos.shareTitle', 'Publistic Business - Videos'), text: t('videos.shareText', 'Watch business videos on Publistic Business'), url: full }); return; } catch (e) {}
    }
    try {
      await navigator.clipboard.writeText(full);
      setCount(t('videos.linkCopied', 'Link copied'));
      setTimeout(() => setCount(grid && grid.children.length ? `${grid.querySelectorAll('.yt-card').length} ${t('nav.videos', 'Videos')}` : ''), 1200);
    } catch (e) {
      window.prompt(t('videos.copyLink', 'Copy link'), full);
    }
  }

  async function loadGrid(query, options) {
    const opts = options || {};
    const token = ++requestToken;
    currentQuery = query;
    showSkeletons(grid, 6);
    setCount(t('videos.loading', 'Loading...'));
    if (gridEyebrow) gridEyebrow.textContent = opts.eyebrow || t('videos.searchResults', 'Search results');
    if (gridTitle) gridTitle.textContent = opts.title || t('videos.all', 'All Videos');

    try {
      const videos = await UI.fetchVideos(query, 12);
      if (token !== requestToken) return;
      if (!videos.length) {
        grid.innerHTML = UI.emptyState(t('videos.empty', `No real videos were returned for “${query}”. Try another search.`, { q: query }));
        setCount('0');
        return;
      }
      grid.innerHTML = videos.map((video) => UI.card(video, { hrefBase: '/videos' })).join('');
      decorateCards(grid);
      setCount(`${videos.length}`);
    } catch (error) {
      if (token !== requestToken) return;
      grid.innerHTML = UI.errorState(error && error.message);
      setCount(t('videos.error', 'Unavailable'));
    }
  }

  async function loadTrending() {
    if (!trendingGrid) return;
    showSkeletons(trendingGrid, 3);
    try {
      const videos = await UI.fetchVideos('trending business forex crypto Rwanda', 6);
      if (!videos.length) {
        trendingGrid.innerHTML = UI.emptyState(t('videos.noTrending', 'No trending videos are available right now.'));
        return;
      }
      trendingGrid.innerHTML = videos.map((video) => UI.card(video, { hrefBase: '/videos' })).join('');
      decorateCards(trendingGrid);
    } catch (error) {
      trendingGrid.innerHTML = UI.errorState(error && error.message);
    }
  }

  function renderPlayer(video) {
    playerSection.classList.remove('hidden');
    playerFrame.innerHTML = `<iframe src="${UI.esc(UI.embedFor(video.id))}" title="${UI.esc(video.title || 'YouTube video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    playerTitle.textContent = video.title || 'YouTube video';
    playerChannel.innerHTML = `${UI.icon('youtube', 'w-4 h-4')}<span>${UI.esc(video.channelTitle || 'YouTube')}</span>`;
    const stats = [];
    if (video.viewCount != null) stats.push(`${UI.formatCount(video.viewCount)} ${t('videos.views', 'views')}`);
    if (video.likeCount != null) stats.push(`${UI.formatCount(video.likeCount)} ${t('videos.likes', 'likes')}`);
    const date = UI.formatDate(video.publishedAt);
    if (date) stats.push(date);
    playerStats.textContent = stats.join(' · ');
    playerDescription.textContent = video.description || t('videos.noDescription', 'No description provided by the creator.');
    externalLink.href = video.url || `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    updateVideoSeo(video);
    titleEl.textContent = t('videos.watch', 'Keep watching');
    subtitleEl.textContent = t('videos.unavailableDesc', 'This video is streamed directly from YouTube. Creator credit and rights stay with the original channel.');
    if (gridEyebrow) gridEyebrow.textContent = t('videos.watch', 'Keep watching');
    if (gridTitle) gridTitle.textContent = video.channelTitle ? t('videos.moreFrom', `More from ${video.channelTitle}`, { channel: video.channelTitle }) : t('videos.related', 'Related videos');
    const shareBar = document.getElementById('playerShareBar');
    if (shareBar) shareBar.remove();
    const meta = playerSection.querySelector('.video-player-meta');
    if (meta) {
      const bar = document.createElement('div');
      bar.id = 'playerShareBar';
      bar.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:14px';
      bar.innerHTML =
        '<button type="button" id="playerShareBtn" class="btn-secondary" style="padding:10px 14px;border-radius:12px;font-weight:700">' + UI.esc(t('videos.share', 'Share')) + '</button>' +
        '<a href="https://www.youtube.com/@publistic?sub_confirmation=1" target="_blank" rel="noopener noreferrer" class="btn-primary" style="padding:10px 14px;border-radius:12px;font-weight:700;text-decoration:none">' + UI.esc(t('videos.follow', 'Follow')) + ' YouTube</a>';
      meta.appendChild(bar);
      const btn = bar.querySelector('#playerShareBtn');
      if (btn) btn.addEventListener('click', () => shareVideo(window.location.pathname, video.title));
    }
  }

  async function loadVideoPage() {
    showSkeletons(grid, 6);
    setCount(t('videos.loading', 'Loading...'));
    try {
      const video = await UI.fetchVideo(videoId);
      if (!video) throw new Error(t('videos.unavailable', 'This video is no longer available.'));
      renderPlayer(video);
      await loadGrid(video.channelTitle || 'trading', {
        eyebrow: t('videos.watch', 'Keep watching'),
        title: video.channelTitle ? t('videos.moreFrom', `More from ${video.channelTitle}`, { channel: video.channelTitle }) : t('videos.related', 'Related videos')
      });
    } catch (error) {
      playerSection.classList.remove('hidden');
      playerTitle.textContent = t('videos.unavailable', 'Video unavailable');
      playerChannel.innerHTML = '';
      playerStats.textContent = '';
      playerDescription.textContent = t('videos.unavailableDesc', 'We could not load this video from YouTube. It may have been removed or made private.');
      playerFrame.innerHTML = `<div class="video-state video-state-error"><div class="video-state-icon">${UI.icon('youtube', 'w-7 h-7')}</div><h3>${UI.esc(t('videos.unavailable', 'Video unavailable'))}</h3><p>${UI.esc(error && error.message ? error.message : t('videos.tryAgain', 'Please try again later.'))}</p></div>`;
      externalLink.removeAttribute('href');
      grid.innerHTML = UI.errorState(error && error.message);
      setCount(t('videos.error', 'Unavailable'));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = input.value.trim();
    if (!query) return;
    if (videoId) {
      window.location.href = `/videos?q=${encodeURIComponent(query)}`;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('q', query);
    window.history.replaceState({}, '', url.toString());
    loadGrid(query, { eyebrow: t('videos.searchResults', 'Search results'), title: t('videos.forQuery', `Videos for “${query}”`, { q: query }) });
  });

  const quickLinks = document.getElementById('videoQuickLinks');
  if (quickLinks) {
    quickLinks.addEventListener('click', (event) => {
      const button = event.target.closest('[data-query]');
      if (!button) return;
      input.value = button.getAttribute('data-query');
      form.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  }

  document.addEventListener('click', (event) => {
    const shareBtn = event.target.closest('.video-share-btn');
    if (shareBtn) {
      event.preventDefault();
      event.stopPropagation();
      shareVideo(shareBtn.getAttribute('data-share-url'), shareBtn.getAttribute('data-share-title'));
    }
  });

  window.addEventListener('pb:languagechange', () => {
    if (!videoId) {
      loadTrending();
      loadGrid(currentQuery, {
        eyebrow: currentQuery === 'trading' ? t('videos.searchResults', 'Search results') : t('videos.searchResults', 'Search results'),
        title: currentQuery === 'trading' ? t('videos.all', 'All Videos') : t('videos.forQuery', `Videos for “${currentQuery}”`, { q: currentQuery })
      });
    }
  });

  loadTrending();
  if (videoId) {
    loadVideoPage();
  } else {
    loadGrid(currentQuery, {
      eyebrow: t('videos.searchResults', 'Search results'),
      title: currentQuery === 'trading' ? t('videos.all', 'All Videos') : t('videos.forQuery', `Videos for “${currentQuery}”`, { q: currentQuery })
    });
  }
})();
