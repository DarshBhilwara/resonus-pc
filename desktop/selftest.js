// Runs inside the webview when RESONUS_SELFTEST is set (see src-tauri/src/lib.rs).
// Results go to the terminal through the `debug_log` command. Development aid.
(function () {
  function log(m) {
    try { window.__TAURI_INTERNALS__.invoke('debug_log', { msg: String(m) }); } catch (e) {}
  }
  function convert(op, params) {
    var base = navigator.userAgent.indexOf('Windows') >= 0 ? 'http://rfs.localhost/' : 'rfs://localhost/';
    var qs = Object.keys(params || {}).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return base + op + (qs ? '?' + qs : '');
  }
  function syncGet(op, params) {
    var x = new XMLHttpRequest();
    x.open('GET', convert(op, params), false);
    x.send();
    return { status: x.status, text: x.responseText };
  }
  function syncPost(op, params, body) {
    var x = new XMLHttpRequest();
    x.open('POST', convert(op, params), false);
    x.send(body);
    return { status: x.status, text: x.responseText };
  }
  // Whatever the app itself complains about while it starts.
  window.addEventListener('error', function (e) { log('window error: ' + e.message + ' @' + e.filename + ':' + e.lineno); });
  window.addEventListener('unhandledrejection', function (e) { log('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)); });
  ['warn', 'error'].forEach(function (lvl) {
    var orig = console[lvl];
    console[lvl] = function () {
      log('console.' + lvl + ': ' + Array.prototype.slice.call(arguments).map(String).join(' ').slice(0, 400));
      return orig.apply(console, arguments);
    };
  });
  window.addEventListener('load', function () {
    setTimeout(function () {
      var results = [];
      function check(name, cond, extra) {
        results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' ' + extra : ''));
      }
      try {
        log('selftest start, paths=' + JSON.stringify(window.__RESONUS__));
        var dir = window.__RESONUS__.cacheDir + 'selftest';
        var file = dir + '/a.txt';
        syncGet('rm', { p: dir });
        var r = syncGet('mkdir', { p: dir, intermediates: 1 });
        check('sync mkdir', r.status === 200, JSON.stringify(r));
        r = syncPost('write', { p: file }, 'hello');
        check('sync write', r.status === 200, JSON.stringify(r));
        r = syncGet('stat', { p: file });
        var st = JSON.parse(r.text);
        check('sync stat', st.exists && st.size === 5 && !st.isDir, r.text);
        r = syncPost('write', { p: file, append: 1 }, ' world');
        r = syncGet('stat', { p: file });
        check('sync append', JSON.parse(r.text).size === 11, r.text);
        r = syncGet('list', { p: dir });
        check('sync list', r.text === '["a.txt"]', r.text);
        r = syncGet('stat', { p: dir + '/missing' });
        check('stat missing', JSON.parse(r.text).exists === false, r.text);
        r = syncGet('disk', { p: dir });
        check('disk', JSON.parse(r.text).free > 0, r.text);
        fetch(convert('read', { p: file })).then(function (res) { return res.text(); }).then(function (t) {
          check('async read', t === 'hello world', t);
          return window.__TAURI_INTERNALS__.invoke('fs_download', {
            id: 'st', url: 'https://example.com/', dest: dir + '/dl.html', headers: {},
          });
        }).then(function (d) {
          check('download', d.status === 200, JSON.stringify(d).slice(0, 120));
          var s = JSON.parse(syncGet('stat', { p: dir + '/dl.html' }).text);
          check('download file written', s.exists && s.size > 100, String(s.size));
        }).catch(function (e) {
          check('async/download', false, String(e));
        }).then(function () {
          syncGet('rm', { p: dir });
          check('rm', JSON.parse(syncGet('stat', { p: dir }).text).exists === false);
          results.forEach(log);
          log('selftest done');
        });
      } catch (e) {
        results.forEach(log);
        log('selftest threw: ' + e);
      }
    }, 800);
  });
})();
