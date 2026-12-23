// ==UserScript==
// @name         Haravan - Upload nhiều ảnh cùng lúc
// @namespace    https://haravan.com/
// @version      1.4.3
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

  // ==HRV-LOI v1== Khối lõi dùng chung của các script Haravan. KHÔNG sửa tay ở đây:
  // sửa file loi/hrv-loi.js rồi chạy `node cong-cu/dong-bo-loi.js` để chép vào mọi script (test V5 tự kiểm).
  const HRV = (() => {
    const html = document.documentElement;
    const LOCK = 'data-hrv-busy'; // cờ chung giữa các script (Q-17): tên script đang thao tác hộ trên Haravan
    return {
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
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      // Gọi fn mỗi 100ms tới khi nó trả giá trị "có", tối đa ms. Đếm theo đồng hồ, không theo số vòng (Q-18).
      async until(fn, ms) {
        for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
          const v = fn();
          if (v) return v;
        }
        return fn();
      },
      // Cờ chung: dangKhoa() = tên script đang giữ cờ ('' nếu không ai giữ).
      // khoa(ten) chỉ đặt khi chưa ai giữ (trả true nếu vừa đặt); moKhoa(ten) chỉ gỡ cờ của chính ten.
      dangKhoa: () => html.getAttribute(LOCK) || '',
      khoa(ten) {
        if (html.hasAttribute(LOCK)) return false;
        html.setAttribute(LOCK, ten);
        return true;
      },
      moKhoa(ten) {
        if (html.getAttribute(LOCK) === ten) html.removeAttribute(LOCK);
      },
      // Trả về hàm kiểm: gọi trong vòng quét của script, trả true đúng 1 lần mỗi khi địa chỉ trang (pathname) đổi.
      // Admin Haravan chuyển trang không tải lại, nên script phải tự nhận ra.
      theoDoiTrang() {
        let trang = location.pathname;
        return () => {
          if (location.pathname === trang) return false;
          trang = location.pathname;
          return true;
        };
      },
      // Ghi Console có tiền tố tên script: ghi('Haravan Upload').warn('...')
      ghi: (ten) => ({
        warn: (...a) => console.warn(`[${ten}]`, ...a),
        error: (...a) => console.error(`[${ten}]`, ...a),
      }),
    };
  })();
  // ==/HRV-LOI==

  const VERSION = '1.4.3'; // Phải trùng @version ở trên (Q-8; test V2 tự kiểm)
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
  const MAX = 10;
  const ZONE = '.file-upload-drop';                     // khung kéo-thả của Haravan
  const PRODUCT = '.ui-product-photo';                  // Ảnh sản phẩm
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
  let active = 0; // số lượt chọn ảnh chưa gửi xong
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
      const done = await until(() => {
        if (!host.isConnected) return true;
        if (busy(host)) { w.restAt = 0; return false; }
        if (!w.restAt) w.restAt = Date.now();
        return Date.now() - w.restAt >= REST_MS;
      }, IDLE_MS);
      if (!host.isConnected) return 'closed';
      return done ? 'ok' : 'late';
    } finally {
      w.stop();
    }
  }

  // Dòng báo tiến độ ở góc trái dưới màn hình (nằm ngoài khung của Haravan)
  let box = null, boxText = null, stopBtn = null, hideTimer = 0;
  function show(text, kind) {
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

  // job: { zone, host, size, path, files, skipped } ghi lại ngay lúc người dùng chọn ảnh (khi tới lượt, khung có thể đã bị vẽ lại)
  async function feed({ zone, host, size, path, files, skipped }) {
    const name = host.matches(PRODUCT) ? 'Ảnh sản phẩm' : 'Chèn hình';
    const total = Math.ceil(files.length / size);
    const skipNote = skipped ? ` (bỏ qua ${skipped} file không phải ảnh)` : '';
    for (let i = 0, n = 1; i < files.length; i += size, n++) {
      const sent = `đã gửi ${i}/${files.length} ảnh`;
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
      return show('Script khác đang thao tác trên ảnh sản phẩm nên chưa nhận ảnh mới. Chờ xong rồi chọn lại ảnh.', 'warn');
    }
    if (files.length <= size) return; // Haravan tự xử lý được
    e.preventDefault();
    e.stopImmediatePropagation();
    const allFiles = [...files];
    const valid = allFiles.filter(isImageFile);
    const skipped = allFiles.length - valid.length;
    input.value = ''; // để chọn lại đúng các file đó lần sau vẫn được
    if (!valid.length) return show(`Không có file ảnh hợp lệ nào (đã bỏ qua ${skipped} file không phải ảnh).`, 'warn');
    const job = { zone, host: zone.closest(HOST), size, path: location.pathname, files: valid, skipped };
    if (!active) stopReq = false;
    active++;
    if (HRV.khoa('upload')) locked = true;
    queue = queue
      .then(() => feed(job))
      .catch((err) => {
        log.error(err);
        show('Script gặp lỗi nên đã dừng gửi ảnh. Xem Console (F12) và báo lại.', 'error');
      })
      .finally(() => {
        if (--active) return;
        stopReq = false;
        if (!locked) return;
        locked = false;
        HRV.moKhoa('upload');
      });
  }

  document.addEventListener('change', intercept, true);
  document.addEventListener('drop', intercept, true);
  // Đóng hoặc tải lại trang khi còn ảnh chưa gửi thì trình duyệt hỏi lại
  window.addEventListener('beforeunload', (e) => {
    if (!active) return;
    e.preventDefault();
    e.returnValue = '';
  });
})();
