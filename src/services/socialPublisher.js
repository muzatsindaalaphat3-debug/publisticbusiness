// ============================================
// SOCIAL PUBLISHER - Real social media publishing
// Posts a user's video as Reels / short-form video
// to Facebook, Instagram (Reels) and TikTok using
// credentials from .env.
//
// Media URLs sent to Meta/TikTok are always made
// absolute. Their servers download the media, so a
// relative "/uploads/x.mp4" path can never work.
//
// When credentials are missing we return a simulated
// result WITHOUT a fake post id, so callers never
// store demo ids as real production post ids.
// ============================================
const fetch = require('node-fetch');
const { toAbsoluteUrl, isPublicHttpsUrl, getPublicBaseUrl } = require('../utils/publicUrl');

const GRAPH = 'https://graph.facebook.com/v21.0';

function isPlaceholder(val) {
  if (!val) return true;
  const s = String(val);
  return /^(your-|xxxx|changeme|replace|put-|TODO|your |\.\.\.|""|'')/i.test(s.trim()) || s.trim().length < 20;
}

function simulatedResult(platform, note) {
  return {
    status: 'simulated',
    simulated: true,
    platform,
    postId: null,
    note
  };
}

// Accept only real ids returned by the platform.
function isSimulatedId(value) {
  if (!value) return true;
  return /^(fb|ig|tt|wa|[a-z]+)_(sim|demo)_/i.test(String(value));
}

function resultPostId(result) {
  if (!result || result.simulated || result.status !== 'posted' || !result.postId) return null;
  return isSimulatedId(result.postId) ? null : String(result.postId);
}

function isPublished(result) {
  return !!resultPostId(result);
}

function normaliseMedia(post, cfg) {
  const base = cfg.publicBaseUrl || getPublicBaseUrl();
  return {
    ...post,
    imageUrl: toAbsoluteUrl(post.imageUrl, base),
    videoUrl: toAbsoluteUrl(post.videoUrl, base)
  };
}

function requirePublicHttps(url, label) {
  if (!url) {
    return { ok: false, error: `${label} is required for this platform.` };
  }
  if (!isPublicHttpsUrl(url)) {
    return {
      ok: false,
      error: `${label} must be an absolute public HTTPS URL. Check PUBLIC_BASE_URL in .env (current: ${url}).`
    };
  }
  return { ok: true };
}

// ---------- Facebook / Instagram Reels ----------
// For a Facebook Page, uploading a video posts it as a Page Reel.
// Image-only posts fall back to a normal Page photo post.
async function postToFacebookReels({ caption, imageUrl, videoUrl }, cfg) {
  const token = cfg.accessToken || process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
  const pageId = cfg.pageId || process.env.FACEBOOK_PAGE_ID;

  if (isPlaceholder(token) || !pageId) {
    return simulatedResult(
      'facebook',
      'Facebook posting needs a real FACEBOOK_PAGE_ACCESS_TOKEN + FACEBOOK_PAGE_ID. Saved as simulated (no post id).'
    );
  }

  try {
    if (!videoUrl && !imageUrl) {
      const feedRes = await fetch(`${GRAPH}/${pageId}/feed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_token: token,
          message: caption || ''
        }),
        signal: AbortSignal.timeout(15000)
      });
      const feed = await feedRes.json();
      if (!feedRes.ok || feed.error) {
        throw new Error(feed.error?.message || 'Facebook text post failed');
      }
      const postId = feed.id || feed.post_id;
      return {
        status: 'posted',
        postId,
        platform: 'facebook',
        url: postId ? `https://www.facebook.com/${postId}` : null
      };
    }

    if (!videoUrl && imageUrl) {
      const check = requirePublicHttps(imageUrl, 'Image URL');
      if (!check.ok) return { status: 'error', simulated: false, postId: null, error: check.error };

      const photoRes = await fetch(`${GRAPH}/${pageId}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_token: token,
          url: imageUrl,
          caption: caption || '',
          published: true
        }),
        signal: AbortSignal.timeout(15000)
      });
      const photo = await photoRes.json();
      if (!photoRes.ok || photo.error) {
        throw new Error(photo.error?.message || 'Facebook photo post failed');
      }
      return {
        status: 'posted',
        postId: photo.id || photo.post_id,
        platform: 'facebook',
        url: photo.post_id ? `https://www.facebook.com/${photo.post_id}` : null
      };
    }

    const check = requirePublicHttps(videoUrl, 'Video URL');
    if (!check.ok) return { status: 'error', simulated: false, postId: null, error: check.error };

    // Meta's Reels Publishing API is a 3-step session:
    //   1. upload_phase=start  -> { video_id, upload_url }
    //   2. POST the bytes to upload_url
    //   3. upload_phase=finish -> publishes the reel
    // Posting `video_url` directly to /video_reels is rejected by Meta.

    // Step 1: initialize the upload session.
    const startRes = await fetch(`${GRAPH}/${pageId}/video_reels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'start',
        access_token: token
      }),
      signal: AbortSignal.timeout(15000)
    });
    const start = await startRes.json();
    if (!startRes.ok || start.error) {
      throw new Error(start.error?.message || 'Facebook reels setup failed');
    }

    const videoId = start.video_id || start.id;
    const uploadUrl = start.upload_url;
    if (!videoId || !uploadUrl) {
      throw new Error('Facebook did not return a video id / upload url');
    }

    // Step 2: download the media we host and stream it to Meta's upload host.
    const mediaRes = await fetch(videoUrl);
    if (!mediaRes.ok) {
      throw new Error(`Could not download video for Facebook upload (HTTP ${mediaRes.status})`);
    }
    const videoBuffer = await mediaRes.buffer();
    if (!videoBuffer || videoBuffer.length === 0) {
      throw new Error('Video file is empty; nothing to upload to Facebook');
    }

    const uploadRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${token}`,
        offset: '0',
        file_size: String(videoBuffer.length)
      },
      body: videoBuffer,
      signal: AbortSignal.timeout(30000)
    });
    const uploaded = await uploadRes.json().catch(() => ({}));
    if (!uploadRes.ok || uploaded.error) {
      throw new Error(uploaded.error?.message || `Facebook video upload failed (HTTP ${uploadRes.status})`);
    }

    // Step 3: publish the uploaded reel.
    const finishRes = await fetch(`${GRAPH}/${pageId}/video_reels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_phase: 'finish',
        video_id: videoId,
        video_state: 'PUBLISHED',
        description: caption || '',
        access_token: token
      }),
      signal: AbortSignal.timeout(15000)
    });
    const finish = await finishRes.json();
    if (!finishRes.ok || finish.error) {
      throw new Error(finish.error?.message || 'Facebook reels publish failed');
    }
    if (finish.success === false) {
      throw new Error('Facebook did not publish the reel');
    }

    return {
      status: 'posted',
      postId: String(videoId),
      platform: 'facebook',
      url: `https://www.facebook.com/reel/${videoId}`
    };
  } catch (error) {
    console.error('Facebook reels error:', error.message);
    return { status: 'error', simulated: false, postId: null, error: error.message };
  }
}

// ---------- Instagram Reels / image posts ----------
async function postToInstagramReels({ caption, imageUrl, videoUrl }, cfg) {
  if (!imageUrl && !videoUrl) {
    return { status: 'error', simulated: false, postId: null, error: 'Instagram requires a photo or video' };
  }
  const token = cfg.accessToken || process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
  const igUserId = cfg.igUserId || process.env.INSTAGRAM_BUSINESS_ID;

  if (isPlaceholder(token) || !igUserId) {
    return simulatedResult(
      'instagram',
      'Instagram posting needs a real access token + INSTAGRAM_BUSINESS_ID. Saved as simulated (no post id).'
    );
  }

  try {
    const useVideo = !!videoUrl;
    const mediaUrl = useVideo ? videoUrl : imageUrl;
    const check = requirePublicHttps(mediaUrl, useVideo ? 'Video URL' : 'Image URL');
    if (!check.ok) return { status: 'error', simulated: false, postId: null, error: check.error };

    // Step 1: create media container.
    const containerBody = {
      access_token: token,
      caption: caption || ''
    };
    if (useVideo) {
      containerBody.media_type = 'REELS';
      containerBody.video_url = videoUrl;
      containerBody.thumb_offset = 0;
    } else {
      containerBody.image_url = imageUrl;
    }

    const createRes = await fetch(`${GRAPH}/${igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(containerBody)
    });
    const created = await createRes.json();
    if (!createRes.ok || created.error) {
      throw new Error(created.error?.message || 'Instagram container create failed');
    }

    // Step 2: poll until the media is ready then publish.
    // Max 5 attempts × 3s = 15 seconds max wait (was 10 × 4s = 40s)
    const MAX_POLL_ATTEMPTS = 5;
    const POLL_INTERVAL = 3000;
    const MAX_WAIT_TIME = MAX_POLL_ATTEMPTS * POLL_INTERVAL;
    const deadline = Date.now() + MAX_WAIT_TIME;

    let finished = false;
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
      if (Date.now() > deadline) throw new Error('Instagram media was not ready in time');
      const stRes = await fetch(`${GRAPH}/${created.id}?fields=status_code&access_token=${encodeURIComponent(token)}`);
      const st = await stRes.json();
      if (st.status_code === 'FINISHED') {
        finished = true;
        break;
      }
      if (st.status_code === 'ERROR') throw new Error(st.status_message || 'IG media failed');
      await new Promise(r => setTimeout(r, POLL_INTERVAL));
    }
    if (!finished) throw new Error('Instagram media was not ready in time');

    const pubRes = await fetch(`${GRAPH}/${igUserId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: token, creation_id: created.id })
    });
    const published = await pubRes.json();
    if (!pubRes.ok || published.error) {
      throw new Error(published.error?.message || 'Instagram publish failed');
    }

    return {
      status: 'posted',
      postId: published.id,
      platform: 'instagram',
      url: useVideo
        ? `https://www.instagram.com/reel/${published.id}/`
        : `https://www.instagram.com/p/${published.id}/`
    };
  } catch (error) {
    console.error('Instagram reels error:', error.message);
    return { status: 'error', simulated: false, postId: null, error: error.message };
  }
}

// ---------- TikTok Direct Post ----------
async function postToTikTok({ caption, imageUrl, videoUrl }, cfg) {
  if (!videoUrl) {
    return { status: 'error', simulated: false, postId: null, error: 'TikTok requires a video' };
  }
  const accessToken = cfg.accessToken || '';
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;

  // TikTok requires an OAuth access_token from a logged-in user.
  if (!accessToken || isPlaceholder(accessToken)) {
    return simulatedResult(
      'tiktok',
      'TikTok posting needs a user access token from TikTok OAuth. Saved as simulated (no post id).'
    );
  }

  try {
    if (!clientKey || !clientSecret) {
      return simulatedResult(
        'tiktok',
        'TikTok posting needs TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET. Saved as simulated (no post id).'
      );
    }

    const check = requirePublicHttps(videoUrl, 'Video URL');
    if (!check.ok) return { status: 'error', simulated: false, postId: null, error: check.error };

    const uploadRes = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        post_info: {
          title: caption || '',
          privacy_level: 'SELF_ONLY',
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false
        },
        source_info: {
          source: 'PULL_FROM_URL',
          video_url: videoUrl
        },
        post_mode: 'DIRECT_POST',
        media_type: 'VIDEO'
      })
    });
    const data = await uploadRes.json();
    const publishId = data?.data?.publish_id;
    const apiError = data?.error && data.error.code && data.error.code !== 'ok' ? data.error : null;
    if (!uploadRes.ok || apiError || !publishId) {
      throw new Error(
        apiError?.message || data?.message || `TikTok publish failed (HTTP ${uploadRes.status})`
      );
    }

    return {
      status: 'posted',
      postId: String(publishId),
      platform: 'tiktok',
      // TikTok processes the video asynchronously; the final video URL is not
      // known at publish time, so never fabricate one.
      url: null
    };
  } catch (error) {
    console.error('TikTok error:', error.message);
    return { status: 'error', simulated: false, postId: null, error: error.message };
  }
}

// ---------- YouTube upload (multipart) ----------
async function postToYouTube({ caption, videoUrl }, cfg) {
  if (!videoUrl) {
    return { status: 'error', simulated: false, postId: null, error: 'YouTube requires a video' };
  }
  const token = cfg.accessToken || process.env.YOUTUBE_ACCESS_TOKEN;
  if (!token || isPlaceholder(token)) {
    return simulatedResult(
      'youtube',
      'YouTube posting needs an OAuth access token with youtube.upload scope. Saved as simulated (no post id).'
    );
  }
  try {
    const check = requirePublicHttps(videoUrl, 'Video URL');
    if (!check.ok) return { status: 'error', simulated: false, postId: null, error: check.error };

    const mediaRes = await fetch(videoUrl);
    if (!mediaRes.ok) throw new Error(`Could not download video for YouTube upload (HTTP ${mediaRes.status})`);
    const videoBuffer = await mediaRes.buffer();
    if (!videoBuffer || videoBuffer.length === 0) throw new Error('Video file is empty; nothing to upload to YouTube');

    const boundary = 'publistic-youtube-' + Date.now();
    const metadata = JSON.stringify({
      snippet: { title: String(caption || 'Trading video').slice(0, 100), description: caption || '', categoryId: '22' },
      status: { privacyStatus: 'public' }
    });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`, 'utf8'),
      Buffer.from(`--${boundary}\r\nContent-Type: video/*\r\n\r\n`, 'utf8'),
      videoBuffer,
      Buffer.from(`\r\n--${boundary}--`, 'utf8')
    ]);

    const uploadRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length)
      },
      body
    });
    const data = await uploadRes.json();
    if (!uploadRes.ok || (data.error && data.error.message)) {
      throw new Error((data.error && data.error.message) || `YouTube upload failed (HTTP ${uploadRes.status})`);
    }
    return {
      status: 'posted',
      postId: String(data.id),
      platform: 'youtube',
      url: data.id ? `https://www.youtube.com/watch?v=${data.id}` : null
    };
  } catch (error) {
    console.error('YouTube upload error:', error.message);
    return { status: 'error', simulated: false, postId: null, error: error.message };
  }
}

async function publishToPlatform(platform, post, cfg = {}) {
  // Meta/TikTok fetch media from their servers, so relative paths must be
  // converted to absolute public URLs before calling the platform API.
  post = normaliseMedia(post, cfg);

  // Append the seller's login phone number to the caption so customers
  // on social media can contact them directly for the product shown.
  if (cfg.phone && post.caption && post.caption.indexOf(cfg.phone) === -1) {
    post = { ...post, caption: post.caption + `\n\nKanda / Call: ${cfg.phone}` };
  }

  switch (platform) {
    case 'facebook':
      return postToFacebookReels(post, cfg);
    case 'instagram':
      return postToInstagramReels(post, cfg);
     case 'tiktok':
       return postToTikTok(post, cfg);
     case 'youtube':
       return postToYouTube(post, cfg);
    case 'whatsapp':
      if (post.videoUrl) {
        return { status: 'error', simulated: false, postId: null, error: 'WhatsApp Business does not support video publishing yet' };
      }
      return simulatedResult(
        'whatsapp',
        'WhatsApp Business is text/image only and requires Cloud API credentials; prepared only, not published.'
      );
    default:
      return simulatedResult(platform, 'Unknown platform - simulated.');
  }
}

module.exports = {
  publishToPlatform,
  isPublished,
  resultPostId,
  isSimulatedId
};
