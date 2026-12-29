(function () {
  "use strict";

  var API = {
    search: function (q) { return "/api/search?q=" + encodeURIComponent(q); },
    play: function (url) { return "/api/play?url=" + encodeURIComponent(url); }
  };

  var QUICK = ["电影", "电视剧", "动漫", "综艺", "哪吒", "流浪地球", "斗罗大陆", "狂飙", "庆余年", "三体"];
  var THEME_KEY = "yss-theme";

  var state = {
    results: [],
    byId: {},
    query: "",
    loading: false,
    detailId: null,
    playId: null,
    playEp: 0,
    hls: null,
    video: null
  };

  var el = {};

  function $(id) { return document.getElementById(id); }
  function each(list, fn) {
    if (!list) return;
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function hasClass(node, name) {
    return (" " + (node.className || "") + " ").indexOf(" " + name + " ") >= 0;
  }
  function addClass(node, name) {
    if (!hasClass(node, name)) node.className = (node.className ? node.className + " " : "") + name;
  }
  function removeClass(node, name) {
    node.className = (" " + (node.className || "") + " ").replace(" " + name + " ", " ").replace(/^\s+|\s+$/g, "");
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function posterUrl(p) {
    if (!p) return "";
    if (p.indexOf("//") === 0) return "https:" + p;
    return p;
  }
  function epLabel(i, total) {
    if (total === 1) return "正片";
    return "第" + (i + 1) + "集";
  }

  // ---------- Status line ----------
  var statusTimer = null;
  function setStatus(type, text, withSpinner) {
    var box = $("searchStatus");
    if (!box) return;
    if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
    box.className = "query-status show" +
      (type === "success" ? " success" : (type === "error" ? " error" : ""));
    if (withSpinner) {
      var dots = 0;
      var render = function () {
        var d = "";
        for (var i = 0; i < dots; i++) d += "…";
        box.innerHTML = '<span class="query-spinner"></span>' + esc(text) + d;
      };
      render();
      statusTimer = setInterval(function () { dots = (dots + 1) % 3; render(); }, 500);
    } else {
      box.innerHTML = esc(text);
    }
  }
  function setSearchBusy(busy) {
    var btn = $("searchBtn");
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy ? "搜索中" : "搜索";
    }
    each(document.querySelectorAll(".tag"), function (b) { b.disabled = busy; });
  }

  // ---------- Router ----------
  function route() {
    var hash = location.hash.replace(/^#\/?/, "");
    var parts = hash ? hash.split("/") : [];
    closeDetail();
    closePlayer();
    if (parts[0] === "detail" && parts[1]) {
      openDetail(parts[1], parts[2] ? parseInt(parts[2], 10) : null);
    } else if (parts[0] === "play" && parts[1]) {
      var ep = parts[2] ? parseInt(parts[2], 10) : 0;
      openPlayer(parts[1], ep);
    } else {
      renderHome();
    }
    window.scrollTo(0, 0);
  }

  // ---------- Home / Search ----------
  function renderHome() {
    var view = $("view-home");
    var html = "";
    html += '<div class="hero"><div class="hero-content">';
    html += '<h1>海量影视 <span>一搜即看</span></h1>';
    html += '<p>聚合多源影视资源，支持高清 m3u8 在线播放，自动去广告。搜索你喜欢的电影、电视剧、动漫与综艺。</p>';
    html += "</div></div>";

    html += '<div class="section-head"><h2 class="section-title">快捷搜索</h2></div>';
    html += '<div class="tags">';
    each(QUICK, function (t) {
      html += '<button class="tag" data-q="' + esc(t) + '"' + (state.loading ? " disabled" : "") + '>' + esc(t) + "</button>";
    });
    html += "</div>";

    html += '<div class="section-head"><h2 class="section-title" id="resultHead">' +
      (state.query ? "搜索结果" : "热门推荐") +
      '</h2><span class="section-sub" id="resultSub"></span></div>';
    html += '<div id="resultArea"></div>';

    view.innerHTML = html;

    each(view.querySelectorAll(".tag"), function (b) {
      b.addEventListener("click", function () {
        var q = b.getAttribute("data-q");
        $("searchInput").value = q;
        doSearch(q);
      });
    });

    if (state.results.length || state.loading) {
      renderResults();
    } else {
      var head = $("resultHead");
      var sub = $("resultSub");
      if (head) head.textContent = "开始探索";
      if (sub) sub.textContent = "";
      $("resultArea").innerHTML = welcomeState();
    }
  }

  function renderResults() {
    var area = $("resultArea");
    if (!area) return;
    var sub = $("resultSub");
    var head = $("resultHead");
    if (sub) sub.textContent = state.query ? ("关键词: " + state.query) : "";
    if (head) head.textContent = state.query ? "搜索结果" : "热门推荐";

    if (state.loading) {
      area.innerHTML = skeletonGrid();
      return;
    }
    if (!state.results.length) {
      area.innerHTML = emptyState("没有找到相关影视", "试试其他关键词，或点击上方快捷标签");
      return;
    }
    area.innerHTML = '<div class="grid" id="grid"></div>';
    var grid = $("grid");
    var frag = "";
    each(state.results, function (it) { frag += cardHtml(it); });
    grid.innerHTML = frag;
    each(grid.querySelectorAll(".card"), function (c) {
      c.addEventListener("click", function () {
        var id = c.getAttribute("data-id");
        location.hash = "#/detail/" + id;
      });
    });
    lazyImages();
  }

  function cardHtml(it) {
    var year = it.year ? esc(it.year) : "";
    var type = it.type_name ? esc(it.type_name) : "";
    var epCount = (it.episodes && it.episodes.length) || 0;
    var badge = epCount > 1 ? (epCount + "集") : "电影";
    var p = posterUrl(it.poster);
    var img = p
      ? '<img data-src="' + esc(p) + '" alt="' + esc(it.title) + '" onerror="this.style.display=\'none\'" />'
      : "";
    return (
      '<button class="card" data-id="' + esc(it.id) + '">' +
      '<div class="poster">' +
      '<span class="badge">' + esc(badge) + "</span>" +
      (year ? '<span class="badge year">' + year + "</span>" : "") +
      img +
      '<div class="poster-play"><svg viewBox="0 0 24 24" width="46" height="46"><circle cx="12" cy="12" r="12" fill="rgba(0,0,0,.5)"/><path d="M10 8l6 4-6 4z" fill="#fff"/></svg></div>' +
      "</div>" +
      '<p class="card-title">' + esc(it.title) + "</p>" +
      '<div class="card-meta">' +
      (type ? "<span>" + type + "</span><span class='dot'></span>" : "") +
      "<span>" + (year || "—") + "</span>" +
      "</div>" +
      "</button>"
    );
  }

  function skeletonGrid() {
    var html = '<div class="grid">';
    for (var i = 0; i < 18; i++) {
      html += '<div class="card skeleton-card">' +
        '<div class="poster"></div>' +
        '<div class="skel skel-line" style="width:80%"></div>' +
        '<div class="skel skel-line" style="width:50%"></div>' +
        "</div>";
    }
    html += "</div>";
    return html;
  }

  function emptyState(title, sub) {
    return (
      '<div class="state">' +
      '<svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.4">' +
      '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      "<h3>" + esc(title) + "</h3><p>" + esc(sub) + "</p></div>"
    );
  }

  function welcomeState() {
    return (
      '<div class="state welcome-state">' +
      '<svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="#4f7cff" stroke-width="1.5">' +
      '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      "<h3>搜索你想看的影视</h3>" +
      "<p>在上方搜索框输入片名，或点击快捷标签开始</p>" +
      "</div>"
    );
  }

  function loadingState(txt) {
    return '<div class="state"><div class="spinner"></div><p>' + esc(txt || "加载中…") + "</p></div>";
  }

  // ---------- Search (XHR, 防重复) ----------
  function doSearch(q) {
    q = (q || "").replace(/^\s+|\s+$/g, "");
    if (!q) {
      setStatus("error", "请输入片名再搜索");
      return;
    }
    if (state.loading) return;
    state.query = q;
    state.loading = true;
    if ($("searchInput").value !== q) $("searchInput").value = q;
    if (!$("resultArea")) renderHome();
    setSearchBusy(true);
    setStatus("", "正在搜索「" + q + "」", true);
    renderResults();

    var started = new Date().getTime();
    var done = false;
    function finish() {
      if (done) return true;
      done = true;
      state.loading = false;
      setSearchBusy(false);
      return false;
    }
    function fail(msg) {
      if (finish()) return;
      state.results = [];
      state.byId = {};
      renderResults();
      var area = $("resultArea");
      if (area) area.innerHTML = emptyState("加载失败", msg);
      setStatus("error", "搜索失败：" + msg);
    }

    var xhr = new XMLHttpRequest();
    xhr.open("GET", API.search(q), true);
    xhr.timeout = 30000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status < 200 || xhr.status >= 300) {
        fail("接口返回 HTTP " + xhr.status + "，请稍后重试");
        return;
      }
      var data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch (e) {
        fail("接口返回数据异常，请稍后重试");
        return;
      }
      if (finish()) return;
      state.results = (data && data.results) || [];
      state.byId = {};
      each(state.results, function (it) { state.byId[it.id] = it; });
      renderResults();
      var secs = ((new Date().getTime() - started) / 1000).toFixed(1);
      if (data && data.error && !state.results.length) {
        setStatus("error", "搜索失败：" + data.error);
      } else if (state.results.length) {
        setStatus("success", "搜索成功 · 共 " + state.results.length + " 条 · 用时 " + secs + " 秒");
      } else {
        setStatus("error", "没有找到「" + q + "」，换个关键词试试 · 用时 " + secs + " 秒");
      }
    };
    xhr.ontimeout = function () { fail("请求超时（30 秒），网络可能较慢，请重试"); };
    xhr.onerror = function () { fail("网络异常或跨域被拦，请检查网络后重试"); };
    try {
      xhr.send();
    } catch (e) {
      fail("请求发送失败，请稍后重试");
    }
  }

  // ---------- Detail ----------
  function openDetail(id, autoEp) {
    var item = state.byId[id];
    var modal = $("detailModal");
    if (!item) {
      addClass(modal, "open");
      modal.setAttribute("aria-hidden", "false");
      document.body.style.overflow = "hidden";
      $("detailBody").innerHTML = loadingState("加载详情…");
      setTimeout(function () {
        $("detailBody").innerHTML = emptyState("未找到该影视", "请返回首页重新搜索");
      }, 600);
      return;
    }
    state.detailId = id;
    document.body.style.overflow = "hidden";
    var epCount = (item.episodes && item.episodes.length) || 0;
    var classes = item.class ? String(item.class).split(/[,，]/) : [];
    var type = item.type_name ? String(item.type_name).split(/[,，]/) : [];

    var html = '<div class="detail-head">';
    html += '<div class="detail-poster">' +
      (item.poster ? '<img src="' + esc(posterUrl(item.poster)) + '" alt="' + esc(item.title) + '" onerror="this.style.display=\'none\'"/>' : "") +
      "</div>";
    html += '<div class="detail-info">';
    html += "<h2 id='detailTitle'>" + esc(item.title) + "</h2>";
    html += '<div class="detail-meta">';
    if (item.year) html += '<span class="chip accent">' + esc(item.year) + "</span>";
    each(type, function (t) { if (t) html += '<span class="chip">' + esc(t) + "</span>"; });
    each(classes, function (c) { if (c) html += '<span class="chip">' + esc(c) + "</span>"; });
    if (item.source_name) html += '<span class="chip gold">源: ' + esc(item.source_name) + "</span>";
    html += "</div>";
    if (item.desc) html += '<p class="detail-desc">' + esc(item.desc) + "</p>";
    html += '<div class="detail-actions">';
    if (epCount > 0) {
      html += '<button class="btn-primary" id="detailPlay">' +
        '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M8 5v14l11-7z"/></svg> 立即播放</button>';
    }
    html += '<button class="btn-ghost" data-close>关闭</button>';
    html += "</div></div></div>";

    if (epCount > 1) {
      html += '<div class="detail-eps"><h3>选集 (' + epCount + ")</h3><div class='eps-grid'>";
      for (var i = 0; i < epCount; i++) {
        html += '<button class="ep-btn" data-ep="' + i + '">' + (i + 1) + "</button>";
      }
      html += "</div></div>";
    }
    $("detailBody").innerHTML = html;
    addClass(modal, "open");
    modal.setAttribute("aria-hidden", "false");

    if ($("detailPlay")) {
      $("detailPlay").addEventListener("click", function () {
        location.hash = "#/play/" + id + "/0";
      });
    }
    each($("detailBody").querySelectorAll(".ep-btn"), function (b) {
      b.addEventListener("click", function () {
        var ep = parseInt(b.getAttribute("data-ep"), 10);
        location.hash = "#/play/" + id + "/" + ep;
      });
    });
    each($("detailBody").querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", closeDetailAndHome);
    });

    if (autoEp != null) {
      setTimeout(function () { location.hash = "#/play/" + id + "/" + autoEp; }, 120);
    }
  }

  function closeDetail() {
    var modal = $("detailModal");
    if (hasClass(modal, "open")) {
      removeClass(modal, "open");
      modal.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
    }
  }
  function closeDetailAndHome() {
    closeDetail();
    if (location.hash.indexOf("#/detail") === 0 || location.hash.indexOf("#/play") === 0) {
      location.hash = "#/";
    }
  }

  // ---------- Player ----------
  function openPlayer(id, ep) {
    var item = state.byId[id];
    var view = $("playerView");
    if (!item) {
      addClass(view, "open");
      view.setAttribute("aria-hidden", "false");
      document.body.style.overflow = "hidden";
      $("playerTitle").textContent = "未找到内容";
      $("playerEps").innerHTML = "";
      $("playerLoading").style.display = "none";
      showPlayerError();
      return;
    }
    state.playId = id;
    state.playEp = ep;
    closeDetail();
    document.body.style.overflow = "hidden";
    addClass(view, "open");
    view.setAttribute("aria-hidden", "false");

    var epCount = (item.episodes && item.episodes.length) || 0;
    if (ep < 0 || ep >= epCount) ep = 0;
    state.playEp = ep;
    $("playerTitle").textContent = item.title + " · " + epLabel(ep, epCount);

    var epsHtml = "";
    if (epCount > 1) {
      for (var i = 0; i < epCount; i++) {
        epsHtml += '<button class="ep-btn' + (i === ep ? " active" : "") + '" data-ep="' + i + '">' + (i + 1) + "</button>";
      }
    }
    $("playerEps").innerHTML = epsHtml;
    each($("playerEps").querySelectorAll(".ep-btn"), function (b) {
      b.addEventListener("click", function () {
        var next = parseInt(b.getAttribute("data-ep"), 10);
        if (next !== state.playEp) {
          location.hash = "#/play/" + id + "/" + next;
        }
      });
    });

    var src = item.episodes[ep];
    if (!src) { showPlayerError(); return; }
    startPlay(API.play(src));
  }

  function startPlay(src) {
    var video = $("video");
    var loading = $("playerLoading");
    var error = $("playerError");
    loading.style.display = "flex";
    removeClass(error, "show");
    video.pause();

    if (state.hls) { state.hls.destroy(); state.hls = null; }
    state.video = video;

    var ready = function () {
      loading.style.display = "none";
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    };
    var failed = function () {
      loading.style.display = "none";
      showPlayerError();
    };

    if (window.Hls && Hls.isSupported()) {
      var hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 30
      });
      state.hls = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, ready);
      hls.on(Hls.Events.ERROR, function (_e, data) {
        if (data.fatal) failed();
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      var settled = false;
      video.addEventListener("loadedmetadata", function () {
        if (!settled) { settled = true; ready(); }
      });
      video.addEventListener("error", function () {
        if (!settled) { settled = true; failed(); }
      });
      video.src = src;
    } else {
      failed();
    }
  }

  function showPlayerError() {
    addClass($("playerError"), "show");
  }

  function closePlayer() {
    var view = $("playerView");
    if (hasClass(view, "open")) {
      removeClass(view, "open");
      view.setAttribute("aria-hidden", "true");
      document.body.style.overflow = "";
      var video = $("video");
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
      if (state.hls) { state.hls.destroy(); state.hls = null; }
      $("playerLoading").style.display = "flex";
      removeClass($("playerError"), "show");
    }
  }

  // ---------- Lazy images ----------
  var io = null;
  function lazyImages() {
    var imgs = document.querySelectorAll("img[data-src]");
    if (!("IntersectionObserver" in window)) {
      each(imgs, revealImg);
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        each(entries, function (en) {
          if (en.isIntersecting) { revealImg(en.target); io.unobserve(en.target); }
        });
      }, { rootMargin: "200px" });
    }
    each(imgs, function (img) {
      if (!img.getAttribute("data-loaded")) io.observe(img);
    });
  }
  function revealImg(img) {
    var src = img.getAttribute("data-src");
    if (src) { img.src = src; img.setAttribute("data-loaded", "1"); }
  }

  // ---------- Theme ----------
  function isLightTheme() { return hasClass(document.body, "light"); }
  function applyTheme(light) {
    if (light) addClass(document.body, "light");
    else removeClass(document.body, "light");
    try { localStorage.setItem(THEME_KEY, light ? "light" : "dark"); } catch (e) {}
  }
  function setupTheme() {
    var btn = $("themeToggle");
    if (!btn) return;
    btn.addEventListener("click", function () { applyTheme(!isLightTheme()); });
  }

  // ---------- Init ----------
  function init() {
    el.searchForm = $("searchForm");
    el.searchInput = $("searchInput");

    setupTheme();

    el.searchForm.addEventListener("submit", function (e) {
      if (e.preventDefault) e.preventDefault();
      var q = el.searchInput.value.replace(/^\s+|\s+$/g, "");
      if (!q) {
        setStatus("error", "请输入片名再搜索");
        return;
      }
      if (location.hash !== "#/" && location.hash !== "") {
        location.hash = "#/";
        setTimeout(function () { doSearch(q); }, 50);
      } else {
        doSearch(q);
      }
    });

    each($("detailModal").querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", closeDetailAndHome);
    });

    $("playerBack").addEventListener("click", function () {
      if (state.detailId && state.byId[state.detailId]) {
        location.hash = "#/detail/" + state.detailId;
      } else {
        location.hash = "#/";
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.keyCode === 27) {
        if (hasClass($("playerView"), "open")) {
          closePlayer();
          history.back();
        } else if (hasClass($("detailModal"), "open")) {
          closeDetailAndHome();
        }
      }
    });

    window.addEventListener("hashchange", route);
    route();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
