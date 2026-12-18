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

  const parts = window.location.pathname.split('/').filter(Boolean);
  const videoId = parts[0] === 'videos' && parts[1] ? decodeURIComponent(parts[1]) : null;
  const searchParams = new URLSearchParams(window.location.search);
  let currentQuery = (searchParams.get('q') || 'trading').trim() || 'trading';
  let requestToken = 0;

  input.value = currentQuery;

  function setCount(text) {
    countEl.textContent = text;
  }

  function setMeta(selector, value) {
    const element = document.querySelector(selector);
    if (element && value) element.setAttribute('content', String(value).replace(/\s+/g, ' ').trim().slice(0, 320));
  }

  function absoluteImage(value) {
    if (!value) return new URL('/og-default.png', window.location.origin).href;
    try { return new URL(value, window.location.origin).href; } catch (error) { return value; }
  }

  function updateVideoSeo(video) {
    const title = `${video.title || 'Trading video'} - Publistic Business`;
    const description = String(video.description || '').trim() || `Watch ${video.title || 'this trading video'} from ${video.channelTitle || 'YouTube'} on Publistic Business.`;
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

  function showSkeletons() {
    grid.innerHTML = UI.skeletonGrid(6);
  }

  async function loadGrid(query, options) {
    const opts = options || {};
    const token = ++requestToken;
    currentQuery = query;
    showSkeletons();
    setCount('Loading...');
    if (gridEyebrow) gridEyebrow.textContent = opts.eyebrow || 'Curated results';
    if (gridTitle) gridTitle.textContent = opts.title || 'Trading videos';

    try {
      const videos = await UI.fetchVideos(query, 12);
      if (token !== requestToken) return;
      if (!videos.length) {
        grid.innerHTML = UI.emptyState(`No real videos were returned for “${query}”. Try another search.`);
        setCount('0 videos');
        return;
      }
      grid.innerHTML = videos.map((video) => UI.card(video, { hrefBase: '/videos' })).join('');
      setCount(`${videos.length} video${videos.length === 1 ? '' : 's'}`);
    } catch (error) {
      if (token !== requestToken) return;
      grid.innerHTML = UI.errorState(error && error.message);
      setCount('Unavailable');
    }
  }

  function renderPlayer(video) {
    playerSection.classList.remove('hidden');
    playerFrame.innerHTML = `<iframe src="${UI.esc(UI.embedFor(video.id))}" title="${UI.esc(video.title || 'YouTube video')}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    playerTitle.textContent = video.title || 'YouTube video';
    playerChannel.innerHTML = `${UI.icon('youtube', 'w-4 h-4')}<span>${UI.esc(video.channelTitle || 'YouTube')}</span>`;
    const stats = [];
    if (video.viewCount != null) stats.push(`${UI.formatCount(video.viewCount)} views`);
    if (video.likeCount != null) stats.push(`${UI.formatCount(video.likeCount)} likes`);
    const date = UI.formatDate(video.publishedAt);
    if (date) stats.push(date);
    playerStats.textContent = stats.join(' · ');
    playerDescription.textContent = video.description || 'No description provided by the creator.';
    externalLink.href = video.url || `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    updateVideoSeo(video);
    titleEl.textContent = 'Watch and learn';
    subtitleEl.textContent = 'This video is streamed directly from YouTube. Creator credit and rights stay with the original channel.';
    if (gridEyebrow) gridEyebrow.textContent = 'Keep watching';
    if (gridTitle) gridTitle.textContent = video.channelTitle ? `More from ${video.channelTitle}` : 'Related videos';
  }

  async function loadVideoPage() {
    showSkeletons();
    setCount('Loading...');
    try {
      const video = await UI.fetchVideo(videoId);
      if (!video) throw new Error('This video is no longer available.');
      renderPlayer(video);
      await loadGrid(video.channelTitle || 'trading', {
        eyebrow: 'Keep watching',
        title: video.channelTitle ? `More from ${video.channelTitle}` : 'Related videos'
      });
    } catch (error) {
      playerSection.classList.remove('hidden');
      playerTitle.textContent = 'Video unavailable';
      playerChannel.innerHTML = '';
      playerStats.textContent = '';
      playerDescription.textContent = 'We could not load this video from YouTube. It may have been removed or made private.';
      playerFrame.innerHTML = `<div class="video-state video-state-error"><div class="video-state-icon">${UI.icon('youtube', 'w-7 h-7')}</div><h3>Video unavailable</h3><p>${UI.esc(error && error.message ? error.message : 'Please try again later.')}</p></div>`;
      externalLink.removeAttribute('href');
      grid.innerHTML = UI.errorState(error && error.message);
      setCount('Unavailable');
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
    loadGrid(query, { eyebrow: 'Search results', title: `Videos for “${query}”` });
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

  if (videoId) {
    loadVideoPage();
  } else {
    if (currentQuery !== 'trading') {
      if (gridEyebrow) gridEyebrow.textContent = 'Search results';
      if (gridTitle) gridTitle.textContent = `Videos for “${currentQuery}”`;
    }
    loadGrid(currentQuery, {
      eyebrow: currentQuery === 'trading' ? 'Curated results' : 'Search results',
      title: currentQuery === 'trading' ? 'Trading videos' : `Videos for “${currentQuery}”`
    });
  }
})();
