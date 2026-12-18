(function () {
  'use strict';

  var DEFAULTS = {
    endpoint: '/api/media/upload',
    field: 'file',
    maxSize: 50 * 1024 * 1024,
    maxFiles: 12,
    concurrency: 2,
    compressImages: true,
    maxImageEdge: 1600,
    jpegQuality: 0.85,
    retries: 1,
    allowed: [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
  };

  var active = {};

  function settings(opts) {
    return Object.assign({}, DEFAULTS, opts || {});
  }

  function humanSize(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
    return n + ' B';
  }

  function isAllowed(file, opts) {
    var type = (file && file.type || '').toLowerCase();
    if (opts.allowed.indexOf(type) === -1) return false;
    return true;
  }

  function validate(files, opts) {
    var incoming = Array.prototype.slice.call(files || []);
    var accepted = [];
    var rejected = [];

    if (incoming.length > opts.maxFiles) {
      incoming.slice(opts.maxFiles).forEach(function (file) {
        rejected.push({ file: file, error: 'Max ' + opts.maxFiles + ' dosiye ubanza.' });
      });
      incoming = incoming.slice(0, opts.maxFiles);
    }

    var seen = {};
    incoming.forEach(function (file) {
      var key = (file.name || '') + ':' + file.size + ':' + (file.lastModified || 0);
      if (seen[key]) {
        rejected.push({ file: file, error: 'Dosiye yamaze gutorwa: ' + (file.name || 'unknown') });
        return;
      }
      seen[key] = true;
      if (!isAllowed(file, opts)) {
        rejected.push({ file: file, error: 'Ubwoko bw\'a dosiye ntibwemewe: ' + (file.name || 'unknown') });
      } else if (file.size > opts.maxSize) {
        rejected.push({ file: file, error: 'Dosiye nini cyane: ' + (file.name || 'unknown') + ' (' + humanSize(file.size) + ')' });
      } else if (!file.size) {
        rejected.push({ file: file, error: 'Dosiye isa n\'ubusa: ' + (file.name || 'unknown') });
      } else {
        accepted.push(file);
      }
    });

    return { accepted: accepted, rejected: rejected };
  }

  function previewUrl(file) {
    if (!file || typeof URL === 'undefined' || !URL.createObjectURL) return '';
    return URL.createObjectURL(file);
  }

  function parseResponse(xhr) {
    var data = null;
    try {
      data = JSON.parse(xhr.responseText || '{}');
    } catch (err) {
      data = null;
    }
    return data || {};
  }

  function withExtension(name, mime) {
    var base = String(name || 'upload').replace(/\.[^.]+$/, '');
    if (mime === 'image/jpeg') return base + '.jpg';
    if (mime === 'image/png') return base + '.png';
    if (mime === 'image/webp') return base + '.webp';
    return name || 'upload';
  }

  async function prepareFile(file, cfg) {
    if (!cfg.compressImages || !file || !/^image\//.test(file.type || '') || file.type === 'image/gif') return file;
    if (file.size < 800 * 1024 || typeof Image === 'undefined' || typeof document === 'undefined') return file;
    var url = '';
    try {
      url = previewUrl(file);
      if (!url) return file;
      var img = new Image();
      await new Promise(function (resolve, reject) {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      var width = img.naturalWidth || 0;
      var height = img.naturalHeight || 0;
      if (!width || !height) return file;
      var scale = Math.min(1, cfg.maxImageEdge / Math.max(width, height));
      if (scale >= 1 && file.size < 2 * 1024 * 1024) return file;
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      var context = canvas.getContext('2d');
      if (!context) return file;
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      var mime = ['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) !== -1 ? file.type : 'image/jpeg';
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, mime, cfg.jpegQuality); });
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], withExtension(file.name, blob.type || mime), {
        type: blob.type || mime,
        lastModified: file.lastModified || Date.now()
      });
    } catch (err) {
      return file;
    } finally {
      if (url && URL.revokeObjectURL) URL.revokeObjectURL(url);
    }
  }

  function uploadOne(file, opts, hooks) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var key = file.name + ':' + file.size + ':' + (file.lastModified || 0);
      active[key] = xhr;

      xhr.open('POST', opts.endpoint, true);

      var token = '';
      try { token = localStorage.getItem('token') || ''; } catch (err) { token = ''; }
      if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.responseType = 'text';

      xhr.upload.onprogress = function (event) {
        if (!event.lengthComputable) return;
        var pct = Math.min(100, Math.round(event.loaded / event.total * 100));
        if (hooks.onProgress) hooks.onProgress(file, pct, event.loaded, event.total);
      };

      xhr.onload = function () {
        delete active[key];
        var data = parseResponse(xhr);
        if (xhr.status >= 200 && xhr.status < 300 && data.success !== false) {
          if (hooks.onProgress) hooks.onProgress(file, 100, file.size, file.size);
          resolve(data);
          return;
        }
        var error = new Error(data.error || data.message || ('Upload failed (' + xhr.status + ')'));
        error.status = xhr.status;
        error.data = data;
        reject(error);
      };

      xhr.onerror = function () {
        delete active[key];
        reject(new Error('Network error while uploading ' + (file.name || 'file')));
      };

      xhr.onabort = function () {
        delete active[key];
        var error = new Error('Upload cancelled');
        error.aborted = true;
        reject(error);
      };

      var form = new FormData();
      form.append(opts.field, file, file.name);
      Object.keys(opts.extra || {}).forEach(function (name) {
        form.append(name, opts.extra[name]);
      });
      xhr.send(form);
    });
  }

  async function upload(files, opts, hooks) {
    var cfg = settings(opts);
    var cb = hooks || {};
    var result = validate(files, cfg);
    var outcome = { uploaded: [], rejected: result.rejected, errors: [], total: result.accepted.length };

    if (cb.onValidate) cb.onValidate(result);
    if (!result.accepted.length) return outcome;

    var queue = result.accepted.slice();
    var workers = [];

    async function worker() {
      while (queue.length) {
        var file = queue.shift();
        if (cb.onStart) cb.onStart(file);
        try {
          var prepared = await prepareFile(file, cfg);
          var uploadHooks = {
            onProgress: function (ignored, pct, loaded, total) {
              if (cb.onProgress) cb.onProgress(file, pct, loaded, total);
            }
          };
          var data = null;
          var attempts = 0;
          while (attempts <= cfg.retries) {
            try {
              data = await uploadOne(prepared, cfg, uploadHooks);
              break;
            } catch (err) {
              attempts += 1;
              var retryable = !err.aborted && (!err.status || err.status >= 500);
              if (!retryable || attempts > cfg.retries) throw err;
            }
          }
          var item = data.media || data.data || data;
          outcome.uploaded.push({ file: file, data: data, item: item });
          if (cb.onDone) cb.onDone(file, item, data);
        } catch (err) {
          outcome.errors.push({ file: file, error: err });
          if (cb.onError) cb.onError(file, err);
        }
      }
    }

    for (var i = 0; i < Math.min(cfg.concurrency, result.accepted.length); i += 1) {
      workers.push(worker());
    }

    await Promise.all(workers);
    if (cb.onComplete) cb.onComplete(outcome);
    if (outcome.uploaded.length && window.PBLive) {
      window.PBLive.changed(['media'], { source: 'upload', count: outcome.uploaded.length });
    }
    return outcome;
  }

  function cancel(file) {
    if (!file) return false;
    var key = file.name + ':' + file.size + ':' + (file.lastModified || 0);
    var xhr = active[key];
    if (!xhr) return false;
    xhr.abort();
    return true;
  }

  window.PBUpload = {
    upload: upload,
    validate: validate,
    previewUrl: previewUrl,
    prepareFile: prepareFile,
    humanSize: humanSize,
    cancel: cancel,
    defaults: DEFAULTS
  };
})();
