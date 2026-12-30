// ==UserScript==
// @name         Haravan - Upload nhiều ảnh cùng lúc
// @namespace    https://haravan.com/
// @version      1.4.5
// @description  Bỏ giới hạn 10 ảnh mỗi lần upload (tự chia đợt) và chèn ảnh vào mô tả đúng thứ tự đã chọn.
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-upload-nhieu-anh.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-upload-nhieu-anh.user.js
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

  const VERSION = '1.4.5'; // Phải trùng @version ở trên (Q-8; test V2 tự kiểm)
  const RUNNING = 'data-hrv-upload-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Upload', VERSION)) return;

  // Haravan chỉ chặn "Xin chọn tối đa 10 hình ảnh" ở trình duyệt, máy chủ vẫn nhận bình thường.
  // Script giữ lại lượt chọn / kéo-thả ảnh rồi đưa lại cho Haravan từng đợt nhỏ:
  //   - Ảnh sản phẩm: mỗi đợt 10 ảnh (Haravan giữ đúng thứ tự trong đợt).
  //   - Khung "Chèn hình" của mô tả: từng ảnh một. Haravan tải song song và chọn ảnh theo
  //     thứ tự tải xong, nên nếu để nguyên thì ảnh chèn vào bài bị xáo trộn.
  //   - Khung kéo-thả khác (nếu có) thì để Haravan tự xử lý như cũ.
  // Script dừng gửi (và báo số ảnh đã gửi) khi: khung bị đóng, trang chuyển sang địa chỉ khác,
  // Haravan tải quá 2 phút, hoặc không thấy Haravan bắt đầu tải đợt vừa gửi.
  // Các lượt chọn không chồng lên nhau (v1.4.5): Haravan còn bận thì chờ xong mới gửi; đang gửi, hoặc Haravan đang bận,
  // mà chọn thêm ảnh vào cùng khung thì lượt đó xếp hàng sau, kể cả khi ít ảnh.
  const MAX = 10;
  const ZONE = '.file-upload-drop';                     // khung kéo-thả của Haravan
  const { PRODUCT } = HRV.SEL;                          // Ảnh sản phẩm (dùng chung, Q-20d)
  const MODAL = '[class*="hrv_modal_container"]';       // khung Chèn hình (tên class do Haravan tự sinh)
  const HOST = `${PRODUCT}, ${MODAL}`;                  // cả khung, để theo dõi trạng thái đang tải (H-8)
  const SEE_MS = 3000;    // chờ tối đa 3 giây để thấy Haravan bắt đầu tải (đo thật: ~10ms; đếm theo đồng hồ, Q-18)
  const IDLE_MS = 120000; // chờ tối đa 2 phút cho Haravan tải xong một đợt
  const REST_MS = 300;    // hết bận liên tục chừng này mới coi là xong đợt: vòng xoay có thể tắt thoáng qua rồi bật lại (v1.4.3)
  const IMG_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg|ico|heic|heif)$/i;
  const isImageFile = (f) => (f.type && f.type.startsWith('image/')) || IMG_EXT.test(f.name || '');
  const { until } = HRV;
  const log = HRV.ghi('Haravan Upload');
  let queue = Promise.resolve();
  const pending = []; // các lượt chọn ảnh chưa gửi xong, theo thứ tự chọn
  let failed = []; // các lượt bị dừng giữa chừng từ lúc hàng đợi bắt đầu: { job, text, kind, more, again };
  // more = số ảnh của các lượt đã xếp sau ở cùng khung nên cũng bỏ; again = sau đó người dùng đã chọn ảnh lại vào khung này
  let locked = false; // cờ chung (Q-17) đang do chính script này đặt: không đè, không gỡ cờ của script khác
  let stopReq = false; // người dùng bấm nút Dừng trên hộp tiến độ

  // Số ảnh mỗi đợt; 0 = không phải 2 khung đã biết, không can thiệp
  const batchSize = (zone) => (zone.closest(PRODUCT) ? MAX : zone.closest(MODAL) ? 1 : 0);

  // Haravan đang tải: vòng xoay ở ảnh sản phẩm, hoặc thẻ "Đang tải lên" trong khung Chèn hình
  const busy = (host) =>
    !!host.querySelector('.loading-fileupload') || host.innerText.includes('Đang tải lên');

  // Ghi nhận Haravan đang tải, kể cả khi bận rất ngắn giữa 2 lần kiểm.
  // seen = đã từng thấy bận; restAt = lúc bắt đầu thấy hết bận (0 = đang bận hoặc chưa biết)
  function watchBusy(host) {
    const w = { seen: false, restAt: 0 };
    const mo = new MutationObserver(() => {
      if ((!w.seen || w.restAt) && busy(host)) { w.seen = true; w.restAt = 0; }
    });
    mo.observe(host, { childList: true, subtree: true, characterData: true, attributes: true }); // attributes: phòng khi Haravan bật dấu hiệu bận bằng class / style
    w.stop = () => mo.disconnect();
    return w;
  }

  // true khi Haravan đã hết bận liên tục REST_MS
  function rested(host, w) {
    if (busy(host)) { w.restAt = 0; return false; }
    if (!w.restAt) w.restAt = Date.now();
    return Date.now() - w.restAt >= REST_MS;
  }

  // Chờ thấy Haravan bắt đầu tải rồi chờ tải xong (đếm theo đồng hồ thực Date.now, không bị lệch khi chuyển tab). Trả về:
  //   'ok'     = đã tải xong (hết bận liên tục REST_MS)
  //   'closed' = khung đã đóng trong lúc chờ, không biết đợt vừa gửi đã vào đủ chưa
  //   'unseen' = quá 3 giây không thấy Haravan bắt đầu tải (Haravan từ chối file, hoặc đã đổi dấu hiệu "đang tải")
  //   'late'   = quá 2 phút vẫn chưa xong
  async function waitIdle(host, w) {
    try {
      const started = await until(() => !host.isConnected || w.seen || busy(host), SEE_MS);
      if (!host.isConnected) return 'closed';
      if (!started) return 'unseen';
      const done = await until(() => !host.isConnected || rested(host, w), IDLE_MS);
      if (!host.isConnected) return 'closed';
      return done ? 'ok' : 'late';
    } finally {
      w.stop();
    }
  }

  // Trước khi gửi: Haravan còn đang tải ảnh của lượt trước (lượt nó tự xử lý) thì chờ xong. Trả false nếu quá 2 phút vẫn bận.
  // Bấm Dừng, đóng khung hay chuyển trang thì thôi chờ ngay (feed tự kiểm lại lý do)
  async function waitFree(host, path) {
    const w = watchBusy(host);
    try {
      return await until(() => stopReq || !host.isConnected || location.pathname !== path || rested(host, w), IDLE_MS);
    } finally {
      w.stop();
    }
  }

  // Dòng báo tiến độ ở góc trái dưới màn hình (nằm ngoài khung của Haravan)
  let box = null, boxText = null, stopBtn = null, hideTimer = 0;
  let last = null; // dòng báo gần nhất { text, kind }
  function show(text, kind) {
    last = { text, kind };
    if (!box || !box.isConnected) {
      box = document.createElement('div');
      box.className = 'hrv-upload-progress';
      box.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;max-width:440px;' +
        'padding:8px 12px;border-radius:6px;font:13px/1.4 system-ui,sans-serif;color:#fff;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:default;display:flex;align-items:center;gap:10px';
      box.title = 'Script Upload nhiều ảnh v' + VERSION;
      boxText = document.createElement('span');
      boxText.className = 'hrv-upload-msg';
      stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'hrv-upload-stop';
      stopBtn.textContent = 'Dừng';
      stopBtn.style.cssText = 'padding:2px 8px;border:1px solid rgba(255,255,255,.8);border-radius:4px;' +
        'background:#fff;color:#1e40af;font:600 12px/1.3 system-ui,sans-serif;cursor:pointer;flex-shrink:0';
      stopBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!e.isTrusted) return;
        stopReq = true;
        stopBtn.disabled = true;
        stopBtn.textContent = 'Đang dừng…';
      });
      box.append(boxText, stopBtn);
      box.addEventListener('click', () => { if (box.dataset.kind !== 'run') box.remove(); });
      document.body.appendChild(box);
    }
    clearTimeout(hideTimer);
    const k = kind || 'run';
    box.dataset.kind = k;
    box.style.background = { run: '#1e40af', done: '#15803d', warn: '#b45309', error: '#b91c1c' }[k];
    boxText.textContent = text + (k === 'error' ? '  ✕' : '');
    stopBtn.style.display = k === 'run' ? '' : 'none';
    if (k === 'run' && !stopReq) { stopBtn.disabled = false; stopBtn.textContent = 'Dừng'; }
    if (k === 'done' || k === 'warn') hideTimer = setTimeout(() => box.remove(), k === 'done' ? 4000 : 10000);
    if (k === 'warn' || k === 'error') log.warn(text);
  }

  // Gửi một lượt; trả true nếu gửi đủ, còn lại là đã dừng giữa chừng (đã báo lý do).
  // job: { zone, host, size, path, files, skipped } ghi lại ngay lúc người dùng chọn ảnh (khi tới lượt, khung có thể đã bị vẽ lại)
  async function feed({ zone, host, size, path, files, skipped }) {
    const name = host.matches(PRODUCT) ? 'Ảnh sản phẩm' : 'Chèn hình';
    const total = Math.ceil(files.length / size);
    const skipNote = skipped ? ` (bỏ qua ${skipped} file không phải ảnh)` : '';
    for (let i = 0, n = 1; i < files.length; i += size, n++) {
      const sent = `đã gửi ${i}/${files.length} ảnh`;
      if (!stopReq && location.pathname === path && host.isConnected && busy(host)) {
        show(`Đang chờ Haravan tải xong ảnh trước đó rồi mới gửi ${files.length - i} ảnh…`);
        if (!(await waitFree(host, path))) return show(`Haravan bận quá 2 phút với ảnh trước đó nên script dừng, chưa gửi ${files.length - i} ảnh. Kiểm tra mạng rồi chọn lại các ảnh đó.`, 'error');
      }
      if (stopReq) return show(`Đã dừng (${sent}).`, 'warn');
      // Admin Haravan chuyển trang không tải lại: khung ảnh có thể vẫn còn nhưng đã là của sản phẩm khác
      if (location.pathname !== path) return show(`Đã dừng vì trang đã chuyển (${sent}).`, 'warn');
      if (!host.isConnected) return show(`Đã dừng vì khung ${name} đã đóng (${sent}).`, 'warn');
      if (!zone.isConnected) zone = host.querySelector(ZONE); // Haravan vẽ lại khung
      if (!zone) return show(`Đã dừng vì không còn thấy khung tải ảnh (${sent}).`, 'warn');
      // Ảnh sản phẩm: sau khi tải, Haravan còn "xử lý ảnh" vài giây mỗi đợt (H-19) — ghi rõ để không tưởng script bị đứng
      show((size === 1 ? `Đang gửi ảnh ${n}/${total} cho Haravan…` : `Đang gửi đợt ${n}/${total} (${files.length} ảnh), chờ Haravan tải lên và xử lý ảnh…`) + skipNote);
      const dt = new DataTransfer();
      files.slice(i, i + size).forEach((f) => dt.items.add(f));
      const w = watchBusy(host);
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const result = await waitIdle(host, w);
      const sentNow = Math.min(i + size, files.length);
      const left = files.length - sentNow;
      const what = size === 1 ? `ảnh ${n}/${total}` : `đợt ${n}/${total}`;
      // Kiểm sau MỖI đợt, kể cả đợt cuối (v1.4.3): trang đổi hoặc khung đóng lúc đang chờ thì không biết đợt đó đã vào đủ chưa,
      // nên không được báo xanh "Đã gửi xong"
      const ngat = location.pathname !== path ? 'trang đã chuyển' : result === 'closed' ? `khung ${name} đã đóng` : '';
      if (ngat) return show(`Đã dừng vì ${ngat} khi đang chờ Haravan tải ${what} (đã gửi ${sentNow}/${files.length} ảnh). Kiểm tra ${what} đã vào đủ chưa.`, 'warn');
      if (result === 'ok') {
        if (stopReq && left) return show(`Đã dừng (đã gửi ${sentNow}/${files.length} ảnh).`, 'warn');
        continue;
      }
      // Gửi tiếp khi Haravan chưa xong (hoặc không biết đã xong chưa) thì thứ tự sẽ xáo (Q-13), nên dừng và báo
      if (result === 'late') {
        return show(left
          ? `Haravan tải quá 2 phút chưa xong nên script dừng. Còn ${left} ảnh cuối chưa gửi: kiểm tra mạng rồi chọn lại các ảnh đó.`
          : 'Haravan tải đợt cuối quá 2 phút chưa xong. Kiểm tra lại ảnh trước khi lưu.', 'error');
      }
      return show(`Không thấy Haravan bắt đầu tải ${what} nên script dừng. Kiểm tra ${what} đã vào chưa` +
        (left ? `; còn ${left} ảnh sau đó chưa gửi, chọn lại các ảnh đó.` : '.'), 'error');
    }
    show(`Đã gửi xong ${files.length} ảnh${skipNote}.`, 'done');
    return true;
  }

  // Hai lượt vào cùng một khung của cùng một trang: phải gửi lần lượt để giữ thứ tự
  const samePlace = (a, b) => a.path === b.path && a.size === b.size && (a.host === b.host || a.size === MAX); // Ảnh sản phẩm: khung có thể bị vẽ lại
  const failText = (f) => f.text + (f.more ? ` ${f.more} ảnh chọn thêm sau đó cũng chưa gửi.` : '');
  async function runJob(job) {
    if (job.dropped) return; // lượt trước ở cùng khung đã dừng, dòng báo đã tính cả ảnh của lượt này
    let ok = false;
    try { ok = await feed(job); } catch (err) {
      log.error(err);
      show('Script gặp lỗi nên đã dừng gửi ảnh. Xem Console (F12) và báo lại.', 'error');
    }
    if (ok === true) return;
    // Các lượt đã xếp hàng sau ở cùng khung cũng bỏ: gửi tiếp thì sai thứ tự. Lượt chọn từ lúc này trở đi là chọn lại, vẫn gửi
    const f = { job, text: last.text, kind: last.kind, more: 0, again: false };
    for (const j of pending) if (j !== job && !j.dropped && samePlace(j, job)) { j.dropped = true; f.more += j.files.length; }
    failed.push(f);
    if (f.more) show(failText(f), f.kind);
  }

  // Hàng đợi vừa hết: lượt nào bị dừng mà dòng báo đã bị lượt ở khung khác che thì báo lại, để không tưởng là đã gửi đủ
  function reportFailed() {
    const list = failed;
    failed = [];
    if (!list.length || (list.length === 1 && last.text === failText(list[0]))) return;
    show(list.map((f) => `Lượt trước (${f.job.size === MAX ? 'Ảnh sản phẩm' : 'Chèn hình'}${f.job.path === location.pathname ? '' : ', ở trang trước'}): ${failText(f)}` +
      (f.again ? ' Sau đó đã có lượt chọn khác vào khung này: xem ảnh đã đủ chưa rồi hãy chọn lại, để không bị trùng.' : '')).join(' '),
    list.some((f) => f.kind === 'error') ? 'error' : 'warn');
  }

  // Báo về lượt vừa chọn nhưng không nhận. Đang gửi lượt khác thì ghép vào dòng tiến độ, để nút Dừng vẫn còn
  function notice(text) {
    const run = pending.length && last && !last.kind && (last.run || last.text);
    if (!run) return show(text, 'warn');
    log.warn(text);
    show(`${run} · ${text}`);
    last.run = run; // dòng tiến độ gốc: báo thêm lần nữa thì không nối dài mãi
  }

  function intercept(e) {
    if (!e.isTrusted) return; // lượt do chính script gửi lại
    const zone = e.target.closest && e.target.closest(ZONE);
    const size = zone && batchSize(zone);
    if (!size) return; // không phải Ảnh sản phẩm hay khung Chèn hình
    const input = zone.querySelector('input[type="file"]');
    if (!input || !input.multiple) return;
    const files = e.type === 'drop' ? e.dataTransfer && e.dataTransfer.files : input.files;
    if (!files || !files.length) return;
    // Script khác (xóa nhiều ảnh) đang thao tác trên Ảnh sản phẩm: không nhận thêm ảnh lúc này, dù ít hay nhiều
    const other = HRV.dangKhoa();
    if (other && other !== 'upload' && zone.closest(PRODUCT)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      input.value = '';
      return notice('Script khác đang thao tác trên ảnh sản phẩm nên chưa nhận ảnh mới. Chờ xong rồi chọn lại ảnh.');
    }
    const place = { host: zone.closest(HOST), size, path: location.pathname };
    for (const f of failed) if (samePlace(f.job, place)) f.again = true;
    // Ít ảnh thì Haravan tự xử lý được, trừ khi phải chờ lượt trước (của script hoặc Haravan đang tải dở)
    if (files.length <= size && !pending.some((j) => samePlace(j, place)) && !busy(place.host)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const allFiles = [...files];
    const valid = allFiles.filter(isImageFile);
    const skipped = allFiles.length - valid.length;
    input.value = ''; // để chọn lại đúng các file đó lần sau vẫn được
    if (!valid.length) return notice(`Không có file ảnh hợp lệ nào (đã bỏ qua ${skipped} file không phải ảnh).`);
    const job = { zone, ...place, files: valid, skipped };
    if (!pending.length) stopReq = false;
    pending.push(job);
    if (HRV.khoa('upload')) locked = true;
    queue = queue
      .then(() => runJob(job))
      .catch((err) => log.error(err)) // hàng đợi không được kẹt, dù lỗi gì
      .finally(() => {
        pending.shift(); // luôn là job này: các lượt chạy đúng thứ tự xếp hàng
        if (pending.length) return;
        stopReq = false;
        if (locked) { locked = false; HRV.moKhoa('upload'); }
        reportFailed();
      });
  }

  // Tool này không có nút, nên Haravan đổi khung tải ảnh thì chỉ thấy là "không tự chia đợt nữa": tự khám để có dòng báo trong Console.
  // Nhịp này chỉ đọc trang, không đụng gì tới việc gửi ảnh.
  HRV.nhip(HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'khung tải Ảnh sản phẩm': `${PRODUCT} ${ZONE}` } }), { log, ms: 2000 });

  document.addEventListener('change', intercept, true);
  document.addEventListener('drop', intercept, true);
  // Đóng hoặc tải lại trang khi còn ảnh chưa gửi thì trình duyệt hỏi lại
  window.addEventListener('beforeunload', (e) => {
    if (!pending.length) return;
    e.preventDefault();
    e.returnValue = '';
  });
})();
