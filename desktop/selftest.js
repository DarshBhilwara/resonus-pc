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
        log('probe: SharedArrayBuffer=' + (typeof SharedArrayBuffer) + ' crossOriginIsolated=' + window.crossOriginIsolated +
          ' opfs=' + !!(navigator.storage && navigator.storage.getDirectory) + ' Worker=' + (typeof Worker) +
          ' secure=' + window.isSecureContext + ' origin=' + location.origin);
        if (navigator.storage && navigator.storage.getDirectory) {
          navigator.storage.getDirectory().then(function (root) {
            return root.getFileHandle('probe.db', { create: true });
          }).then(function (h) {
            log('probe: opfs file handle ok, createSyncAccessHandle=' + (typeof h.createSyncAccessHandle));
          }).catch(function (e) { log('probe: opfs failed: ' + e); });
        }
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
          // SQLite in Rust, through the same commands the expo-sqlite shim uses.
          var inv = window.__TAURI_INTERNALS__.invoke;
          var id;
          return inv('db_open', { name: 't.db', dir: dir }).then(function (i) {
            id = i;
            return inv('db_exec', { id: id, sql: 'PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL, data BLOB);' });
          }).then(function () {
            return inv('db_run', { id: id, sql: 'INSERT INTO t (name, score, data) VALUES (?, ?, ?)', params: ['héllo', 1.5, [1, 2, 3]] });
          }).then(function (r) {
            check('db insert', r.changes === 1 && r.lastInsertRowId === 1, JSON.stringify(r));
            return inv('db_run', { id: id, sql: 'INSERT INTO t (name) VALUES (?)', params: [null] });
          }).then(function () {
            return inv('db_query', { id: id, sql: 'SELECT * FROM t ORDER BY id', params: [], first: false });
          }).then(function (rows) {
            check('db select', rows.length === 2 && rows[0].name === 'héllo' && rows[0].score === 1.5 &&
              JSON.stringify(rows[0].data) === '[1,2,3]' && rows[1].name === null, JSON.stringify(rows));
            return inv('db_query', { id: id, sql: 'SELECT name FROM t WHERE id = ?', params: [1], first: true });
          }).then(function (rows) {
            check('db first', rows.length === 1 && rows[0].name === 'héllo', JSON.stringify(rows));
            return inv('db_exec', { id: id, sql: 'BEGIN' });
          }).then(function () {
            return inv('db_run', { id: id, sql: 'DELETE FROM t', params: [] });
          }).then(function () {
            return inv('db_exec', { id: id, sql: 'ROLLBACK' });
          }).then(function () {
            return inv('db_query', { id: id, sql: 'SELECT COUNT(*) AS n FROM t', params: [], first: true });
          }).then(function (rows) {
            check('db rollback', rows[0].n === 2, JSON.stringify(rows));
            return inv('db_run', { id: id, sql: 'BAD SQL', params: [] }).then(function () {
              check('db error reported', false, 'no error');
            }, function (e) { check('db error reported', /syntax|BAD/i.test(String(e)), String(e)); });
          }).then(function () { return inv('db_close', { id: id }); })
            .catch(function (e) { check('db', false, String(e)); });
        }).then(function () {
          // The audio engine (libmpv): two tones, the second queued gapless behind the first.
          var audioDir = '__AUDIO_DIR__';
          if (audioDir.indexOf('__') === 0) return;
          var inv = window.__TAURI_INTERNALS__.invoke;
          var ev = [];
          var cb = window.__TAURI_INTERNALS__.transformCallback(function (e) { if (e.payload.id === 'st-audio') ev.push(e.payload); });
          var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
          return inv('plugin:event|listen', { event: 'audio-state', target: { kind: 'Any' }, handler: cb }).then(function () {
            return inv('audio_create', { id: 'st-audio' });
          }).then(function () { return inv('audio_set_volume', { id: 'st-audio', volume: 0 }); })
            .then(function () { return inv('audio_load', { id: 'st-audio', uri: 'file://' + audioDir + '/a.flac', headers: {} }); })
            .then(function () { return inv('audio_set_next', { id: 'st-audio', uri: 'file://' + audioDir + '/b.flac', headers: {} }); })
            .then(function () { return inv('audio_set_paused', { id: 'st-audio', paused: false }); })
            .then(function () { return sleep(2000); })
            .then(function () {
              var last = ev[ev.length - 1] || {};
              check('audio loaded + playing', ev.some(function (e) { return e.loaded; }) && last.paused === false && !last.coreIdle, JSON.stringify(last));
              check('audio duration', ev.some(function (e) { return e.duration > 2.8 && e.duration < 3.2; }), 'durations ' + ev.map(function (e) { return e.duration.toFixed(2); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(','));
              check('audio position advances', last.position > 1 && last.position < 3, 'position ' + last.position);
              return inv('audio_seek', { id: 'st-audio', seconds: 0.5 });
            })
            .then(function () { return sleep(5500); })
            .then(function () {
              var transitions = ev.filter(function (e) { return e.transition; }).length;
              var finished = ev.filter(function (e) { return e.finished; }).length;
              check('audio gapless transition (exactly 1)', transitions === 1, 'transitions=' + transitions);
              check('audio finished once, after transition', finished === 1 && ev.findIndex(function (e) { return e.finished; }) > ev.findIndex(function (e) { return e.transition; }), 'finished=' + finished);
              check('audio no error', !ev.some(function (e) { return e.error; }), JSON.stringify(ev.filter(function (e) { return e.error; })[0]));
              return inv('audio_remove', { id: 'st-audio' });
            }).catch(function (e) { check('audio', false, String(e)); });
        }).then(function () {
          // The same engine through the expo-audio shim, with the calls the app makes.
          var audioDir = '__AUDIO_DIR__';
          if (audioDir.indexOf('__') === 0 || !window.__resonusAudio) return;
          var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
          var p = window.__resonusAudio.createAudioPlayer(null, { updateInterval: 500 });
          var statuses = [], transitions = 0;
          p.addListener('playbackStatusUpdate', function (s) { statuses.push(s); });
          p.addListener('trackTransition', function () { transitions++; });
          p.volume = 0;
          p.replace({ uri: 'file://' + audioDir + '/a.flac', headers: {} });
          p.setNextSource({ uri: 'file://' + audioDir + '/b.flac' });
          p.play();
          return sleep(1500).then(function () {
            check('shim playing', p.playing && p.isLoaded && !p.isBuffering && p.duration > 2.8, 'playing=' + p.playing + ' loaded=' + p.isLoaded + ' buf=' + p.isBuffering + ' dur=' + p.duration);
            var t = p.currentTime;
            check('shim currentTime moves', t > 0.7 && t < 2.5, 'currentTime=' + t);
            p.pause();
            return sleep(300);
          }).then(function () {
            var t1 = p.currentTime;
            return sleep(400).then(function () {
              check('shim pause holds position', !p.playing && Math.abs(p.currentTime - t1) < 0.005, 'paused currentTime ' + t1 + ' -> ' + p.currentTime);
            });
          }).then(function () {
            p.play();
            p.setPlaybackRate(1.5);
            return p.seekTo(2.0);
          }).then(function () { return sleep(5000); })
            .then(function () {
              var finished = statuses.filter(function (s) { return s.didJustFinish; }).length;
              check('shim trackTransition x1', transitions === 1, 'transitions=' + transitions);
              check('shim didJustFinish x1', finished === 1, 'finished=' + finished);
              check('shim status shape', statuses.length > 5 && statuses.every(function (s) { return typeof s.currentTime === 'number' && typeof s.playing === 'boolean' && s.id === p.id; }), 'n=' + statuses.length);
              check('shim rate applied', p.playbackRate === 1.5, String(p.playbackRate));
              p.remove();
            }).catch(function (e) { check('shim audio', false, String(e)); });
        }).then(function () {
          // Streaming over HTTP with an auth header whose value holds commas and a semicolon.
          if ('__AUDIO_DIR__'.indexOf('__') === 0 || !window.__resonusAudio) return;
          var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
          var p = window.__resonusAudio.createAudioPlayer(null, { updateInterval: 500 });
          p.volume = 0;
          p.replace({ uri: 'http://127.0.0.1:8767/a.flac', headers: { 'X-Token': 'abc,def; x=1' } });
          p.play();
          return sleep(1800).then(function () {
            check('stream over http with header', p.isLoaded && p.playing && p.duration > 2.8, 'loaded=' + p.isLoaded + ' playing=' + p.playing + ' dur=' + p.duration + ' err=' + p.currentStatus.error);
            p.remove();
          }).catch(function (e) { check('stream http', false, String(e)); });
        }).then(function () {
          // Equalizer and output devices, on the engine itself.
          if ('__AUDIO_DIR__'.indexOf('__') === 0) return;
          var inv = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
          var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
          var gains = [6, 5, 4, 2, 0, 0, 0, -3, -6, -6];
          var bands = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map(function (hz, i) { return [hz, gains[i]]; });
          return inv('audio_devices').then(function (d) {
            check('audio devices listed (auto first)', d.length > 0 && d[0].name === 'auto', JSON.stringify(d.slice(0, 3)));
            return inv('audio_create', { id: 'st-eq' });
          }).then(function () { return inv('audio_set_eq', { bands: bands, enabled: true }); })
            .then(function () { check('eq accepted by running player', true); return inv('audio_set_volume', { id: 'st-eq', volume: 0 }); })
            .then(function () { return inv('audio_load', { id: 'st-eq', uri: 'file://__AUDIO_DIR__/a.flac', headers: {} }); })
            .then(function () { return inv('audio_set_paused', { id: 'st-eq', paused: false }); })
            .then(function () { return sleep(1500); })
            .then(function () { return inv('audio_set_eq', { bands: bands, enabled: false }); })
            .then(function () { check('eq off accepted', true); return inv('audio_remove', { id: 'st-eq' }); })
            .catch(function (e) { check('eq', false, String(e)); });
        }).then(function () {
          // The folder walk the library scanner does, and the ranged read it uses for tags.
          var fs = window.__resonusFs, libDir = '__AUDIO_DIR__/../lib';
          if ('__AUDIO_DIR__'.indexOf('__') === 0 || !fs) return;
          var SAF = fs.StorageAccessFramework, root = 'file://' + libDir.replace('/audio/../lib', '/lib');
          return SAF.readDirectoryAsync(root).then(function (top) {
            var names = top.map(function (u) { return decodeURIComponent(u); });
            check('saf list: folder with a dot gets a trailing slash', names.some(function (n) { return /Mr\.Big\/$/.test(n); }) && names.some(function (n) { return /Plain$/.test(n); }), JSON.stringify(names));
            return SAF.readDirectoryAsync(top.filter(function (u) { return /Mr\.Big/.test(u); })[0]);
          }).then(function (inner) {
            check('saf list: walks into the dotted folder', inner.length === 1 && /Album%201$|Album 1$/.test(decodeURIComponent(inner[0])), JSON.stringify(inner));
            return SAF.readDirectoryAsync(root + '/Plain');
          }).then(function (plain) {
            check('saf list: files are plain URIs', plain.every(function (u) { return !/\/$/.test(u); }) && plain.length === 2, JSON.stringify(plain));
            return fs.readAsStringAsync(plain.filter(function (u) { return /two\.flac/.test(u); })[0], { encoding: 'base64', position: 0, length: 4 });
          }).then(function (b64) {
            check('ranged read: first 4 bytes of a FLAC are fLaC', b64 === 'ZkxhQw==', b64);
            return fs.readAsStringAsync(root + '/Plain/two.flac', { encoding: 'base64', position: 1, length: 3 });
          }).then(function (b64) {
            check('ranged read: from an offset', b64 === 'TGFD', b64);
          }).catch(function (e) { check('saf', false, String(e)); });
        }).then(function () {
          // The app's own library scanner on tagged files, and the images it makes.
          var local = window.__resonusLocal;
          if ('__AUDIO_DIR__'.indexOf('__') === 0 || !local) return;
          var dir = 'file://' + '__AUDIO_DIR__'.replace(/\/audio$/, '/music');
          return local().loadFolderSongs([dir]).then(function (songs) {
            var by = {}; songs.forEach(function (s) { by[s.title] = s; });
            check('scan finds all 3 songs', songs.length === 3, 'n=' + songs.length + ' ' + JSON.stringify(songs.map(function (s) { return s.title; })));
            var a = by['First Song'], b = by['Big Hit'];
            check('flac tags read', !!a && a.artist === 'Artist One' && a.album === 'Album A' && a.track === 1, JSON.stringify(a && { t: a.title, ar: a.artist, al: a.album, tr: a.track, y: a.year }));
            check('mp3 tags read (dotted folder)', !!b && b.artist === 'Mr.Big' && b.album === 'Album B', JSON.stringify(b && { t: b.title, ar: b.artist, al: b.album }));
            window.__scanSongs = songs;
            var cover = songs.map(function (s) { return local().localCoverUrl(s.coverArt); }).filter(Boolean);
            check('covers registered', cover.length >= 2, JSON.stringify(cover));
            window.__scanCover = cover[0];
          }).catch(function (e) { check('scan', false, String(e && e.stack || e)); });
        }).then(function () {
          // "Scan the whole phone", which on desktop is the Music folder.
          var local = window.__resonusLocal;
          if ('__AUDIO_DIR__'.indexOf('__') === 0 || !local) return;
          window.__RESONUS__.musicDir = '__AUDIO_DIR__'.replace(/\/audio$/, '/music');
          return local().loadDeviceSongs().then(function (songs) {
            check('device scan reads the Music folder', songs.length === 3 && songs.some(function (s) { return s.artist === 'Mr.Big'; }), 'n=' + songs.length + ' ' + JSON.stringify(songs.map(function (s) { return [s.title, s.artist]; })));
          }).catch(function (e) { check('device scan', false, String(e && e.stack || e)); });
        }).then(function () {
          // A file:// image loads through the bridge.
          var src = window.__scanCover;
          if (!src) return;
          return new Promise(function (resolve) {
            var img = document.createElement('img');
            img.onload = function () { check('file:// cover loads in the page', img.naturalWidth > 0, 'w=' + img.naturalWidth); resolve(); };
            img.onerror = function () { check('file:// cover loads in the page', false, 'error for ' + src); resolve(); };
            img.setAttribute('src', src);
            setTimeout(resolve, 4000);
          });
        }).then(function () {
          // MPRIS: metadata out, commands in. An outside script (mpris-check.sh) reads and drives the bus meanwhile.
          if ('__AUDIO_DIR__'.indexOf('__') === 0 || !window.__resonusAudio || !window.__RESONUS_MPRIS__) return;
          var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
          var I = window.__TAURI_INTERNALS__, got = [];
          var cb = I.transformCallback(function (e) { got.push(e.payload.cmd); });
          var p = window.__resonusAudio.createAudioPlayer(null, { updateInterval: 500 });
          p.volume = 0;
          p.replace({ uri: 'file://__AUDIO_DIR__/a.flac', headers: {} });
          p.setActiveForLockScreen(true, { title: 'Test Title', artist: 'Test Artist', albumTitle: 'Test Album' });
          p.play();
          return I.invoke('plugin:event|listen', { event: 'media-command', target: { kind: 'Any' }, handler: cb })
            .then(function () { return sleep(7000); })
            .then(function () {
              check('mpris commands reach the page', got.indexOf('toggle') >= 0 && got.indexOf('next') >= 0, JSON.stringify(got));
              p.remove();
            }).catch(function (e) { check('mpris', false, String(e)); });
        }).then(function () {
          // Cross-origin without CORS headers: must work through the HTTP plugin.
          return fetch('https://example.com/').then(function (r) { return r.text().then(function (t) {
            check('fetch https (no CORS)', r.status === 200 && t.indexOf('Example Domain') >= 0, 'status ' + r.status);
          }); }).catch(function (e) { check('fetch https (no CORS)', false, String(e)); });
        }).then(function () {
          return fetch('http://127.0.0.1:8766/ping', { headers: { 'x-test': '1' } }).then(function (r) { return r.text().then(function (t) {
            check('fetch http lan-style + header', r.status === 200 && t.indexOf('pong') >= 0, 'status ' + r.status + ' ' + t.slice(0, 40));
          }); }).catch(function (e) { check('fetch http lan-style', false, String(e)); });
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
