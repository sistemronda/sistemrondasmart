/**
 * Google Apps Script Client Shim (Polyfill) untuk GitHub Pages.
 * Menjembatani panggilan `google.script.run` dan `google.script.history`
 * ke endpoint JSON `doPost(e)` / `doGet(e)` pada Google Apps Script Web App.
 */
(function () {
  'use strict';

  // Jika berjalan di dalam Google Apps Script HtmlService asli, tidak perlu polyfill.
  if (typeof window.google !== 'undefined' && window.google.script && window.google.script.run) {
    return;
  }

  var STORAGE_KEY_URL = 'rsm_gas_web_app_url';

  function getConfiguredApiUrl() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      var qApi = sp.get('api');
      if (qApi && /^https:\/\/script\.google\.com\/macros\//i.test(qApi.trim())) {
        try { localStorage.setItem(STORAGE_KEY_URL, qApi.trim()); } catch (e) {}
        return qApi.trim();
      }
    } catch (eQ) {}

    var fromCfg = String(window.GAS_WEB_APP_URL || '').trim();
    if (fromCfg && /^https?:\/\//i.test(fromCfg)) {
      return fromCfg;
    }

    try {
      var fromLs = String(localStorage.getItem(STORAGE_KEY_URL) || '').trim();
      if (fromLs && /^https?:\/\//i.test(fromLs)) {
        return fromLs;
      }
    } catch (eLs) {}

    return '';
  }

  var promptShown = false;
  function promptForApiUrl() {
    if (promptShown) return;
    promptShown = true;
    var showPrompt = function () {
      if (document.getElementById('rsm-gas-setup-banner')) return;
      var banner = document.createElement('div');
      banner.id = 'rsm-gas-setup-banner';
      banner.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:999999;max-width:420px;background:#ffffff;border:2px solid #198754;border-radius:12px;padding:16px;box-shadow:0 12px 32px rgba(0,0,0,0.22);font-family:system-ui,-apple-system,sans-serif;font-size:13px;color:#1e293b;';
      banner.innerHTML =
        '<div style="font-weight:700;color:#198754;margin-bottom:6px;font-size:14px;">Konfigurasi Backend Google Apps Script</div>' +
        '<p style="margin:0 0 10px 0;line-height:1.45;">URL Web App Google Apps Script belum diisi di <code>docs/config.js</code>. Masukkan URL deployment (berakhiran <code>/exec</code>) untuk menghubungkan aplikasi ke Google Sheets:</p>' +
        '<input id="rsm-gas-url-input" type="url" placeholder="https://script.google.com/macros/s/.../exec" style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:10px;font-size:12px;box-sizing:border-box;">' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
          '<button id="rsm-gas-url-close" type="button" style="padding:6px 12px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:8px;cursor:pointer;font-size:12px;">Tutup</button>' +
          '<button id="rsm-gas-url-save" type="button" style="padding:6px 14px;border:none;background:#198754;color:#fff;border-radius:8px;cursor:pointer;font-weight:600;font-size:12px;">Simpan &amp; Muat Ulang</button>' +
        '</div>';
      document.body.appendChild(banner);
      document.getElementById('rsm-gas-url-close').onclick = function () { banner.remove(); };
      document.getElementById('rsm-gas-url-save').onclick = function () {
        var val = String(document.getElementById('rsm-gas-url-input').value || '').trim();
        if (!/^https:\/\/script\.google\.com\/macros\//i.test(val)) {
          alert('URL harus diawali https://script.google.com/macros/ dan berakhiran /exec');
          return;
        }
        try { localStorage.setItem(STORAGE_KEY_URL, val); } catch (e) {}
        window.location.reload();
      };
    };
    if (document.body) showPrompt();
    else window.addEventListener('DOMContentLoaded', showPrompt);
  }

  function invokeGasServer(fnName, args, successHandler, failureHandler, userObject) {
    var apiUrl = getConfiguredApiUrl();
    if (!apiUrl) {
      promptForApiUrl();
      var cfgErr = new Error('URL Backend Google Apps Script (GAS_WEB_APP_URL) belum dikonfigurasi di docs/config.js.');
      if (typeof failureHandler === 'function') {
        setTimeout(function () { failureHandler(cfgErr, userObject); }, 0);
      } else {
        console.error('[GAS-SHIM]', cfgErr.message);
      }
      return;
    }

    fetch(apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: fnName, args: args })
    })
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error('HTTP ' + resp.status + ' dari server Google Apps Script.');
        }
        return resp.text();
      })
      .then(function (txt) {
        var data;
        try {
          data = JSON.parse(txt);
        } catch (eJson) {
          throw new Error('Respon server bukan JSON valid. Pastikan Web App GAS di-deploy dengan akses "Anyone" dan berisi fungsi doPost(e).');
        }
        if (data && data.ok) {
          if (typeof successHandler === 'function') {
            successHandler(data.result, userObject);
          }
        } else {
          var errMsg = (data && data.error) ? data.error : 'Terjadi kesalahan pada server Google Apps Script.';
          var errObj = new Error(errMsg);
          if (typeof failureHandler === 'function') {
            failureHandler(errObj, userObject);
          } else {
            console.error('[GAS-SHIM]', fnName, errMsg);
          }
        }
      })
      .catch(function (err) {
        if (typeof failureHandler === 'function') {
          failureHandler(err instanceof Error ? err : new Error(String(err)), userObject);
        } else {
          console.error('[GAS-SHIM]', fnName, err);
        }
      });
  }

  function createRunner(state) {
    var cfg = state || { success: null, failure: null, userObj: undefined };
    return new Proxy(function () {}, {
      get: function (_target, prop) {
        if (prop === 'withSuccessHandler') {
          return function (fn) {
            return createRunner({ success: fn, failure: cfg.failure, userObj: cfg.userObj });
          };
        }
        if (prop === 'withFailureHandler') {
          return function (fn) {
            return createRunner({ success: cfg.success, failure: fn, userObj: cfg.userObj });
          };
        }
        if (prop === 'withUserObject') {
          return function (obj) {
            return createRunner({ success: cfg.success, failure: cfg.failure, userObj: obj });
          };
        }
        if (
          prop === '__isRsmSafeProxy' ||
          prop === '__rawRun' ||
          prop === 'then' ||
          prop === 'toJSON' ||
          prop === 'valueOf' ||
          prop === 'toString' ||
          prop === 'constructor' ||
          prop === 'inspect' ||
          prop === 'nodeType' ||
          typeof prop !== 'string' ||
          prop.charAt(0) === '_'
        ) {
          return undefined;
        }
        return function () {
          var args = Array.prototype.slice.call(arguments);
          invokeGasServer(prop, args, cfg.success, cfg.failure, cfg.userObj);
        };
      }
    });
  }

  // Routing awal dari URL ?page=...&tab=... (pengganti template server doGet)
  function resolveInitialRouting() {
    var pageMap = {
      register: 'register-module', surat: 'register-module',
      buku: 'buku-module', penduduk: 'buku-module', suratkeluar: 'buku-module',
      pemerintahan: 'pemerintahan-module',
      pertanahan: 'pertanahan-module', pbb: 'pertanahan-module',
      dokumentasi: 'dokumentasi-module',
      hukum: 'hukum-module',
      aspirasi: 'aspirasi-module', ikm: 'aspirasi-module', kepuasan: 'aspirasi-module', survei: 'aspirasi-module', emoticon: 'aspirasi-module',
      bukutamu: 'dashboard-page', 'buku-tamu': 'dashboard-page', buku_tamu: 'dashboard-page', tamu: 'dashboard-page',
      setting: 'setting-module',
      infografis: 'infografis-module', dashboard: 'infografis-module',
      menu: 'dashboard-page',
      sitasya: 'sitasya-module', posyandu: 'sitasya-module',
      user: 'manajemen-user-module', verifikasi: 'manajemen-user-module',
      profil: 'profil-user-module', akun: 'profil-user-module',
      warga: 'warga-module', portalwarga: 'warga-module',
      berita: 'berita-galeri-module', pengumuman: 'berita-galeri-module', galeri: 'berita-galeri-module',
      pernikahan: 'register-nikah-module', nikah: 'register-nikah-module',
      sppd: 'register-module', 'register-sppd': 'register-module',
      absensi: 'absensi-module', absensipegawai: 'absensi-module',
      umkm: 'umkm-module', pasar: 'umkm-module', pasarumkm: 'umkm-module', 'pasar-umkm': 'umkm-module',
      petaumkm: 'umkm-module', 'peta-umkm': 'umkm-module',
      pengelolaanpasar: 'pasar-module', 'pengelolaan-pasar': 'pasar-module', sipade: 'pasar-module', 'bku-pad': 'pasar-module',
      adminduk: 'layanan-adminduk-module', 'layanan-adminduk': 'layanan-adminduk-module', layananadminduk: 'layanan-adminduk-module', 'detail-persyaratan': 'layanan-adminduk-module',
      kesejahteraan: 'kesejahteraan-module', disabilitas: 'kesejahteraan-module', rutilahu: 'kesejahteraan-module',
      peta: 'peta-desa-module', petadesa: 'peta-desa-module', 'peta-desa': 'peta-desa-module', 'peta-batas': 'peta-desa-module'
    };
    var directModules = [
      'dashboard-page', 'infografis-module', 'register-module', 'register-nikah-module',
      'buku-module', 'pemerintahan-module', 'peta-desa-module', 'pertanahan-module', 'dokumentasi-module',
      'hukum-module', 'aspirasi-module', 'sitasya-module', 'berita-galeri-module',
      'manajemen-user-module', 'profil-user-module', 'setting-module', 'warga-module',
      'layanan-adminduk-module', 'absensi-module', 'umkm-module', 'pasar-module', 'kesejahteraan-module'
    ];
    var sp = new URLSearchParams(window.location.search || '');
    var rawPage = String(sp.get('page') || '').toLowerCase().trim();
    var rawTab = String(sp.get('tab') || '').toLowerCase().trim();
    var directService = '';
    if (/^(buku[\-_]?tamu|tamu)$/.test(rawPage)) directService = 'buku-tamu';
    else if (rawPage === 'aspirasi') directService = (rawTab === 'ikm') ? 'ikm' : ((rawTab === 'emoticon') ? 'emoticon' : 'aspirasi');
    else if (rawPage === 'ikm' || rawPage === 'kepuasan' || rawPage === 'survei') directService = 'ikm';
    else if (rawPage === 'emoticon') directService = 'emoticon';
    else if (/^(dashboard|dashboard[\-_]?publik|infografis)$/.test(rawPage)) directService = 'dashboard';
    else if (/^(banner|banner[\-_]?kegiatan|template[\-_]?banner|spanduk)$/.test(rawPage)) directService = 'banner';
    else if (/^(peta[\-_]?umkm|peta[\-_]?satelit[\-_]?umkm)$/.test(rawPage)) directService = 'peta-umkm';
    else if (/^(umkm|pasar|pasar[\-_]?umkm)$/.test(rawPage)) directService = 'umkm';

    window.__GH_INITIAL_PAGE__ = pageMap[rawPage] || (directModules.indexOf(rawPage) !== -1 ? rawPage : '');
    window.__GH_INITIAL_DIRECT_SERVICE__ = directService;
    window.__GH_INITIAL_DIRECT_TAB__ = rawTab;
    window.__GH_WEB_APP_BASE_URL__ = window.location.origin + window.location.pathname;
  }

  resolveInitialRouting();

  // Muat bootstrap setting website dari endpoint ?action=init jika tersedia
  (function bootstrapFromGasInit() {
    var apiUrl = getConfiguredApiUrl();
    if (!apiUrl) {
      promptForApiUrl();
      return;
    }
    var sep = apiUrl.indexOf('?') === -1 ? '?' : '&';
    fetch(apiUrl + sep + 'action=init', { method: 'GET', redirect: 'follow' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok) return;
        if (data.initialWebsiteSetting) {
          window.__INITIAL_WEBSITE_SETTING__ = data.initialWebsiteSetting;
          try {
            localStorage.setItem('websiteSettingCache', JSON.stringify(data.initialWebsiteSetting));
          } catch (e) {}
        }
        if (data.initialLoginVideo) {
          window.__INITIAL_LOGIN_VIDEO__ = data.initialLoginVideo;
        }
        if (data.initialFaviconUrl) {
          ['dynamic_favicon', 'dynamic_shortcut_icon', 'dynamic_apple_icon'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.href = data.initialFaviconUrl;
          });
        }
      })
      .catch(function () {});
  })();

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = createRunner();
  window.google.script.history = {
    replace: function (_state, params, hash) {
      try {
        var url = new URL(window.location.href);
        if (params && params.page) url.searchParams.set('page', params.page);
        else url.searchParams.delete('page');
        url.hash = hash ? ('#' + String(hash).replace(/^#/, '')) : '';
        window.history.replaceState(null, '', url.toString());
      } catch (e) {}
    },
    push: function (_state, params, hash) {
      try {
        var url = new URL(window.location.href);
        if (params && params.page) url.searchParams.set('page', params.page);
        url.hash = hash ? ('#' + String(hash).replace(/^#/, '')) : '';
        window.history.pushState(null, '', url.toString());
      } catch (e) {}
    }
  };
})();
