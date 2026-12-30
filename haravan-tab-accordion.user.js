// ==UserScript==
// @name         Haravan - Thu gọn bảng #tab: trong trình soạn thảo
// @namespace    https://haravan.com/
// @version      2.7.6
// @description  Gập bảng #tab: cho dễ sửa, thêm nhanh tab / blockslide, tự xếp ảnh blockslide thành 1 hàng ngang, định dạng tiêu đề xanh và dọn định dạng rác.
// @author       Antigravity
// @match        *://*.myharavan.com/*
// @match        *://*.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-tab-accordion.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-tab-accordion.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ==HRV-LOI v2== Khối lõi dùng chung của các script Haravan. KHÔNG sửa tay ở đây:
  // sửa file loi/hrv-loi.js rồi chạy `node cong-cu/dong-bo-loi.js` để chép vào mọi script (test V5 tự kiểm).
  const HRV = (() => {
    const html = document.documentElement;
    const LOCK = 'data-hrv-busy'; // cờ chung giữa các script (Q-17): tên script đang thao tác hộ trên Haravan
    // Selector của Haravan mà từ 2 tool trở lên dùng (Q-20d). Mỗi cái một chuỗi đã đo, KHÔNG thêm selector dự phòng (Q-14, Q-21):
    // Haravan đổi giao diện thì tool phải dừng / báo, không được bấm hay ghi nhầm chỗ.
    const SEL = {
      PRODUCT: '.ui-product-photo',                // khung Hình ảnh sản phẩm (H-7)
      ITEM: '.sortable-item',                      // một ô ảnh (H-9)
      PHOTO_BOX: '.ui-product-photo-box',          // khung ảnh trong ô, nơi vẽ dấu chọn (H-9)
      OVERLAY: '.product-photo-hover-overlay',     // lớp phủ 3 nút trên ô ảnh, ẩn lúc chọn (H-9)
      ACTION: '.photo-overlay-actions__link',      // 3 nút trên ô ảnh theo thứ tự: xem, ALT, thùng rác (H-9)
      HEAD: '.ui-information-head',                // phần tiêu đề của khung (H-9)
      DIALOG: '.omni-modal .modal',                // hộp thoại của Haravan (H-9, H-13)
      DIALOG_TITLE_EL: '.modal-title',             // tiêu đề trong hộp (H-9, H-13)
      NAME: '.title-header',                       // tên sản phẩm ở đầu trang (H-10)
      EDITOR_WRAP: '#editorWrapperIframe',         // khung bọc trình soạn thảo mô tả; #cke_editorN nằm trong (H-14)
    };
    // Ghi Console có tiền tố tên script: ghi('Haravan Upload').warn('...').
    // errorOnce: mỗi nội dung lỗi chỉ ghi 1 lần (cho code chạy lặp mỗi nhịp, để không làm đầy Console).
    const ghi = (ten) => {
      const daGhi = new Set();
      const error = (...a) => console.error(`[${ten}]`, ...a);
      return {
        warn: (...a) => console.warn(`[${ten}]`, ...a),
        error,
        errorOnce(e) {
          const k = String((e && e.message) || e);
          if (daGhi.has(k) || daGhi.size >= 20) return;
          daGhi.add(k);
          error(e);
        },
      };
    };
    // Trả về hàm kiểm: gọi trong vòng quét của script, trả true đúng 1 lần mỗi khi địa chỉ trang (pathname) đổi.
    // Admin Haravan chuyển trang không tải lại, nên script phải tự nhận ra.
    const theoDoiTrang = () => {
      let trang = location.pathname;
      return () => {
        if (location.pathname === trang) return false;
        trang = location.pathname;
        return true;
      };
    };
    // Cờ chung: khoa(ten) chỉ đặt khi chưa ai giữ (trả true nếu vừa đặt); moKhoa(ten) chỉ gỡ cờ của chính ten.
    const khoa = (ten) => {
      if (html.hasAttribute(LOCK)) return false;
      html.setAttribute(LOCK, ten);
      return true;
    };
    const moKhoa = (ten) => { if (html.getAttribute(LOCK) === ten) html.removeAttribute(LOCK); };
    return {
      SEL, ghi, theoDoiTrang, khoa, moKhoa,
      // Chỉ chạy 1 bản trên mỗi trang (phòng khi lỡ cài script 2 lần trong Tampermonkey).
      // Trả false nếu đã có bản khác đang chạy; ngược lại ghi số phiên bản lên <html> và trả true.
      chayMotBan(attr, ten, version) {
        if (html.hasAttribute(attr)) {
          console.warn(`[${ten}] Script đang chạy 2 bản. Hãy tắt bớt 1 bản trong Tampermonkey.`);
          return false;
        }
        html.setAttribute(attr, version);
        return true;
      },
      // Nhận diện trang admin theo đường dẫn: /admin/… (cũ) hoặc /store/<shop>/… (admin.haravan.com, H-18)
      trang: {
        // Mã sản phẩm (chuỗi số) nếu là trang sửa một sản phẩm đã lưu; '' nếu không phải (danh sách, trang Thêm sản phẩm, nhóm sản phẩm…)
        sanPham: (path = location.pathname) => (/^\/(?:admin|store\/[^/]+)\/products\/(\d+)\/?$/.exec(path) || [])[1] || '',
        // true nếu là trang Danh sách sản phẩm (H-16)
        danhSach: (path = location.pathname) => /^\/(?:admin|store\/[^/]+)\/products\/?$/.test(path),
      },
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      // Gọi fn mỗi `step` ms (mặc định 100) tới khi nó trả giá trị "có", tối đa ms. Đếm theo đồng hồ, không theo số vòng (Q-18).
      // step ngắn chỉ để nhận ra sớm hơn thứ hiện nhanh trên trang (hộp thoại mở); không dùng để rút ngắn các mốc chờ Haravan (Q-13, Q-21).
      async until(fn, ms, step = 100) {
        for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, step))) {
          const v = fn();
          if (v) return v;
        }
        return fn();
      },
      // dangKhoa() = tên script đang giữ cờ chung ('' nếu không ai giữ)
      dangKhoa: () => html.getAttribute(LOCK) || '',
      // Giữ cờ chung trong lúc fn chạy (fn bắt đầu ngay, không chờ nhịp sau) và luôn gỡ khi fn xong hoặc lỗi.
      // Trả false và KHÔNG chạy fn nếu đã có script giữ cờ; trả true khi fn chạy xong; fn lỗi thì ném tiếp lỗi đó.
      async voiKhoa(ten, fn) {
        if (!khoa(ten)) return false;
        try { await fn(); return true; } finally { moKhoa(ten); }
      },
      // Nhịp vẽ của tool: gọi paint ngay bây giờ, ngay khi chuyển trang, ngay khi tab hiện lại, và đều đặn mỗi `ms` để dự phòng
      // (Haravan vẽ lại không báo trước). paint lỗi thì nhịp vẫn chạy tiếp, mỗi lỗi ghi Console 1 lần.
      // Tab đang ẩn thì nghỉ, trừ khi dangChay() báo tool đang chạy tác vụ.
      nhip(paint, { ms = 500, log = ghi('Haravan'), dangChay = () => false } = {}) {
        const ve = () => { try { paint(); } catch (e) { log.errorOnce(e); } };
        const nhipDap = () => { if (!document.hidden || dangChay()) ve(); };
        let url = location.href, hen = 0;
        const xemUrl = () => {
          if (location.href === url) return;
          url = location.href;
          // chờ Haravan chạy xong đoạn code chuyển trang; nhiều lần đổi liền nhau thì vẽ 1 lần
          if (!hen) hen = setTimeout(() => { hen = 0; nhipDap(); }, 0);
        };
        if (window.navigation && window.navigation.addEventListener) window.navigation.addEventListener('currententrychange', xemUrl);
        else { // trình duyệt chưa có Navigation API; không sửa history.pushState của trang
          window.addEventListener('popstate', xemUrl);
          setInterval(xemUrl, 200);
        }
        document.addEventListener('visibilitychange', () => { if (!document.hidden) nhipDap(); });
        setInterval(nhipDap, ms);
        ve();
      },
      // Tự khám selector: trả về hàm để gọi trong nhịp vẽ. Đang ở trang phù hợp (trang() đúng) mà quá `ms` vẫn có chỗ chưa hiện lần nào
      // thì ghi Console 1 lần mỗi lần vào trang, để tool không "mất nút im lặng" khi Haravan đổi giao diện. Chỉ đọc, không tìm chỗ thay thế.
      // can: { 'tên dễ hiểu': 'selector' }. Thời gian cộng dồn theo từng nhịp (tối đa 2 giây / nhịp) nên không tính lúc tab ẩn.
      kham({ log, trang, can, ms = 10000 }) {
        const doiTrang = theoDoiTrang();
        let thieu = Object.keys(can), cho = 0, truoc = Date.now(), daBao = false;
        return () => {
          const now = Date.now(), qua = Math.min(Math.max(now - truoc, 0), 2000);
          truoc = now;
          if (doiTrang()) { thieu = Object.keys(can); cho = 0; daBao = false; return; } // nhịp này trang cũ có thể còn trên màn hình: chưa xét
          if (daBao || !thieu.length || !trang()) return;
          cho += qua;
          thieu = thieu.filter((k) => !document.querySelector(can[k]));
          if (!thieu.length || cho < ms) return;
          daBao = true;
          log.warn(`Đã chờ ${Math.round(ms / 1000)} giây mà không thấy: ${thieu.map((k) => `${k} (${can[k]})`).join('; ')}. ` +
            'Nút hoặc chức năng của script ở đó sẽ không có. Tải lại trang; nếu vẫn vậy thì có thể Haravan đã đổi giao diện, báo người phụ trách script.');
        };
      },
      // CKEditor của khung mô tả, null nếu chưa có. Không tìm theo tên 'editor1': Haravan chuyển trang không tải lại, sang sản phẩm
      // thứ 2 thì instance là editor2, editor3… (đo 16/12/2026, H-14). Tìm instance có khung nằm trong EDITOR_WRAP.
      editorMoTa() {
        const khung = document.querySelector(SEL.EDITOR_WRAP), all = window.CKEDITOR && window.CKEDITOR.instances;
        if (!khung || !all) return null;
        return Object.values(all).find((e) => e && e.container && e.container.$ && khung.contains(e.container.$)) || null;
      },
      // Gán giá trị cho ô nhập (input / textarea) của Haravan qua setter gốc rồi phát input, để Haravan nhận (H-13, H-17)
      ganGiaTri(el, val) {
        const P = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(P, 'value').set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      },
    };
  })();
  // ==/HRV-LOI==

  // Chỉ chạy 1 bản trên mỗi trang (phòng khi lỡ cài script 2 lần trong Tampermonkey)
  const VERSION = '2.7.6'; // Phải trùng @version ở trên (Q-8; test V1 tự kiểm)
  const RUNNING = 'data-hrv-tab-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Tab', VERSION)) return;
  const log = HRV.ghi('Haravan Tab');

  // Nguyên tắc: việc gập / mở tab chỉ là CSS đặt trong <head> của khung soạn thảo
  // (trình soạn thảo chỉ lưu <body>), nên không để lại dấu vết gì trong HTML lưu đi.
  // Script chỉ sửa nội dung bài viết khi: anh bấm ➕ Thêm tab / ➕ Blockslide,
  // gộp ảnh blockslide thành 1 hàng, và dọn thuộc tính rác của bản cũ v1.x.
  // Thao tác sắp xóa / gõ đè / kéo-thả vào tab đang đóng thì bị chặn 1 lần và tab được mở ra.

  // ===========================================================================
  // GIAO DIỆN TAB: muốn đổi màu hoặc chữ thì chỉ cần sửa ở đây.
  //   TAB      = mọi bảng #tab:        TAB_MO   = tab đang mở
  //   TIEU_DE  = hàng tiêu đề #tab:    TAB_DONG = tab đang đóng
  // ===========================================================================
  const TAB_CSS = `
    TAB      { --mau: #059669; --nut: "▼ Bấm để mở"; outline: 2px solid var(--mau); outline-offset: -1px; }
    TAB_MO   { --mau: #2563eb; --nut: "▲ Thu gọn"; }
    TAB_DONG > * > tr:not(TIEU_DE) { display: none !important; }
    TIEU_DE  { cursor: pointer; }
    TIEU_DE > * { background: var(--mau) !important; padding: 8px 12px !important; }
    TIEU_DE, TIEU_DE * { color: #fff !important; }
    TIEU_DE > :last-child::after {
      content: var(--nut); float: right; font-size: 12px; padding: 1px 10px;
      border-radius: 10px; background: rgba(255, 255, 255, .25);
    }
  `;

  const TAB_REGEX = /#tab:[\s\u200b\ufeff]*([^\s\u200b\ufeff].*)/i; // v2.7.3: tên chỉ có khoảng trắng / &nbsp; / ký tự vô hình (Q-6) thì không phải tab, báo sai cú pháp
  const BLOCKSLIDE_LABEL = '#blockslide5-3-2'; // Nội dung ô đầu của bảng chèn bằng nút "➕ Blockslide"
  const TAB_SUGGESTIONS = ['Thông số', 'Ảnh thực tế', 'Video', 'HDSD', 'Bảo hành']; // Chip gợi ý khi bấm "➕ Thêm tab" (v2.7.0)
  const GREEN_COLOR = '#27ae60';
  const STYLE_ID = 'hrv-tab-style';
  const BAR_CLASS = 'hrv-tab-bar';
  const BAR_STYLE_ID = 'hrv-tab-bar-style';

  const openTables = new WeakSet(); // Bảng nào đang mở (mặc định: đóng)
  const attachedBodies = new WeakSet();
  const watchers = new WeakMap(); // <body> → { tabs, sync }: danh sách tab đã tìm, dùng lại tới khi nội dung đổi (v2.7.4)

  // ---------------------------------------------------------------------------
  // Tìm các bảng #tab: trong khung soạn thảo
  // ---------------------------------------------------------------------------
  // Kết quả được nhớ lại, chỉ tìm lại khi nội dung đổi (v2.7.4). Bộ theo dõi nội dung báo trễ (sau đoạn code đang chạy),
  // nên trước khi dùng lại phải hỏi nó còn thay đổi nào chưa báo không (sync).
  // Nơi gọi chỉ đọc danh sách này, không sửa.
  function findTabs(doc) {
    const watcher = watchers.get(doc.body);
    if (!watcher) return scanTabs(doc);
    watcher.sync();
    return watcher.tabs || (watcher.tabs = scanTabs(doc));
  }

  function scanTabs(doc) {
    const tabs = [];
    doc.body.querySelectorAll('table').forEach(table => {
      // Bỏ qua bảng nằm bên trong một bảng tab khác
      if (tabs.some(t => t.table.contains(table))) return;

      const header = tabHeader(table);
      if (header) {
        const title = header.textContent.match(TAB_REGEX)[1].trim();
        tabs.push({ table, header, title });
      }
    });
    return tabs;
  }

  // Mã nhận diện tab theo tên (thêm số thứ tự nếu trùng tên) để nhớ tab nào đang mở
  function tabKeys(tabs) {
    const seen = {};
    return tabs.map(t => {
      seen[t.title] = (seen[t.title] || 0) + 1;
      return t.title + '#' + seen[t.title];
    });
  }

  // Hàng tiêu đề: một trong 2 hàng đầu (của chính bảng này) có chứa #tab:
  function tabHeader(table) {
    return Array.from(table.rows).slice(0, 2).find(row => TAB_REGEX.test(row.textContent));
  }

  // Tab chưa có nội dung: các hàng bên dưới tiêu đề không có chữ, ảnh hay video
  // (nhớ trên chính mục tab: nội dung đổi thì findTabs trả về các mục mới)
  function isEmptyTab(tab) {
    if (tab.empty === undefined) {
      tab.empty = Array.from(tab.table.rows)
        .filter(row => row !== tab.header)
        .every(row => !row.textContent.trim() && !row.querySelector('img, iframe, video, embed'));
    }
    return tab.empty;
  }

  // Bảng có vẻ muốn làm tab nhưng viết sai cú pháp (vd: "#tab :Thông số", "# tab:", "#tab:" thiếu tên).
  // Bỏ qua bảng đang có con trỏ, để không báo lỗi khi anh đang gõ dở "#tab:".
  function findBrokenTabs(doc, tabs) {
    const caret = caretNode(doc);
    return suspectTabs(doc, tabs).filter(b => !(caret && b.table.contains(caret)));
  }

  // Mọi bảng viết sai cú pháp, kể cả bảng đang có con trỏ. nth: thứ tự trong các bảng ghi cùng một chữ.
  // Nhớ kèm danh sách tab (tabs.suspects) nên cũng chỉ tìm lại khi nội dung đổi.
  function suspectTabs(doc, tabs) {
    if (tabs.suspects) return tabs.suspects;
    const found = [];
    doc.body.querySelectorAll('table').forEach(table => {
      if (tabs.some(t => t.table.contains(table))) return;
      const row = Array.from(table.rows).slice(0, 2).find(r => /#\s*tab\b/i.test(r.textContent));
      if (!row) return;
      const text = row.textContent.trim().slice(0, 30);
      found.push({ table, text, nth: found.filter(b => b.text === text).length });
    });
    return (tabs.suspects = found);
  }

  function caretNode(doc) {
    const sel = doc.getSelection();
    return sel && sel.rangeCount ? sel.anchorNode : null;
  }

  // Tạo đường dẫn CSS chính xác tới phần tử, ví dụ: body > div:nth-child(3) > table:nth-child(1)
  function cssPath(el) {
    const parts = [];
    while (el && el.tagName !== 'BODY') {
      const index = Array.prototype.indexOf.call(el.parentElement.children, el) + 1;
      parts.unshift(`${el.tagName.toLowerCase()}:nth-child(${index})`);
      el = el.parentElement;
    }
    return ['body', ...parts].join(' > ');
  }

  // ---------------------------------------------------------------------------
  // Vẽ giao diện bằng CSS (không đụng vào HTML)
  // ---------------------------------------------------------------------------
  // Thay các từ TAB, TAB_MO... trong TAB_CSS bằng đường dẫn tới đúng bảng.
  // Dùng :where() để mọi selector có độ ưu tiên bằng nhau: rule nào viết sau sẽ thắng.
  function buildCss(tabs) {
    if (!tabs.length) return '';
    const where = list => `:where(${list.map(cssPath).join(', ') || 'hrv-none'})`;
    const selectors = {
      TAB: where(tabs.map(t => t.table)),
      TAB_MO: where(tabs.filter(t => openTables.has(t.table)).map(t => t.table)),
      TAB_DONG: where(tabs.filter(t => !openTables.has(t.table)).map(t => t.table)),
      TIEU_DE: where(tabs.map(t => t.header)),
    };
    return TAB_CSS.replace(/\b(TAB_MO|TAB_DONG|TAB|TIEU_DE)\b/g, name => selectors[name]);
  }

  // styleOnly: chỉ tính lại CSS (không sửa nội dung, không ghi trạng thái, không vẽ thanh công cụ).
  // Dùng ngay khi cấu trúc trang đổi, vì CSS trỏ tới bảng bằng vị trí (nth-child): thêm / xóa một đoạn
  // phía trên là đường dẫn lệch, tab đóng sẽ nháy mở cho tới lần vẽ đầy đủ kế tiếp.
  function render(doc, styleOnly) {
    if (!doc.body || !doc._hrvBar) return;
    // Trạng thái lưu trên thanh công cụ: vẫn còn khi editor tạo lại khung soạn thảo (CKEditor)
    const state = doc._hrvBar._state || (doc._hrvBar._state = {});
    // Toàn bộ nội dung bị thay mới: mở sản phẩm, Haravan nạp lại nội dung, Hoàn tác / Làm lại.
    // Lần vẽ trước khung còn rỗng mà nay có nội dung cũng là nạp mới (editor được tạo rỗng rồi mới nhận bài).
    const replaced = !state.children || (state.children.length
      ? !state.children.some(el => el.parentNode === doc.body)
      : doc.body.children.length > 0);
    const undoing = Date.now() - (state.undoAt || 0) < 1000;

    if (!styleOnly) {
      removeLegacyAttributes(doc); // Dọn cả khi rác quay lại do Hoàn tác (Ctrl+Z) hoặc dán nội dung cũ
      mergeSlideImages(doc, state, replaced, undoing);
    }
    const tabs = findTabs(doc);
    const keys = tabKeys(tabs);

    if (replaced) {
      // Nội dung nạp lại: tab nào trước đó đang mở (cùng tên) thì giữ mở, còn lại gập.
      // v2.7.0 (A.2): nếu Haravan gọi setData lúc đang gõ sửa tiêu đề một tab đang mở thì giữ tab ở vị trí đó mở
      tabs.forEach((t, i) => {
        if ((state.openKeys && state.openKeys.has(keys[i])) ||
            (state.editingHeaderIndex === i && state.wasHeaderOpen)) {
          openTables.add(t.table);
        }
      });
    } else if (state.tables) {
      // Đang soạn: tab mới xuất hiện (gõ "#tab:", dán bảng) thì để mở, không gập ngang khi đang gõ
      tabs.forEach(t => { if (!state.tables.includes(t.table)) openTables.add(t.table); });
    }
    if (!styleOnly) {
      noteEditingHeader(doc, state, tabs);
      state.children = Array.from(doc.body.children);
      state.tables = tabs.map(t => t.table);
      state.openKeys = new Set(keys.filter((k, i) => openTables.has(tabs[i].table)));
    }

    let style = doc.getElementById(STYLE_ID);
    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
      // Nhãn "đồ tạm" của TinyMCE / CKEditor: nếu editor có lưu cả trang (chế độ fullPage) thì vẫn bỏ thẻ này đi
      style.setAttribute('data-mce-bogus', 'all');
      style.setAttribute('data-cke-temp', '1');
      doc.head.appendChild(style);
    }
    const css = buildCss(tabs);
    if (style.textContent !== css) style.textContent = css;

    if (!styleOnly) updateToolbar(doc, tabs);
  }

  // Ghi nhớ tab đang được sửa tên (con trỏ nằm trong hàng tiêu đề)
  function noteEditingHeader(doc, state, tabs) {
    const caret = caretNode(doc);
    const index = caret ? tabs.findIndex(t => t.header.contains(caret)) : -1;
    state.editingHeaderIndex = index;
    state.wasHeaderOpen = index >= 0 && openTables.has(tabs[index].table);
  }

  // Chỉ con trỏ đổi chỗ, nội dung không đổi: cập nhật tab đang sửa tên và cảnh báo sai cú pháp, không vẽ lại CSS (v2.7.4)
  function onCaretMoved(doc) {
    const state = doc._hrvBar && doc._hrvBar._state;
    if (!state) return;
    const tabs = findTabs(doc);
    noteEditingHeader(doc, state, tabs);
    updateToolbar(doc, tabs); // tự bỏ qua khi các nút và cảnh báo không đổi
  }

  // ---------------------------------------------------------------------------
  // Bấm vào thanh tiêu đề để mở / thu gọn
  // ---------------------------------------------------------------------------
  function onMouseDown(e) {
    if (e.button !== 0) return; // chỉ chuột trái; chuột phải (menu) và chuột giữa không gập / mở tab
    const doc = e.target.ownerDocument;
    const tab = findTabs(doc).find(t => t.header.contains(e.target));
    if (!tab) return;

    const isOpen = openTables.has(tab.table);
    // Đang mở: chỉ thu gọn khi bấm vào nút "▲ Thu gọn" ở mép phải (để vẫn sửa được tên tab)
    const onCollapseButton = tab.header.getBoundingClientRect().right - e.clientX < 95;

    if (!isOpen || onCollapseButton) {
      e.preventDefault();
      setOpen(doc, tab.table, !isOpen);
    }
  }

  function setOpen(doc, table, open) {
    if (open) openTables.add(table);
    else openTables.delete(table);
    render(doc);
  }

  // ---------------------------------------------------------------------------
  // Chống xóa nhầm nội dung tab đang đóng
  // ---------------------------------------------------------------------------
  // Nội dung tab đóng chỉ bị ẩn bằng CSS nên vẫn bị xóa / gõ đè được mà anh không thấy
  // (bôi đen qua tab rồi Delete, Ctrl+A, Backspace ở dòng ngay dưới tab, mũi tên vào tiêu đề...).
  // Thao tác nào sắp chạm vào tab đóng thì chặn lần bấm đó và mở tab ra. Bấm lại mới thực hiện.
  function guardKey(doc, e) {
    if (e.isComposing || e.keyCode === 229) return guardComposition(doc);
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    let intent = null;
    if (k === 'Backspace') intent = 'back';
    else if (k === 'Delete') intent = 'forward';
    else if (ctrl) intent = /^[xv]$/i.test(k) ? 'replace' : null; // Ctrl+X cắt, Ctrl+V dán đè
    else if (k === 'Enter' || (k.length === 1 && !e.altKey)) intent = 'replace'; // gõ chữ
    if (intent) guardRange(doc, e, currentRange(doc), intent);
  }

  // Dự phòng cho bộ gõ và lệnh cắt / dán từ menu chuột phải: dùng đúng vùng trình duyệt sắp sửa
  function guardInput(doc, e) {
    if (!e.cancelable) return;
    const target = e.getTargetRanges ? e.getTargetRanges()[0] : null;
    let range = currentRange(doc);
    if (target) {
      range = doc.createRange();
      range.setStart(target.startContainer, target.startOffset);
      range.setEnd(target.endContainer, target.endOffset);
    }
    guardRange(doc, e, range, 'replace');
  }

  // Bộ gõ kiểu composition (Telex có sẵn của Windows 11, macOS...) không cho hủy phím.
  // Thay vào đó: mở tab và thu vùng chọn về đầu, để chữ gõ ra không đè mất tab (chỉ đổi vùng chọn).
  function guardComposition(doc) {
    const range = currentRange(doc);
    if (!range) return;
    const hit = tabsTouched(doc, range, 'replace');
    if (!hit.length) return;
    if (!range.collapsed) doc.getSelection().collapse(range.startContainer, range.startOffset);
    hit.forEach(t => openTables.add(t.table));
    render(doc);
  }

  function guardRange(doc, e, range, intent) {
    if (!range) return;
    const hit = tabsTouched(doc, range, intent);
    if (!hit.length) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // Trình soạn thảo cũng không được xử lý lần bấm này
    hit.forEach(t => openTables.add(t.table));
    render(doc);
  }

  // Kéo vùng đang bôi đen đi chỗ khác = cắt vùng đó. Nếu vùng cắt qua tab đóng thì hủy lần kéo và mở tab.
  function guardDragStart(doc, e) {
    const range = currentRange(doc);
    if (range && !range.collapsed && range.intersectsNode(e.target)) guardRange(doc, e, range, 'replace');
  }

  // Chỗ sắp thả (chữ, ảnh, file) theo vị trí chuột: thả vào tiêu đề của tab đang đóng thì bị chặn
  function dropRange(doc, e) {
    if (doc.caretRangeFromPoint) return doc.caretRangeFromPoint(e.clientX, e.clientY);
    const pos = doc.caretPositionFromPoint ? doc.caretPositionFromPoint(e.clientX, e.clientY) : null;
    if (!pos) return null;
    const range = doc.createRange();
    range.setStart(pos.offsetNode, pos.offset);
    return range;
  }

  function currentRange(doc) {
    const sel = doc.getSelection();
    return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  }

  function tabsTouched(doc, range, intent) {
    const tabs = findTabs(doc);
    if (!tabs.length) return [];
    const closed = tabs.filter(t => !openTables.has(t.table));
    if (!range.collapsed) return closed.filter(t => range.intersectsNode(t.table));
    const inside = closed.filter(t => t.table.contains(range.startContainer));
    if (inside.length || intent === 'replace') return inside;
    const neighbour = edgeNeighbour(doc, range, intent === 'back');
    // Delete ở cuối đoạn ngay trên tab sẽ xóa mất "#tab:" (bảng hết là tab) → chặn cả khi tab đang mở
    return tabs.filter(t => t.table === neighbour && (intent === 'forward' || !openTables.has(t.table)));
  }

  // Con trỏ ở đầu đoạn (Backspace) / cuối đoạn (Delete): trả về phần tử nằm sát đoạn đó,
  // vì trình duyệt sẽ xóa sang phần tử này (vd: xóa chữ trong tiêu đề tab nằm ngay trên).
  function edgeNeighbour(doc, range, backward) {
    let node = range.startContainer;
    if (node === doc.body) {
      // Con trỏ ở cấp body: vị trí đếm theo mọi nút con (kể cả nút chữ), nên đi từ nút đó tới phần tử kề theo hướng xóa
      let near = doc.body.childNodes[range.startOffset - (backward ? 1 : 0)] || null;
      while (near && near.nodeType !== Node.ELEMENT_NODE) {
        // Còn chữ chen giữa thì trình duyệt xóa chữ đó trước, chưa chạm tới phần tử kề
        if (near.nodeType === Node.TEXT_NODE && near.data.replace(INVISIBLE, '').trim()) return null;
        near = backward ? near.previousSibling : near.nextSibling;
      }
      return near;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    let block = node.closest('p, h1, h2, h3, h4, h5, h6, li, div, blockquote, pre');
    if (!block || !doc.body.contains(block)) return null;

    const rest = doc.createRange();
    rest.selectNodeContents(block);
    if (backward) rest.setEnd(range.startContainer, range.startOffset);
    else rest.setStart(range.startContainer, range.startOffset);
    if (rest.toString().replace(INVISIBLE, '').trim() || rest.cloneContents().querySelector('img, iframe, video, table')) return null;

    const sibling = el => (backward ? el.previousElementSibling : el.nextElementSibling);
    while (!sibling(block) && block.parentElement !== doc.body && !/^T[DH]$/.test(block.parentElement.tagName)) {
      block = block.parentElement;
    }
    return sibling(block);
  }

  // Dọn thuộc tính rác do phiên bản cũ (v1.x) để lại trong bài viết
  function removeLegacyAttributes(doc) {
    doc.body.querySelectorAll('[data-hrv-tab], [data-hrv-state], [data-hrv-tab-header]').forEach(el => {
      el.removeAttribute('data-hrv-tab');
      el.removeAttribute('data-hrv-state');
      el.removeAttribute('data-hrv-tab-header');
      if (el.getAttribute('title') === 'Nhấn để Mở / Thu gọn Tab này') el.removeAttribute('title');
    });
  }

  // ---------------------------------------------------------------------------
  // Thanh công cụ phía trên khung soạn thảo (nằm ngoài nội dung bài viết)
  // ---------------------------------------------------------------------------
  const BAR_CSS = `
    .${BAR_CLASS} { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0;
      padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;
      font: 12.5px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; color: #334155; }
    .${BAR_CLASS} button { font: inherit; padding: 3px 10px; border-radius: 12px; cursor: pointer;
      border: 1px solid #cbd5e1; background: #fff; color: #334155; }
    .${BAR_CLASS} button:hover { border-color: #64748b; }
    .${BAR_CLASS} .chip-closed { border-color: #059669; color: #065f46; background: #ecfdf5; }
    .${BAR_CLASS} .chip-open { border-color: #2563eb; color: #1e40af; background: #eff6ff; }
    .${BAR_CLASS} .chip-empty { border-color: #d97706; color: #92400e; background: #fffbeb; }
    .${BAR_CLASS} .chip-error { border-color: #dc2626; color: #991b1b; background: #fef2f2; }
    .${BAR_CLASS} .add { border-color: #059669; background: #059669; color: #fff; font-weight: 600; }
    .${BAR_CLASS} .fmt-green { border-color: #27ae60; color: #166534; background: #f0fdf4; font-weight: 600; }
    .${BAR_CLASS} .fmt-clean { border-color: #64748b; color: #334155; background: #fff; }
    .${BAR_CLASS} .actions { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .${BAR_CLASS} .version { font-size: 11px; color: #94a3b8; }
    .${BAR_CLASS} .hrv-tab-toast { font-size: 12px; color: #15803d; font-weight: 500; }
    .${BAR_CLASS} .hrv-tab-add-panel { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      padding-top: 6px; margin-top: 4px; border-top: 1px dashed #cbd5e1; }
    .${BAR_CLASS} .hrv-tab-add-input { font: inherit; padding: 3px 8px; border: 1px solid #94a3b8; border-radius: 4px;
      min-width: 200px; background: #fff; color: #0f172a; }
    .${BAR_CLASS} .hrv-tab-suggest { font-size: 12px; border-color: #a7f3d0; background: #ecfdf5; color: #065f46; }
  `;

  function updateToolbar(doc, tabs) {
    const bar = doc._hrvBar;
    if (!bar) return;

    const items = tabs.map(tab => ({ tab, isOpen: openTables.has(tab.table), isEmpty: isEmptyTab(tab) }));
    const broken = findBrokenTabs(doc, tabs);
    const allOpen = items.length > 0 && items.every(i => i.isOpen);

    // Chỉ vẽ lại khi có gì đó thay đổi, để thanh công cụ không nháy hay giật khi đang gõ
    const signature = JSON.stringify([items.map(i => [i.tab.title, i.isOpen, i.isEmpty]), broken.map(b => [b.text, b.nth])]);
    if (bar._signature === signature) return;
    bar._signature = signature;
    const savedPanel = bar._addPanel && bar._addPanel.isConnected ? bar._addPanel : null;
    const savedToast = bar._toast && bar._toast.isConnected ? bar._toast : null;
    bar.innerHTML = '';

    // Nút bấm luôn lấy danh sách tab mới nhất lúc bấm (nội dung có thể đã đổi sau lần vẽ)
    items.forEach(({ tab, isOpen, isEmpty }, index) => {
      const chip = button(tab.title + (isEmpty ? ' ⚠️' : ''), isEmpty ? 'chip-empty' : isOpen ? 'chip-open' : 'chip-closed', () => {
        const current = findTabs(doc)[index];
        if (!current) return;
        const open = !openTables.has(current.table);
        setOpen(doc, current.table, open);
        if (open) current.table.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      chip.title = (isEmpty ? 'Tab này chưa có nội dung. ' : '') + (isOpen ? 'Bấm để thu gọn' : 'Bấm để mở và cuộn tới tab này');
      bar.appendChild(chip);
    });

    broken.forEach(({ text, nth }) => {
      const chip = button(`❌ Sai cú pháp: "${text}"`, 'chip-error', () => {
        // Tìm lại bảng lúc bấm: Haravan nạp lại nội dung thì bảng lúc vẽ nút đã bị gỡ khỏi trang (v2.7.4)
        const current = suspectTabs(doc, findTabs(doc)).find(b => b.text === text && b.nth === nth);
        if (current) current.table.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      chip.title = 'Bảng này không được nhận là tab. Viết đúng: #tab:Tên tab (liền, có dấu hai chấm)';
      bar.appendChild(chip);
    });

    const actions = document.createElement('span');
    actions.className = 'actions';
    const greenBtn = button('🎨 Tiêu đề xanh', 'fmt-green', () => formatGreenHeading(doc));
    greenBtn.title = 'Định dạng đoạn hiện tại (hoặc chèn mẫu ở dòng trống) theo kiểu tiêu đề xanh căn giữa 15px, đậm và nghiêng (#27ae60). Bấm lên tiêu đề xanh cũ bị to bè để sửa lại. Hoàn tác bằng Ctrl+Z.';
    const cleanBtn = button('🧹 Dọn định dạng', 'fmt-clean', () => cleanFormatting(doc));
    cleanBtn.title = 'Xóa font/màu/nền rác khi dán từ Word hoặc web khác (chỉ vùng đang bôi đen; Ctrl+A để dọn cả bài). Giữ nguyên bảng #tab:, ảnh và tiêu đề xanh #27ae60. Hoàn tác bằng Ctrl+Z.';
    actions.append(
      button('➕ Thêm tab', 'add', () => toggleAddPanel(doc)),
      button('➕ Blockslide', 'add', () => addBlockslide(doc)),
      greenBtn,
      cleanBtn
    );
    if (items.length) {
      actions.append(button(allOpen ? '▲ Thu gọn tất cả' : '▼ Mở tất cả', '', () => {
        findTabs(doc).forEach(t => (allOpen ? openTables.delete(t.table) : openTables.add(t.table)));
        render(doc);
      }));
    }
    // Số phiên bản đang chạy: nhìn là biết máy nào còn bản cũ, không cần mở F12
    const version = document.createElement('span');
    version.className = 'version';
    version.textContent = 'v' + VERSION;
    version.title = 'Phiên bản script Haravan Tab đang chạy';
    actions.append(version);
    bar.appendChild(actions);
    if (savedToast) bar.appendChild(savedToast);
    if (savedPanel) bar.appendChild(savedPanel);
  }

  function showToast(doc, text) {
    const bar = doc._hrvBar;
    if (!bar) return;
    if (bar._toastTimer) clearTimeout(bar._toastTimer);
    if (!bar._toast) {
      bar._toast = document.createElement('span');
      bar._toast.className = 'hrv-tab-toast';
    }
    bar._toast.textContent = text;
    if (!bar._toast.isConnected) bar.appendChild(bar._toast);
    bar._toastTimer = setTimeout(() => { if (bar._toast) bar._toast.remove(); }, 3500);
  }

  // ---------------------------------------------------------------------------
  // ➕ Thêm tab (ô nhập inline + chip gợi ý, v2.7.0) / ➕ Blockslide
  // ---------------------------------------------------------------------------
  function closeAddPanel(bar) {
    if (bar && bar._addPanel) { bar._addPanel.remove(); bar._addPanel = null; }
  }

  function insertNamedTab(doc, rawTitle, savedRange) {
    const title = (rawTitle || '').trim();
    if (!title) return;
    closeAddPanel(doc._hrvBar);
    // Khôi phục vị trí con trỏ trước khi mở ô nhập tên tab
    if (savedRange && doc.body.contains(savedRange.startContainer)) {
      const sel = doc.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(savedRange); }
    }
    const table = newTable(doc, '<td><strong></strong></td>', '<td><p>&nbsp;</p></td>');
    table.querySelector('strong').textContent = '#tab:' + title;
    openTables.add(table); // Tab mới để mở cho anh gõ luôn
    insertTable(doc, table, false);
  }

  function toggleAddPanel(doc) {
    const bar = doc._hrvBar;
    if (!bar) return;
    if (bar._addPanel && bar._addPanel.isConnected) { closeAddPanel(bar); return; }
    const sel = doc.getSelection();
    const savedRange = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;

    const panel = document.createElement('div');
    panel.className = 'hrv-tab-add-panel';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'hrv-tab-add-input';
    input.placeholder = 'Tên tab mới (Enter để chèn)...';
    const submit = () => insertNamedTab(doc, input.value, savedRange);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeAddPanel(bar); }
    });
    const okBtn = button('Chèn', 'add hrv-tab-add-ok', submit);
    const cancelBtn = button('Hủy', 'hrv-tab-add-cancel', () => closeAddPanel(bar));
    panel.append(input, okBtn, cancelBtn);
    TAB_SUGGESTIONS.forEach(name => {
      panel.append(button(name, 'hrv-tab-suggest', () => insertNamedTab(doc, name, savedRange)));
    });
    bar._addPanel = panel;
    bar.appendChild(panel);
    input.focus();
  }

  // ---------------------------------------------------------------------------
  // 🎨 Tiêu đề xanh (#27ae60, 15px, căn giữa, đậm nghiêng) & 🧹 Dọn định dạng rác (v2.7.0)
  // ---------------------------------------------------------------------------
  function isGreenHeading(p) {
    if (!p || p.tagName !== 'P') return false;
    const align = (p.style && p.style.textAlign || '').toLowerCase();
    if (align !== 'center') return false;
    const colored = p.querySelector('[style*="color"]');
    if (!colored) return false;
    const c = (colored.style.color || '').replace(/\s+/g, '').toLowerCase();
    return c === GREEN_COLOR || c === 'rgb(39,174,96)';
  }

  // Tiêu đề xanh đã đúng mẫu: cả dòng nằm trong đúng 1 lớp đậm và 1 lớp nghiêng, 1 màu, 1 cỡ chữ 15px, không có font / độ đậm lạ.
  // Bản tới 2.7.5 bọc thêm <strong> quanh chữ vốn đã đậm: 2 lớp đậm lồng nhau thì trình duyệt vẽ nét 900, chữ to bè trong khung soạn thảo (v2.7.6)
  function isCleanHeading(p) {
    if (!isGreenHeading(p)) return false;
    const bold = p.querySelectorAll('strong, b'), italic = p.querySelectorAll('em, i'), styled = [...p.querySelectorAll('[style]')];
    return bold.length === 1 && italic.length === 1 && bold[0].textContent.trim() === p.textContent.trim() && italic[0].textContent.trim() === p.textContent.trim() &&
      styled.filter(el => el.style.color).length === 1 && styled.filter(el => el.style.fontSize).map(el => el.style.fontSize).join() === '15px' &&
      !p.querySelector('font') && !styled.some(el => el.style.fontFamily || el.style.fontWeight || el.style.fontStyle);
  }

  // Bỏ định dạng chữ có sẵn trong đoạn trước khi bọc theo mẫu (đậm, nghiêng, màu, cỡ, font); giữ link, xuống dòng, gạch chân (v2.7.6)
  function stripTextFormat(root) {
    for (const el of [...root.querySelectorAll('*')]) {
      if ([...el.attributes].some(a => a.name.startsWith('data-cke-') && a.name !== 'data-cke-saved-href')) continue; // đồ của CKEditor (dấu trang, ảnh giả)
      if (el.style) for (const k of ['color', 'font-size', 'font-family', 'font-weight', 'font-style', 'font']) el.style.removeProperty(k);
      if (el.getAttribute('style') === '') el.removeAttribute('style');
      if (/^(STRONG|B|EM|I|FONT)$/.test(el.tagName) || (el.tagName === 'SPAN' && !el.attributes.length)) el.replaceWith(...el.childNodes);
    }
    root.normalize();
  }

  // Bảng blockslide: hàng đầu ghi "#blockslide…"
  const isSlideTable = t => !!(t && t.rows && t.rows[0] && /^#blockslide/i.test((t.rows[0].textContent || '').trim()));
  const slideAround = el => {
    let slide = null;
    for (let t = el.closest('table'); t; t = t.parentElement && t.parentElement.closest('table')) if (isSlideTable(t)) slide = t;
    return slide;
  };

  // Chỗ chèn tiêu đề xanh khi KHÔNG biến được đoạn hiện tại thành tiêu đề (v2.7.1):
  // ra khỏi blockslide và danh sách; còn lại chèn ngay sau phần tử con (của khối chứa) đang có con trỏ.
  function headingPlace(doc, selRange, node) {
    const slide = slideAround(node);
    if (slide) return { after: slide };
    let list = node.closest('li') && node.closest('li').closest('ul, ol');
    if (list) {
      while (list.parentElement && list.parentElement.closest('ul, ol')) list = list.parentElement.closest('ul, ol');
      return { after: list };
    }
    let child = selRange.startContainer;
    if (child === doc.body) return { before: doc.body.childNodes[selRange.startOffset] || null };
    while (child.parentNode && child.parentNode !== doc.body && !/^(DIV|TD|TH|BLOCKQUOTE)$/.test(child.parentNode.nodeName)) child = child.parentNode;
    return child.parentNode ? { after: child } : null;
  }

  function formatGreenHeading(doc) {
    const sel = doc.getSelection();
    const selRange = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    let node = selRange ? selRange.startContainer : null;
    if (node && node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    if (node && !doc.body.contains(node)) node = null;
    const tabs = findTabs(doc);
    // Không ghi đè trực tiếp vào hàng tiêu đề #tab:
    if (node && tabs.some(t => t.header.contains(node))) {
      showToast(doc, 'Con trỏ đang ở tên tab: đặt con trỏ vào đoạn muốn làm tiêu đề xanh');
      return;
    }

    // Chỉ biến thành tiêu đề một đoạn <p> / <h1>–<h6>, không bao giờ lấy <div> hay <li> (v2.7.0 từng gộp cả khối
    // thành một dòng). Đoạn trong danh sách, trong blockslide hoặc có ảnh / video / bảng thì chèn tiêu đề mới bên cạnh.
    const block = node && node !== doc.body ? node.closest('p, h1, h2, h3, h4, h5, h6') : null;
    const convert = !!block && !block.closest('li') && !slideAround(block) &&
      !block.querySelector('img, iframe, video, embed, object, table');
    const hasText = convert && !!block.textContent.replace(INVISIBLE, '').trim();
    // Bấm lại trên một tiêu đề xanh đã đúng mẫu: không đổi gì (v2.7.1). Tiêu đề xanh bị lồng định dạng thì làm lại cho đúng (v2.7.6)
    if (convert && isCleanHeading(block)) { showToast(doc, 'Đoạn này đã là tiêu đề xanh'); return; }
    saveUndoPoint(doc);

    const p = doc.createElement('p');
    p.setAttribute('style', 'text-align: center;');
    const s1 = doc.createElement('span');
    s1.setAttribute('style', 'font-size:15px');
    const s2 = doc.createElement('span');
    s2.setAttribute('style', `color:${GREEN_COLOR}`);
    const em = doc.createElement('em'); // mẫu tiêu đề của shop: xanh, căn giữa, 15px, đậm và nghiêng (v2.7.6)
    const strong = doc.createElement('strong');
    if (hasText) {
      // Giữ nguyên link, xuống dòng, chữ nghiêng… của đoạn (v2.7.1; v2.7.0 dùng textContent nên mất hết)
      while (block.firstChild) strong.appendChild(block.firstChild);
      stripTextFormat(strong);
    } else {
      const nameEl = document.querySelector(HRV.SEL.NAME);
      const prod = nameEl ? nameEl.textContent.replace(/\s+/g, ' ').trim() : '';
      strong.textContent = 'Giới thiệu cơ bản về : ' + prod;
    }
    em.appendChild(strong);
    s2.appendChild(em);
    s1.appendChild(s2);
    p.appendChild(s1);

    const place = convert ? null : node ? headingPlace(doc, selRange, node) : null;
    if (convert) block.replaceWith(p);
    else if (place && place.after) place.after.parentNode.insertBefore(p, place.after.nextSibling);
    else if (place && 'before' in place) doc.body.insertBefore(p, place.before);
    else doc.body.appendChild(p);
    openTabsAround(doc, p);

    const range = doc.createRange();
    range.selectNodeContents(strong);
    range.collapse(false);
    if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    doc.defaultView.focus();
    notifyEditor(doc);
    render(doc);
  }

  const STRIP_STYLES = new Set([
    'font-family', 'font-size', 'color', 'background', 'background-color',
    'line-height', 'letter-spacing', 'word-spacing', 'font-variant',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  ]);
  const KEEP_STYLE_TAGS = new Set(['IMG', 'IFRAME', 'VIDEO', 'EMBED', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH']);
  const MEDIA_SELECTOR = 'iframe, video, embed, object';
  const INLINE_TAGS = new Set(['SPAN', 'FONT', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'A', 'SMALL', 'BIG', 'SUB', 'SUP', 'MARK']);

  function cleanFormatting(doc) {
    const sel = doc.getSelection();
    const range = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    // Không bôi đen thì không dọn gì: tránh lỡ tay xóa cả màu chữ tô có chủ ý trong cả bài (v2.7.2, anh chốt 14/12/2026)
    if (!range || !doc.body.contains(range.commonAncestorContainer)) {
      showToast(doc, 'Hãy bôi đen đoạn cần dọn định dạng trước (Ctrl+A nếu muốn dọn cả bài)');
      return;
    }
    const tabs = findTabs(doc);
    const inProtectedRow = el => {
      const tr = el.closest('tr');
      if (!tr) return false;
      if (tabs.some(t => t.header === tr)) return true;
      const tbl = tr.closest('table');
      return !!(tbl && tbl.rows[0] === tr && /^#blockslide/i.test((tr.textContent || '').trim()));
    };

    saveUndoPoint(doc);
    const before = doc.body.innerHTML;
    const all = Array.from(doc.body.querySelectorAll('*'));
    // v2.7.3: thẻ định dạng chữ (span, font, b…) chạm vùng bôi đen thì dọn như trước (rác dán từ Word nằm ở đây);
    // khối (p, div, ul…) chỉ dọn khi bị vùng bôi đen phủ hết chữ, khối bọc ngoài chỉ bị bôi một phần thì giữ nguyên (Q-2a)
    const targets = all.filter(el => range.intersectsNode(el) && (INLINE_TAGS.has(el.tagName) || phuHetChu(range, el)));

    targets.forEach(el => {
      if (!el.isConnected) return;
      if (inProtectedRow(el)) return;
      const hostP = el.closest('p');
      if (hostP && isGreenHeading(hostP)) return; // bảo toàn mẫu tiêu đề xanh #27ae60

      if (!KEEP_STYLE_TAGS.has(el.tagName)) {
        // Khung video nhúng cần padding / margin (padding-bottom:56.25%; height:0) và class (embed-responsive…) để hiện ra (v2.7.1)
        const holdsMedia = !!el.querySelector(MEDIA_SELECTOR);
        ['face', 'size', 'color', 'bgcolor'].forEach(a => el.removeAttribute(a));
        if (el.hasAttribute('class') && !holdsMedia) {
          const kept = Array.from(el.classList).filter(c => /^cke_|^mce-/.test(c));
          kept.length ? el.setAttribute('class', kept.join(' ')) : el.removeAttribute('class');
        }
        if (el.hasAttribute('style')) {
          const kept = (el.getAttribute('style') || '').split(';').map(s => s.trim()).filter(Boolean).filter(decl => {
            const prop = (decl.split(':')[0] || '').trim().toLowerCase();
            if (holdsMedia && /^(padding|margin)/.test(prop)) return true;
            return prop && !STRIP_STYLES.has(prop) && !prop.startsWith('mso-');
          });
          kept.length ? el.setAttribute('style', kept.join('; ')) : el.removeAttribute('style');
          el.removeAttribute('data-mce-style'); // TinyMCE đọc style từ data-mce-style khi getContent()
        }
      }
    });

    // Gỡ thẻ <font> và <span> trống không còn thuộc tính (từ trong ra ngoài)
    targets.slice().reverse().forEach(el => {
      if (!el.isConnected || inProtectedRow(el)) return;
      const hostP = el.closest('p');
      if (hostP && isGreenHeading(hostP)) return;
      if (el.tagName === 'FONT' || (el.tagName === 'SPAN' && el.attributes.length === 0)) {
        const parent = el.parentNode;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        el.remove();
      }
    });

    if (doc.body.innerHTML === before) { // không có gì để dọn: không báo "có thay đổi" cho Haravan
      showToast(doc, 'Không có định dạng nào cần dọn');
      return;
    }
    notifyEditor(doc);
    render(doc);
    showToast(doc, 'Đã dọn định dạng đoạn đang bôi đen (Ctrl+Z để hoàn tác)');
  }

  // Vùng bôi đen phủ hết chữ của el: phần nội dung của el nằm trước mốc đầu / sau mốc cuối không có chữ
  // (ký tự vô hình coi như khoảng trắng, Q-6). Mốc nằm ngoài el thì phía đó coi như phủ hết.
  function phuHetChu(range, el) {
    const doc = el.ownerDocument;
    const trang = r => !r.toString().replace(/[\s\u200b\ufeff]/g, '');
    const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = range;
    if (el.contains(sc) && (sc !== el || so > 0)) {
      const r = doc.createRange(); r.setStart(el, 0); r.setEnd(sc, so);
      if (!trang(r)) return false;
    }
    if (el.contains(ec) && (ec !== el || eo < el.childNodes.length)) {
      const r = doc.createRange(); r.setStart(ec, eo); r.setEnd(el, el.childNodes.length);
      if (!trang(r)) return false;
    }
    return true;
  }

  // Phần tử script vừa chèn nằm trong một tab đang gập thì mở tab đó ra (giống chặn phím, Q-11), để anh thấy cái vừa chèn (v2.7.3)
  function openTabsAround(doc, el) {
    findTabs(doc).forEach(t => { if (t.table !== el && t.table.contains(el)) openTables.add(t.table); });
  }

  // Blockslide được phép nằm trong ô nội dung của tab (như mẫu "Thông số"), nhưng không lồng vào bảng khác
  function addBlockslide(doc) {
    const table = newTable(doc, '<td></td>', '<td><p style="text-align: center">&nbsp;</p></td>');
    table.rows[0].cells[0].textContent = BLOCKSLIDE_LABEL;
    insertTable(doc, table, true);
  }

  // Bảng giống mẫu đang dùng trên website
  function newTable(doc, headerCell, contentCell) {
    const table = doc.createElement('table');
    table.setAttribute('cellpadding', '0');
    table.setAttribute('cellspacing', '0');
    table.setAttribute('border', '1');
    table.setAttribute('style', 'width:100%');
    table.innerHTML = `<tbody><tr>${headerCell}</tr><tr>${contentCell}</tr></tbody>`;
    return table;
  }

  function insertTable(doc, table, allowInsideTab) {
    saveUndoPoint(doc);
    const spacer = () => {
      const p = doc.createElement('p');
      p.innerHTML = '&nbsp;';
      return p;
    };

    const place = insertPlace(doc, allowInsideTab);
    if (!place) doc.body.appendChild(table);
    else if (place.append) place.append.appendChild(table);
    else place.after.after(table);
    // Chừa 1 dòng trống trước/sau để không dính liền vào bảng khác
    if (table.previousElementSibling && table.previousElementSibling.tagName === 'TABLE') table.before(spacer());
    table.after(spacer());
    openTabsAround(doc, table);

    // Đặt con trỏ vào ô nội dung để gõ / chèn ảnh luôn
    const range = doc.createRange();
    range.setStart(table.rows[1].cells[0].firstChild, 0);
    range.collapse(true);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(range);
    doc.defaultView.focus();
    table.scrollIntoView({ behavior: 'smooth', block: 'center' });

    notifyEditor(doc);
    render(doc);
  }

  // Tìm chỗ chèn theo vị trí con trỏ:
  // - Con trỏ trong bảng thường → chèn sau bảng đó (không tạo bảng lồng trong bảng).
  // - Con trỏ trong ô nội dung của tab (chỉ với blockslide) → chèn ngay trong ô, sau đoạn hiện tại.
  // - Còn lại → chèn sau đoạn văn hiện tại.
  function insertPlace(doc, allowInsideTab) {
    const sel = doc.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.getRangeAt(0).startContainer;
    if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    if (!node || node === doc.body || !doc.body.contains(node)) return null;
    const blockOf = el => el.closest('p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre');

    let table = node.closest('table');
    if (!table) {
      const block = blockOf(node);
      return block ? { after: block } : null;
    }
    if (!allowInsideTab) {
      while (table.parentElement.closest('table')) table = table.parentElement.closest('table');
      return { after: table };
    }
    // Ra khỏi các bảng thường, dừng lại ở bảng tab (nếu có)
    let outer = null;
    while (table && !tabHeader(table)) {
      outer = table;
      table = table.parentElement.closest('table');
    }
    if (outer) return { after: outer };
    const cell = node.closest('td, th');
    if (!cell || cell.parentElement === tabHeader(table)) return { after: table }; // Ở tiêu đề / mép bảng tab
    const block = blockOf(node);
    return block && cell.contains(block) ? { after: block } : { append: cell };
  }

  // ---------------------------------------------------------------------------
  // Blockslide: ảnh chèn vào luôn nằm cùng một hàng ngang
  // ---------------------------------------------------------------------------
  // Mỗi lần chèn ảnh, trình soạn thảo bọc ảnh trong một đoạn <p> riêng nên ảnh bị xuống dòng.
  // Script gộp các đoạn CHỈ chứa ảnh nằm liền nhau thành một đoạn. Đoạn có chữ giữ nguyên.
  const INVISIBLE = /[\u200b\ufeff]/g; // Ký tự vô hình editor chèn tạm để giữ con trỏ
  const isBlank = n => (n.nodeType === Node.TEXT_NODE && !n.data.replace(INVISIBLE, '').trim()) || n.nodeName === 'BR';
  const isImage = n => n.nodeName === 'IMG' ||
    (n.nodeName === 'A' && n.children.length === 1 && n.firstElementChild.nodeName === 'IMG' && !n.textContent.trim());
  const isBlock = n => n.nodeName === 'P' || n.nodeName === 'DIV';
  const isImageBlock = n => isBlock(n) && !n.querySelector('[data-cke-widget-id]') &&
    Array.from(n.childNodes).some(isImage) && Array.from(n.childNodes).every(c => isImage(c) || isBlank(c));
  const isEmptyBlock = n => isBlock(n) && !n.textContent.replace(INVISIBLE, '').trim() && !n.querySelector('img, iframe, video, table');

  // Chỉ gộp khi mở / nạp nội dung mới (sửa luôn bài cũ) hoặc khi số ảnh TĂNG (vừa chèn ảnh).
  // Không gộp ngay sau Hoàn tác / Làm lại, nên không bị kẹt hoàn tác.
  function mergeSlideImages(doc, state, replaced, undoing) {
    const cells = [];
    doc.body.querySelectorAll('table').forEach(table => {
      if (!/^#blockslide/i.test(((table.rows[0] && table.rows[0].textContent) || '').trim())) return;
      Array.from(table.rows).slice(1).forEach(row => cells.push(...row.cells));
    });
    const count = cells.reduce((sum, cell) => sum + cell.getElementsByTagName('img').length, 0);
    const isOpening = replaced && !undoing;
    const added = !replaced && !undoing && state.slideImages !== undefined && count > state.slideImages;
    state.slideImages = count;
    if (!isOpening && !added) return;
    if (!cells.some(cell => needsMerge(cell, added))) return;

    saveUndoPoint(doc);
    let lastRow = null;
    cells.forEach(cell => { lastRow = mergeCell(cell, added) || lastRow; });
    if (!lastRow) return;
    notifyEditor(doc);
    if (added) {
      // Vừa chèn ảnh: đặt con trỏ sau ảnh cuối để chèn tiếp
      const range = doc.createRange();
      range.selectNodeContents(lastRow);
      range.collapse(false);
      doc.getSelection().removeAllRanges();
      doc.getSelection().addRange(range);
    }
  }

  // <br> kẹp giữa 2 ảnh (bỏ qua khoảng trắng và <br> liền kề)
  function isBrBetweenImages(br) {
    let prev = br.previousSibling;
    let next = br.nextSibling;
    while (prev && isBlank(prev)) prev = prev.previousSibling;
    while (next && isBlank(next)) next = next.nextSibling;
    return !!(prev && next && isImage(prev) && isImage(next));
  }

  // Ô ảnh có thật sự cần sửa không: 2 đoạn ảnh liền nhau, <br> kẹp giữa 2 ảnh, hoặc (vừa chèn ảnh) dòng trống ở đầu ô.
  // Phải khớp đúng việc mergeCell sẽ làm: trả true mà không sửa gì thì sinh ra điểm Hoàn tác thừa (v2.7.4).
  function needsMerge(cell, added) {
    let afterImages = false; // phần tử có nội dung gần nhất là một đoạn ảnh
    let seenContent = false;
    let emptyFirst = false;  // có dòng trống ở đầu ô
    for (const node of cell.childNodes) {
      if (isImageBlock(node)) {
        if (afterImages || (added && !seenContent && emptyFirst)) return true;
        afterImages = seenContent = true;
      } else if (isBlank(node) || isEmptyBlock(node)) {
        if (!seenContent && isBlock(node)) emptyFirst = true;
      } else {
        afterImages = false;
        seenContent = true;
      }
    }
    return Array.from(cell.querySelectorAll('br')).some(isBrBetweenImages);
  }

  // Trả về đoạn ảnh vừa được gộp (nếu có).
  // trimLeading: xóa dòng trống ở đầu ô (chỗ con trỏ đứng trước khi chèn ảnh) để slide không bị hở phía trên.
  function mergeCell(cell, trimLeading) {
    let row = null;      // Đoạn ảnh đầu tiên, các ảnh sau sẽ dồn vào đây
    let between = [];    // Dòng trống nằm giữa 2 đoạn ảnh
    let leading = [];    // Dòng trống ở đầu ô, trước hàng ảnh đầu tiên
    let seenContent = false;
    let merged = null;
    Array.from(cell.childNodes).forEach(node => {
      if (isImageBlock(node)) {
        if (row) {
          between.forEach(n => n.remove());
          Array.from(node.childNodes).filter(isImage).forEach(img => row.appendChild(img));
          node.remove();
          merged = row;
        } else {
          row = node;
          if (trimLeading && !seenContent && leading.some(isBlock)) {
            leading.forEach(n => n.remove());
            merged = row;
          }
        }
        seenContent = true;
        between = [];
        leading = [];
      } else if (isBlank(node) || isEmptyBlock(node)) {
        if (row) between.push(node);
        else if (!seenContent) leading.push(node);
      } else {
        row = null;
        between = [];
        seenContent = true;
      }
    });
    // Xóa dấu xuống dòng <br> kẹp giữa 2 ảnh
    cell.querySelectorAll('br').forEach(br => {
      if (!isBrBetweenImages(br)) return;
      merged = merged || br.parentElement;
      br.remove();
    });
    return merged;
  }

  // Tìm đối tượng editor (TinyMCE / CKEditor) đang điều khiển khung soạn thảo này
  function editorsOf(doc) {
    let mce = null;
    let cke = null;
    try {
      const tm = window.tinymce;
      // TinyMCE 4/5/6: tinymce.get() không tham số trả về danh sách editor (bản 6 đã bỏ tinymce.editors)
      mce = (tm && [].concat(tm.get ? tm.get() : tm.editors || []).find(ed => ed && ed.getDoc && ed.getDoc() === doc)) || null;
    } catch (e) { /* Trang không dùng TinyMCE */ }
    try {
      cke = (window.CKEDITOR && Object.values(window.CKEDITOR.instances).find(ed => ed.document && ed.document.$ === doc)) || null;
    } catch (e) { /* Trang không dùng CKEditor */ }
    return { mce, cke };
  }

  // Lưu 1 điểm Hoàn tác TRƯỚC khi script sửa nội dung (Ctrl+Z quay về đúng trước thao tác)
  function saveUndoPoint(doc) {
    const { mce, cke } = editorsOf(doc);
    try { if (mce) mce.undoManager.add(); } catch (e) { /* bỏ qua */ }
    try { if (cke) cke.fire('saveSnapshot'); } catch (e) { /* bỏ qua */ }
  }

  // Báo cho trình soạn thảo biết nội dung đã đổi (để Haravan nhận thay đổi và cho Undo)
  function notifyEditor(doc) {
    const { mce, cke } = editorsOf(doc);
    try {
      if (mce) {
        mce.undoManager.add();
        mce.setDirty(true);
        (mce.dispatch || mce.fire).call(mce, 'change');
      }
    } catch (e) { /* Không có API editor: vẫn còn sự kiện input bên dưới */ }
    try {
      if (cke) {
        cke.fire('saveSnapshot');
        cke.fire('change');
      }
    } catch (e) { /* như trên */ }
    doc.body.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Ghi nhận lúc anh bấm Hoàn tác / Làm lại (để không tự gộp ảnh ngay sau đó).
  // Gọi lại nhiều lần được: chỉ gắn phần chưa gắn.
  function watchUndo(doc) {
    const { mce, cke } = editorsOf(doc);
    const mark = editorDoc => {
      const bar = editorDoc && editorDoc._hrvBar;
      if (bar) (bar._state || (bar._state = {})).undoAt = Date.now();
    };
    try {
      if (mce && !mce._hrvUndoWatched) {
        mce._hrvUndoWatched = true;
        mce.on('Undo Redo', () => mark(mce.getDoc()));
      }
      if (cke) {
        // CKEditor 4 phát 'afterUndo' / 'afterRedo' trên chính lệnh (nút bấm và phím Ctrl+Z / Ctrl+Y đều đi qua lệnh).
        // Đánh dấu trên từng lệnh, chỉ khi đã gắn được: lệnh chưa có thì lần quét sau thử lại (v2.7.4)
        [['undo', 'afterUndo'], ['redo', 'afterRedo']].forEach(([name, event]) => {
          const command = cke.getCommand(name);
          if (!command || command._hrvWatched) return;
          command.on(event, () => mark(cke.document && cke.document.$));
          command._hrvWatched = true;
        });
      }
    } catch (e) { /* bỏ qua */ }
  }

  function button(text, className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button'; // Không kích hoạt submit form của Haravan
    btn.className = className;
    btn.textContent = text;
    btn.addEventListener('click', e => { e.preventDefault(); onClick(); });
    return btn;
  }

  function attachToolbar(iframe, doc) {
    if (!document.getElementById(BAR_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = BAR_STYLE_ID;
      style.textContent = BAR_CSS;
      document.head.appendChild(style);
    }
    // Đặt thanh công cụ ngay trên khung editor (TinyMCE / CKEditor hoặc chính iframe)
    const wrapper = iframe.closest('.tox-tinymce, .mce-tinymce, .cke') || iframe;
    let bar = wrapper.previousElementSibling;
    if (!bar || !bar.classList.contains(BAR_CLASS)) {
      bar = document.createElement('div');
      bar.className = BAR_CLASS;
      wrapper.parentNode.insertBefore(bar, wrapper);
    }
    bar._iframe = iframe;
    bar._signature = null; // Khung soạn thảo mới (vd: CKEditor tạo lại iframe) → vẽ lại nút cho đúng khung
    doc._hrvBar = bar;
  }

  // ---------------------------------------------------------------------------
  // Tìm khung soạn thảo (iframe có body sửa được) và gắn vào
  // ---------------------------------------------------------------------------
  // early: gọi ngay từ sự kiện của CKEditor, lúc nó còn đang nạp nội dung. Khi đó chỉ gập tab (CSS) và vẽ thanh công cụ;
  // phần có thể sửa nội dung (gộp ảnh, dọn data-hrv-*) để lần vẽ đầy đủ sau 150ms, khi CKEditor đã nạp xong.
  function attach(iframe, early) {
    let doc;
    try { doc = iframe.contentDocument; } catch (e) { return; } // iframe khác domain
    // Theo dõi theo <body>: CKEditor viết lại cả trang trong iframe khi nạp nội dung mới
    // (đổi sản phẩm, quay lại từ chế độ mã nguồn), lúc đó phải gắn lại từ đầu.
    if (!doc || !doc.body || attachedBodies.has(doc.body)) return;
    if (!doc.body.isContentEditable && doc.designMode !== 'on') return;

    attachedBodies.add(doc.body);
    attachToolbar(iframe, doc);
    watchUndo(doc);
    doc.body.addEventListener('mousedown', onMouseDown, true);

    // Khi copy / cắt / kéo thả: tạm tắt màu tab để Chrome không chép màu xanh vào nội dung,
    // và các hàng đang ẩn của tab đóng vẫn được chép đủ.
    const pauseStyle = () => {
      const style = doc.getElementById(STYLE_ID);
      if (!style) return;
      style.disabled = true;
      setTimeout(() => { style.disabled = false; }, 0);
    };
    ['copy', 'cut', 'dragstart'].forEach(name => doc.body.addEventListener(name, pauseStyle, true));

    // Chống xóa nhầm tab đang đóng. Gắn ở pha capture trên document để chạy TRƯỚC trình soạn thảo
    // (gỡ bộ cũ trước: cùng một trang có thể được gắn lại nhiều lần khi đổi nội dung)
    if (doc._hrvGuards) doc._hrvGuards.forEach(([name, fn]) => doc.removeEventListener(name, fn, true));
    doc._hrvGuards = [
      ['keydown', e => guardKey(doc, e)],
      ['beforeinput', e => guardInput(doc, e)],
      ['compositionstart', () => guardComposition(doc)],
      ['cut', e => guardRange(doc, e, currentRange(doc), 'replace')],
      ['paste', e => guardRange(doc, e, currentRange(doc), 'replace')],
      ['dragstart', e => guardDragStart(doc, e)],
      ['drop', e => guardRange(doc, e, dropRange(doc, e), 'replace')],
    ];
    doc._hrvGuards.forEach(([name, fn]) => doc.addEventListener(name, fn, true));

    // Vẽ lại khi nội dung thay đổi (gõ chữ, dán bảng, đổi sản phẩm...)
    const body = doc.body;
    let timer = 0; // khác 0: đang chờ lần vẽ đầy đủ
    let caretTimer = 0;
    const renderSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = 0; render(doc); }, 150);
    };
    const onChanged = records => {
      watcher.tabs = null;
      // Thêm / xóa phần tử: vẽ lại CSS ngay (observer chạy trước khi trình duyệt vẽ màn hình) để tab đóng không nháy mở.
      // Việc sửa nội dung (gộp ảnh...) và vẽ thanh công cụ vẫn chờ 150ms như cũ.
      if (records.some(r => r.type === 'childList')) render(doc, true);
      renderSoon();
    };
    const observer = new MutationObserver(onChanged);
    const watcher = {
      tabs: null,
      // Nội dung vừa đổi mà observer chưa kịp báo: bỏ danh sách tab đã nhớ. Lấy bản ghi ra thì observer không tự chạy nữa,
      // nên hẹn chạy đúng lúc nó vẫn chạy (sau đoạn code hiện tại, trước khi trình duyệt vẽ màn hình)
      sync() {
        const records = observer.takeRecords();
        if (!records.length) return;
        watcher.tabs = null;
        queueMicrotask(() => onChanged(records));
      },
    };
    observer.observe(body, { childList: true, subtree: true, characterData: true });
    watchers.set(body, watcher);
    // Con trỏ rời khỏi bảng đang gõ dở thì mới hiện cảnh báo sai cú pháp.
    // Đang chờ lần vẽ đầy đủ thì lần đó lo luôn (lùi lại như cũ); không thì chỉ cập nhật phần phụ thuộc con trỏ.
    // (gỡ bộ lắng nghe cũ: cùng một trang có thể được gắn lại nhiều lần khi đổi nội dung)
    const onSelection = () => {
      if (timer) return renderSoon();
      clearTimeout(caretTimer);
      caretTimer = setTimeout(() => { if (!timer && doc.body === body) onCaretMoved(doc); }, 150);
    };
    doc.removeEventListener('selectionchange', doc._hrvOnSelection);
    doc._hrvOnSelection = onSelection;
    doc.addEventListener('selectionchange', onSelection);

    if (!early) return render(doc);
    render(doc, true);
    updateToolbar(doc, findTabs(doc));
    renderSoon();
  }

  // CKEditor báo khung soạn thảo vừa sẵn sàng (mở sản phẩm, nạp nội dung mới, quay lại từ chế độ mã nguồn):
  // gắn ngay, không chờ vòng quét 1,5 giây (v2.7.4). Lỗi ở đây không được làm hỏng việc nạp của CKEditor; vòng quét sẽ gắn lại.
  function onEditorReady(editor) {
    try {
      const doc = editor.document && editor.document.$;
      const iframe = doc && doc.defaultView && doc.defaultView.frameElement;
      if (!iframe) return; // editor không dùng iframe (inline)
      attach(iframe, true);
      watchUndo(doc);
    } catch (e) {
      log.warn('Chưa gắn được ngay khi khung soạn thảo sẵn sàng, chờ vòng quét.', e);
      if (editor.document) attachedBodies.delete(editor.document.$.body); // để vòng quét gắn lại từ đầu
    }
  }

  const watchedEditors = new WeakSet();
  let watchedCk = null;
  function watchCkEditors() {
    const ck = window.CKEDITOR;
    if (!ck || !ck.on || !ck.instances) return; // trang chưa nạp CKEditor: lần quét sau thử lại
    const watch = editor => {
      if (watchedEditors.has(editor)) return;
      watchedEditors.add(editor);
      editor.on('contentDom', () => onEditorReady(editor));
    };
    if (watchedCk !== ck) {
      watchedCk = ck;
      ck.on('instanceCreated', e => watch(e.editor));
      ck.on('instanceReady', e => onEditorReady(e.editor));
    }
    Object.values(ck.instances).forEach(watch);
  }

  // Trang sản phẩm mà mãi chưa gắn được thanh nút nào thì ghi Console (tìm chính thanh của script, vì khung soạn thảo có thể là loại khác)
  const kham = HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'khung soạn thảo mô tả để gắn thanh nút': '.' + BAR_CLASS } });

  function scan() {
    kham();
    watchCkEditors();
    document.querySelectorAll('iframe').forEach(iframe => attach(iframe));
    // Gỡ thanh công cụ của editor đã bị đóng
    document.querySelectorAll('.' + BAR_CLASS).forEach(bar => {
      if (!bar._iframe || !bar._iframe.isConnected) bar.remove();
      else if (bar._iframe.contentDocument) watchUndo(bar._iframe.contentDocument); // lần trước chưa gắn được thì thử lại
    });
  }

  HRV.nhip(scan, { log, ms: 1500 });
})();
