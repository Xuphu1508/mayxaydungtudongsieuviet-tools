// ==UserScript==
// @name         Haravan - Điền ALT ảnh sản phẩm
// @namespace    https://haravan.com/
// @version      1.2.5
// @description  Điền ALT hàng loạt cho ảnh sản phẩm đã chọn (từ tên file hoặc ALT chung) và cho ảnh trong mô tả (tên sản phẩm).
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-alt-anh.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-alt-anh.user.js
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

  // ==HRV-CHON-ANH v1== Khối chọn ảnh dùng chung của tool ALT ảnh và tool Xóa nhiều ảnh (cần khối HRV-LOI đứng trước). KHÔNG sửa tay ở đây:
  // sửa file loi/hrv-chon-anh.js rồi chạy `node cong-cu/dong-bo-loi.js` để chép vào 2 script đó (test V5 tự kiểm).
  // Khối này chỉ lo việc chọn; không bấm nút nào của Haravan, không ghi, không xóa.
  const CHON = (() => {
    const { PRODUCT, ITEM } = HRV.SEL;
    const picked = new Set(); // id ô ảnh đã chọn: "<src>#<thứ tự trong các ô cùng src>" (chọn riêng được 2 ô trùng file)
    let anchor = '';          // mốc cho Shift+bấm: id của ô vừa bấm thường gần nhất (theo ảnh, không theo vị trí); '' = chưa có mốc
    const product = () => document.querySelector(PRODUCT);
    const key = (item) => { const img = item.querySelector('img'); return (img && img.getAttribute('src')) || ''; };
    const items = () => { const p = product(); return p ? [...p.querySelectorAll(ITEM)].filter((it) => key(it)) : []; };
    // Gắn chỉ số thứ tự trong nhóm cùng src cho từng ô ảnh, để 2 ô trùng file có id riêng
    const slots = (list = items()) => {
      const seen = new Map();
      return list.map((it) => {
        const src = key(it), thu = seen.get(src) || 0;
        seen.set(src, thu + 1);
        return { it, src, thu, id: `${src}#${thu}` };
      });
    };
    const doi = (id) => { picked.has(id) ? picked.delete(id) : picked.add(id); };
    // Bấm vào một ô ảnh; trả true nếu lựa chọn đã được xử lý
    function bam(item, shift) {
      const sl = slots();
      const bi = sl.findIndex((s) => s.it === item);
      if (bi < 0) return false;
      const ai = anchor ? sl.findIndex((s) => s.id === anchor) : -1; // ô mốc còn trên trang không (theo src + thứ tự)
      if (shift && ai >= 0) { // cả dải từ mốc tới ô vừa bấm nhận trạng thái của ô mốc; mốc giữ nguyên
        const on = picked.has(anchor);
        for (let i = Math.min(ai, bi); i <= Math.max(ai, bi); i++) on ? picked.add(sl[i].id) : picked.delete(sl[i].id);
      } else { // bấm thường (hoặc Shift khi chưa có mốc / mốc đã mất): đổi trạng thái ô này, ô này thành mốc
        doi(sl[bi].id);
        anchor = sl[bi].id;
      }
      return true;
    }
    return {
      picked, product, key, items, slots,
      boMoc() { anchor = ''; },
      chonHet() { anchor = ''; for (const s of slots()) picked.add(s.id); },
      boHet() { anchor = ''; picked.clear(); },
      daoChon() { anchor = ''; for (const s of slots()) doi(s.id); },
      // Ảnh không còn trên trang thì bỏ khỏi danh sách chọn
      boAnhMat(sl) {
        const live = new Set(sl.map((s) => s.id));
        for (const id of [...picked]) if (!live.has(id)) picked.delete(id);
      },
      // Gắn / gỡ thuộc tính mark trên từng ô ảnh cho khớp lựa chọn; on = false thì gỡ hết
      danhDau(mark, on, sl) {
        const p = product(), idByEl = new Map(sl.map((s) => [s.it, s.id]));
        if (p) for (const it of p.querySelectorAll(ITEM)) it.toggleAttribute(mark, on && picked.has(idByEl.get(it)));
      },
      // mode() khác '' : lượt bấm / kéo thật của người dùng lên ô ảnh bị chặn, không tới Haravan (không kéo đổi chỗ, không mở nút nào).
      // mode() là 'pick': bấm vào ảnh là chọn / bỏ chọn, xong thì gọi doiChon(). Lượt bấm của chính script (không isTrusted) thì cho qua.
      nghe(mode, doiChon) {
        const guard = (e) => {
          if (!mode() || !e.isTrusted) return;
          const item = e.target.closest && e.target.closest(ITEM);
          if (!item || !item.closest(PRODUCT)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (mode() === 'pick' && e.type === 'click' && key(item) && bam(item, e.shiftKey)) doiChon();
        };
        for (const type of ['click', 'dblclick', 'mousedown', 'pointerdown', 'dragstart']) document.addEventListener(type, guard, true);
      },
    };
  })();
  // ==/HRV-CHON-ANH==

  const VERSION = '1.2.5'; // Phải trùng @version ở trên (Q-8; test V6 tự kiểm)
  const RUNNING = 'data-hrv-alt-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan ALT ảnh', VERSION)) return;

  // Script không gọi máy chủ; chỉ bấm hộ nút ALT, ô nhập và nút Lưu của Haravan. Có thanh nút nghỉ, chế độ chọn ảnh,
  // máy điền (dien) với khóa phím, nút "Điền từ tên file", nút "Áp dụng cho N ảnh" (ALT chung, có thể kèm số thứ tự).
  // Phần A (tự điền ảnh vừa tải lên) đã bỏ ở v1.1.0 theo yêu cầu của anh (13/12/2026).
  // v1.1.0 thêm: giữ Shift bấm để chọn cả dải ảnh; nút "✏️ ALT ảnh mô tả" ghi ALT = tên sản phẩm cho ảnh trong mô tả (Q-22).
  // Selector của Haravan: khai hết ở đây, mỗi cái ghi mã H-x đã đo trên Haravan thật (CHECKLIST Phần 4a)
  // Selector dùng chung với tool khác lấy từ HRV.SEL trong khối lõi (Q-20d)
  const { PRODUCT, ITEM, PHOTO_BOX, OVERLAY, ACTION, HEAD, DIALOG, DIALOG_TITLE_EL, NAME, EDITOR_WRAP } = HRV.SEL;
  const MODE = 'data-hrv-alt-mode';    // gắn lên <html>: pick = đang chọn, run = đang điền
  const DEL_MODE = 'data-hrv-del-mode'; // của script xóa (chỉ đọc)
  const MARK = 'data-hrv-alt';         // gắn lên ô ảnh đã chọn
  const DIALOG_TITLE = 'Chỉnh sửa mô tả'; // (H-13)
  const ALT_LABEL = 'ALT'; // chữ trên nút thứ 2 của ô ảnh (H-13)
  const DIALOG_INPUT = '.modal-body input[type="text"]'; // phải đúng 1 ô (H-13)
  const DIALOG_SAVE = '.modal-footer .btn-primary'; // (H-13)
  const CK_FAKE = 'data-cke-realelement';     // ảnh giả CKEditor dùng thay iframe / object (H-14); class cke_* cũng là đồ của CKEditor
  const CK_CLASS = /(^|\s)cke_/;             // class của đồ CKEditor tự chèn vào nội dung (H-14)
  const TOAST = '.notification-fluid';   // thông báo kết quả, hiện ở giữa đáy màn hình (H-13)
  const TOAST_ERR = '.notification-flash.notification-error'; // (H-13)
  const MAX_ALT = 125;   // máy chủ chỉ nhận ALT tới khoảng 125 ký tự (H-13)
  const MAX_CHUNG = 120; // ô ALT chung (chừa chỗ cho số thứ tự)
  const OPEN_MS = 3000, SAVE_MS = 15000;     // chờ hộp mở / chờ lưu xong
  const OPEN_STEP = 30;                      // nhịp kiểm lúc chờ hộp mở (chỉ để thấy hộp sớm hơn; các mốc chờ Haravan giữ nguyên, Q-21)
  const ARM_MS = 5000, DOUBLE_MS = 500;      // xác nhận ghi đè: hạn bấm lần 2 / bấm đúp không tính
  const STALL_MS = 20000;                    // không xong thêm ảnh nào trong chừng này thì tự dừng
  const ERR_WAIT_MS = 1500, ERR_CLEAR_MS = 5000; // chờ thông báo lỗi lộ ra sau ảnh cuối / chờ thông báo lỗi cũ tắt
  const log = HRV.ghi('Haravan ALT ảnh');

  const pageChanged = HRV.theoDoiTrang();
  let armedAt = 0, armedSig = '', armedKind = ''; // lần bấm đầu (nút nào, việc gì) khi phải xác nhận ghi đè
  let nghiPath = '';   // trang đã có lượt lưu bị từ chối: ở trang này không bỏ qua ảnh "đã đúng chữ" nữa (alt trên trang đổi cả khi lưu hỏng, H-13)
  let stopReq = false; // người dùng bấm "Dừng"
  let stopBtn = null;
  let mode = '';     // '' | 'pick' | 'run'
  const { picked, product, key, items, slots } = CHON; // khối chọn ảnh dùng chung: picked = id "<src>#<thứ tự>" của các ô đang chọn
  let note = null;   // { text, kind } dòng báo trên thanh
  let ui = null;     // các nút / ô của chế độ chọn (giữ nguyên phần tử khi thanh vẽ lại)
  let bar = null, sig = '';

  // ALT trống: ảnh chưa có ALT thì img không có thuộc tính alt (H-13); alt chỉ toàn dấu cách cũng tính là trống
  const isEmpty = (img) => (img.getAttribute('alt') || '').trim() === '';
  const delActive = () => !!document.documentElement.getAttribute(DEL_MODE); // script xóa đang chọn / xóa

  const style = document.createElement('style');
  style.textContent = `
    [${MODE}] ${PRODUCT} ${ITEM} { cursor: pointer; }
    [${MODE}] ${PRODUCT} ${OVERLAY} { display: none !important; }
    ${PRODUCT} ${ITEM}[${MARK}] ${PHOTO_BOX} { position: relative; }
    ${PRODUCT} ${ITEM}[${MARK}] ${PHOTO_BOX}::after { content: '✓'; position: absolute; inset: 0; z-index: 2; pointer-events: none;
      display: flex; align-items: center; justify-content: center; border: 3px solid #2563eb; background: rgba(37, 99, 235, .3);
      color: #fff; font: bold 32px/1 system-ui, sans-serif; text-shadow: 0 0 4px #1e3a8a; }
    .hrv-alt-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font: 13px/1.4 system-ui, sans-serif; }
    [${MODE}] .hrv-alt-bar { position: sticky; top: 56px; z-index: 20; background: #fff; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; box-shadow: 0 1px 3px rgba(0, 0, 0, .08); }
    .hrv-alt-preview { color: #4b5563; font-size: 12px; font-style: italic; }
    .hrv-alt-bar button, .hrv-alt-desc button { padding: 4px 10px; border: 1px solid #c4cdd5; border-radius: 4px; background: #fff; color: #212b36; cursor: pointer; font: inherit; white-space: nowrap; }
    .hrv-alt-br { flex-basis: 100%; height: 0; }
    .hrv-alt-bar button:disabled, .hrv-alt-desc button:disabled { opacity: .5; cursor: default; }
    .hrv-alt-bar label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
    .hrv-alt-bar input.hrv-alt-text { min-width: 200px; padding: 3px 6px; border: 1px solid #c4cdd5; border-radius: 4px; font: inherit; }
    .hrv-alt-count, .hrv-alt-desc-count { color: #b45309; }
    .hrv-alt-hint { color: #6b7280; }
    .hrv-alt-desc { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0; font: 13px/1.4 system-ui, sans-serif; }
    .hrv-alt-bar [data-kind="done"], .hrv-alt-desc [data-kind="done"] { color: #15803d; }
    .hrv-alt-bar [data-kind="warn"], .hrv-alt-desc [data-kind="warn"] { color: #b45309; }
    .hrv-alt-bar [data-kind="error"], .hrv-alt-desc [data-kind="error"] { color: #b91c1c; }
    .hrv-alt-bar [data-kind="run"] { color: #1e40af; }
    .hrv-alt-banner { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483000; padding: 10px 18px; display: flex; align-items: center; gap: 14px;
      border-radius: 6px; background: #1e40af; color: #fff; font: 600 15px/1.4 system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0, 0, 0, .35); pointer-events: auto; }
    .hrv-alt-banner button { padding: 4px 12px; border: 1px solid #fff; border-radius: 4px; background: #fff; color: #1e40af; cursor: pointer; font: inherit; }
  `;
  document.head.appendChild(style);

  // Nút Dừng: một cái trên thanh, một cái trong banner (hộp ALT của Haravan mở thì lớp phủ che cả thanh, H-13); cùng một việc
  function makeStop(inBanner) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hrv-alt-stop';
    b.textContent = 'Dừng';
    b.addEventListener('mousedown', (e) => { if (e.isTrusted) e.preventDefault(); });
    b.addEventListener('click', (e) => { if (e.isTrusted) stopReq = true; });
    if (inBanner) { // lượt bấm lên banner không nổi bọt lên trang Haravan (hộp ALT không bị đóng nhầm vì "bấm ra ngoài")
      for (const ev of ['mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) b.addEventListener(ev, (e) => { if (e.isTrusted) e.stopPropagation(); });
    }
    return b;
  }

  function setMode(m, keep) { // keep: về chế độ chọn mà giữ nguyên lựa chọn và ô ALT chung (sau khi máy điền dừng)
    mode = m;
    armedAt = 0;
    CHON.boMoc();
    if (m === 'pick' && !keep) {
      picked.clear();
      slots().forEach((s) => { if (isEmpty(s.it.querySelector('img'))) picked.add(s.id); }); // chọn sẵn các ảnh chưa có ALT
      ui = null;
    } else if (!m) {
      picked.clear();
      ui = null;
    }
    m ? document.documentElement.setAttribute(MODE, m) : document.documentElement.removeAttribute(MODE);
  }

  function say(text, kind) { note = text ? { text, kind } : null; syncBanner(); }

  // ALT từ tên file (Spec mục 6); '' nếu sau khi làm sạch không còn chữ cái nào
  const HASH = /_[0-9a-f]{32}(?:_(?:large|compact|thumb|grande|medium|small|master|icon|pico|\d+x\d+))?/gi;
  function altTuTenFile(src) {
    let t = String(src).split('/').pop().split('?')[0];
    try { t = decodeURIComponent(t); } catch (e) { /* giữ nguyên */ }
    t = t.replace(/\.[0-9a-z]+$/i, '');
    for (let prev = ''; prev !== t;) { prev = t; t = t.replace(HASH, ''); }
    t = t.replace(/[-_\s]+/g, ' ').trim();
    return /\p{L}/u.test(t) ? t : '';
  }
  // Cắt chữ (đã gọn dấu cách) còn tối đa max ký tự, ở dấu cách cuối cùng trong max ký tự đầu (hoặc đúng sau ký tự thứ max); không có dấu cách thì cắt cứng
  function catChu(t, max) {
    if (t.length <= max) return t;
    const cut = t.lastIndexOf(' ', max);
    return (cut > 0 ? t.slice(0, cut) : t.slice(0, max)).trim();
  }
  // Máy chủ bỏ chữ dạng <thẻ> và chỉ nhận tới MAX_ALT ký tự: làm sạch trước để ALT trên trang và trên máy chủ giống nhau
  function lamSach(text) {
    return catChu(String(text).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(), MAX_ALT);
  }
  // Thông báo lỗi của Haravan đang hiện (H-13): alt trên trang đổi cả khi máy chủ từ chối, lỗi chỉ lộ ra ở đây
  function loiDangHien() {
    const t = document.querySelector(TOAST);
    return !!t && t.getBoundingClientRect().height > 0 && !!t.querySelector(TOAST_ERR);
  }
  const otherLock = () => { const l = HRV.dangKhoa(); return !!l && l !== 'alt'; };

  // Danh sách việc: mỗi ô ảnh đang chọn mà ra được ALT; thu = thứ tự của ô trong các ô cùng src.
  // altFor(src, n) cho ALT của ô đang chọn thứ n (đếm từ 1, theo thứ tự trên trang, mỗi ô một số kể cả ô trùng src); '' = bỏ qua.
  // over = số ô đang có ALT khác chữ sắp ghi; sig = dấu của việc sắp làm (kind + lựa chọn + chữ sẽ ghi + ALT sẽ bị ghi đè)
  function build(kind, altFor) {
    const jobs = [], parts = [];
    let skipped = 0, over = 0, n = 0;
    for (const { it, src, thu, id } of slots()) {
      if (!picked.has(id)) continue;
      const alt = lamSach(altFor(src, ++n));
      if (!alt) { skipped++; continue; }
      jobs.push({ src, thu, id, alt });
      const cur = (it.querySelector('img').getAttribute('alt') || '').trim();
      const ow = !!cur && cur !== alt; // ghi đè ALT sẵn có thì phải bấm lần nữa
      if (ow) over++;
      parts.push(`${id}=${alt}${ow ? '<' + cur : ''}`);
    }
    return { jobs, skipped, over, sig: kind + '|' + parts.join('\n') };
  }
  const plan = () => build('fill', (src) => altTuTenFile(src)); // "Điền từ tên file"
  function planChung() { // "Áp dụng cho N ảnh": cùng một chữ, thêm " 1", " 2"… nếu tích số thứ tự
    // Cắt ô ALT chung còn MAX_CHUNG ký tự trước khi thêm số, để số thứ tự không bao giờ bị lamSach cắt mất
    const base = ui ? catChu(ui.text.value.replace(/\s+/g, ' ').trim(), MAX_CHUNG) : '', num = !!ui && ui.num.checked;
    return build('chung', (src, n) => (lamSach(base) ? (num ? base + ' ' + n : base) : ''));
  }
  const planOf = (kind) => (kind === 'chung' ? planChung() : plan());
  // Lần bấm đầu còn hiệu lực khi chưa quá hạn và việc sắp làm (ảnh chọn, chữ ghi, ALT bị ghi đè) y như lúc xin xác nhận
  const armed = () => !!armedAt && Date.now() - armedAt <= ARM_MS && armedSig === planOf(armedKind).sig;
  const nChon = () => slots().filter((s) => picked.has(s.id)).length; // số ô đang chọn (mỗi ô tính riêng)

  // Các nút / ô của chế độ chọn: tạo một lần mỗi lần vào chế độ, vẽ lại thanh chỉ đổi nhãn nút (ô gõ không mất con trỏ)
  function makeUi() {
    const btn = (fn) => {
      const b = document.createElement('button');
      b.type = 'button'; // nằm trong form của Haravan thì không gửi form
      b.addEventListener('mousedown', (e) => { if (e.isTrusted) e.preventDefault(); }); // bấm nút không cướp con trỏ đang ở ô khác (mô tả sản phẩm)
      b.addEventListener('click', (e) => { if (e.isTrusted) { fn(); paint(); } });
      return b;
    };
    const text = document.createElement('input');
    text.type = 'text';
    text.className = 'hrv-alt-text';
    text.maxLength = MAX_CHUNG;
    const nameEl = document.querySelector(NAME);
    text.value = nameEl ? catChu(nameEl.textContent.replace(/\s+/g, ' ').trim(), MAX_CHUNG) : ''; // gán .value không bị maxLength giới hạn nên tự cắt
    text.addEventListener('input', () => { snap(); refresh(); });
    for (const ev of ['focus', 'keyup', 'click', 'select']) text.addEventListener(ev, snap);
    const num = document.createElement('input');
    num.type = 'checkbox';
    num.className = 'hrv-alt-num';
    num.checked = true;
    num.addEventListener('change', refresh);
    const prevFill = document.createElement('span');
    prevFill.className = 'hrv-alt-preview hrv-alt-prev-fill';
    const prevChung = document.createElement('span');
    prevChung.className = 'hrv-alt-preview hrv-alt-prev-chung';
    return {
      all: btn(() => { nChon() === slots().length ? CHON.boHet() : CHON.chonHet(); say(''); }),
      invert: btn(() => { CHON.daoChon(); say(''); }),
      fill: btn(() => launch('fill')),
      apply: btn(() => launch('chung')),
      exit: btn(() => { setMode(''); say(''); }),
      text, num, prevFill, prevChung,
    };
  }
  // Bấm nút hành động: ghi đè ALT sẵn có thì lần 1 chỉ xin xác nhận, lần 2 (sau ≥ 0,5 giây, trong ARM_MS, việc y hệt) mới chạy
  function launch(kind) {
    if (mode !== 'pick' || otherLock()) return;
    const pl = planOf(kind);
    if (!pl.jobs.length) { if (kind === 'fill' && pl.skipped) say('Không có tên file nào dùng được để làm ALT.', 'warn'); return; }
    if (pl.over && !(armedKind === kind && armed())) { armedAt = Date.now(); armedSig = pl.sig; armedKind = kind; return; } // lần 1
    if (pl.over && Date.now() - armedAt < DOUBLE_MS) return; // bấm đúp không tính
    armedAt = 0;
    say('');
    dien(pl.jobs, pl.skipped);
  }
  // Nhớ con trỏ của ô ALT chung: thanh bị gỡ / vẽ lại thì ô mất focus, vẽ xong trả lại đúng chỗ
  let caret = null; // { a, b } khi ô đang có con trỏ
  function snap() {
    if (!ui || !ui.text.isConnected) return; // đã bị gỡ khỏi trang: giữ lần nhớ cuối
    caret = document.activeElement === ui.text ? { a: ui.text.selectionStart, b: ui.text.selectionEnd } : null;
  }
  function restoreCaret() {
    if (!caret || !ui || !ui.text.isConnected || document.activeElement === ui.text) return;
    ui.text.focus();
    ui.text.setSelectionRange(caret.a, caret.b);
  }
  // Cập nhật nhãn và trạng thái mờ của các nút chế độ chọn (chỉ ghi khi khác, để thanh không bị ghi lại vô ích)
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const setOff = (el, v) => { if (el.disabled !== v) el.disabled = v; };
  function refresh() {
    if (!ui) return;
    const n = nChon(), total = items().length;
    setText(ui.all, total && n === total ? 'Bỏ chọn tất cả' : 'Chọn tất cả');
    setText(ui.invert, 'Đảo chọn');
    setOff(ui.invert, !total);
    const other = otherLock();
    if (armedAt && !armed()) armedAt = 0; // quá hạn hoặc việc sắp làm đã đổi (ảnh chọn, chữ, ALT bị ghi đè): phải bấm lại từ đầu
    const plFill = plan(), plChung = planChung();
    const ask = armedAt ? (armedKind === 'chung' ? plChung.over : plFill.over) : 0;
    setText(ui.fill, armedAt && armedKind === 'fill' ? `Bấm lần nữa: ghi đè ALT của ${ask} ảnh` : `Điền từ tên file (${n} ảnh)`);
    setOff(ui.fill, !n || other);
    setText(ui.prevFill, plFill.jobs.length ? `VD: "${plFill.jobs[0].alt}"` : '');
    setText(ui.apply, armedAt && armedKind === 'chung' ? `Bấm lần nữa: ghi đè ALT của ${ask} ảnh` : `Áp dụng cho ${n} ảnh`);
    setOff(ui.apply, !n || !lamSach(ui.text.value) || other);
    setText(ui.prevChung, plChung.jobs.length ? `VD: "${plChung.jobs[0].alt}"` : '');
  }

  const kham = HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'khung Hình ảnh sản phẩm': PRODUCT, 'khung soạn thảo mô tả': EDITOR_WRAP, 'tên sản phẩm': NAME } });

  // Chạy theo HRV.nhip (ngay khi chuyển trang và mỗi 0,5 giây): admin Haravan chuyển trang và vẽ lại không báo trước.
  // Thanh chỉ được vẽ lại khi trạng thái đổi, để nút / ô tích đang bấm dở không bị thay.
  function paint() {
    kham();
    if (bar && bar.isConnected) snap(); // trước khi đụng vào thanh; thanh đã bị gỡ thì giữ lần nhớ cuối
    if (locked) { attachLock(); syncBanner(); }
    if (pageChanged()) { // sang trang khác trong admin: lựa chọn và dòng báo của trang trước không còn đúng
      if (mode === 'pick') setMode('');
      say('');
      dMsg = null; dArmAt = 0;
      nghiPath = ''; // rời sản phẩm thì bỏ cờ nghi ngờ lỗi lưu của trang cũ
    }
    try { paintDesc(); } catch (err) { log.errorOnce(err); }
    const p = HRV.trang.sanPham() && product();
    if (!p) { // rời trang sản phẩm
      if (mode === 'pick') setMode('');
      if (bar) bar.remove();
      sig = '';
      return;
    }
    if (mode === 'pick' && delActive()) { setMode(''); say(''); } // script xóa vào việc thì thoát (loại trừ nhau)
    const list = items();
    const sl = slots(list);
    if (mode === 'pick') CHON.boAnhMat(sl);
    CHON.danhDau(MARK, !!mode, sl);
    const empty = list.filter((it) => isEmpty(it.querySelector('img'))).length;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'hrv-alt-bar';
      bar.title = 'Script ALT ảnh v' + VERSION;
    }
    if (!bar.isConnected) { // đặt cuối phần tiêu đề "Hình ảnh sản phẩm"; không có thì đặt ngay trên khung ảnh
      const head = p.parentElement && p.parentElement.querySelector(HEAD);
      head ? head.appendChild(bar) : p.before(bar);
      sig = '';
    }
    const next = [mode, note && note.kind + note.text, mode === 'pick' ? otherLock() : mode ? '' : [list.length, empty, delActive()].join(',')].join('|');
    if (next !== sig) {
      sig = next;
      bar.textContent = '';
      if (mode === 'pick') {
        if (!ui) ui = makeUi();
        const lbl = document.createElement('label');
        lbl.append('ALT chung:', ui.text);
        const numLbl = document.createElement('label');
        numLbl.append(ui.num, 'Thêm số thứ tự');
        // Hàng cố định: mỗi nút hành động đứng đầu hàng của nó, nên bấm lần 1 chữ nút dài ra cũng không làm nó nhảy chỗ (bấm lần 2 trúng đúng nút)
        const br = () => { const e = document.createElement('span'); e.className = 'hrv-alt-br'; return e; };
        const hint = document.createElement('span');
        hint.className = 'hrv-alt-hint';
        hint.textContent = 'Giữ Shift để chọn cả dải ảnh. Bấm Esc để thoát.';
        bar.append(ui.all, ui.invert, br(), ui.fill, ui.prevFill, br(), lbl, numLbl, br(), ui.apply, ui.exit, ui.prevChung, hint);
        setText(ui.exit, 'Thoát');
        if (otherLock()) {
          const w = document.createElement('span');
          w.className = 'hrv-alt-wait';
          w.dataset.kind = 'warn';
          w.textContent = 'Script khác đang thao tác trên ảnh sản phẩm, chờ xong mới sửa ALT được.';
          bar.appendChild(w);
        }
      } else if (mode === 'run') {
        if (!stopBtn) stopBtn = makeStop();
        bar.appendChild(stopBtn);
      } else {
        const start = document.createElement('button');
        start.type = 'button';
        start.textContent = '✏️ Sửa ALT';
        start.disabled = !list.length || delActive();
        start.addEventListener('click', (e) => { if (e.isTrusted) { setMode('pick'); say(''); paint(); } });
        bar.appendChild(start);
        if (empty) {
          const n = document.createElement('span');
          n.className = 'hrv-alt-count';
          n.textContent = empty + ' ảnh chưa có ALT';
          bar.appendChild(n);
        }
      }
      if (note) {
        const s = document.createElement('span');
        s.className = 'hrv-alt-note';
        s.dataset.kind = note.kind;
        s.textContent = note.text;
        bar.appendChild(s);
      }
    }
    refresh();
    restoreCaret();
  }

  // ---- ALT ảnh mô tả (Q-22): ghi thẳng thuộc tính alt của ảnh trong CKEditor của mô tả; không gọi máy chủ, không setData (H-3) ----
  // Lưu khi anh bấm Cập nhật. Một lượt bấm = saveSnapshot → đổi alt → saveSnapshot → change, nên một lần Ctrl+Z trả đủ ALT cũ (H-14).
  let dBar = null, dBtn = null, dCount = null, dNote = null;
  let dMsg = null;                 // { text, kind } dòng báo của thanh mô tả
  let dArmAt = 0, dArmSig = '';    // lần bấm đầu khi phải xác nhận ghi đè ALT viết tay
  function ckEditor() { // null = khung soạn thảo chưa dùng được (chưa tải, đang ở chế độ khác, đang mở hộp thoại như "Mã HTML")
    try {
      const ck = window.CKEDITOR, ed = HRV.editorMoTa();
      if (!ed || ed.mode !== 'wysiwyg') return null;
      if (ck.dialog && ck.dialog.getCurrent && ck.dialog.getCurrent()) return null;
      const body = ed.editable && ed.editable();
      return body && body.$ ? ed : null;
    } catch (e) { log.errorOnce(e); return null; } // CKEditor đang dựng dở hoặc đã đổi API: coi như chưa sẵn sàng, có ghi Console
  }
  // Việc sắp làm: ảnh thật trong mô tả (bỏ ảnh giả của CKEditor), chia ra ảnh trống và ảnh có ALT khác tên sản phẩm.
  // Lấy lại từ editor mỗi lần gọi: sau undo CKEditor thay nút ảnh bằng nút mới (H-14), không giữ tham chiếu qua các lượt.
  function descPlan(ed) {
    const el = document.querySelector(NAME);
    const name = el ? lamSach(el.textContent) : '';
    const imgs = [...ed.editable().$.querySelectorAll('img')].filter((i) => !i.hasAttribute(CK_FAKE) && !CK_CLASS.test(i.className || ''));
    const empty = imgs.filter(isEmpty);
    const other = imgs.filter((i) => !isEmpty(i) && i.getAttribute('alt') !== name);
    return { name, imgs, empty, other, sig: name + '\n' + other.map((i) => i.getAttribute('alt')).join('\n') };
  }
  function descWrite(ed, list, name) {
    ed.fire('saveSnapshot');
    for (const img of list) img.setAttribute('alt', name);
    ed.fire('saveSnapshot');
    ed.fire('change'); // để Haravan biết nội dung đã đổi
  }
  function descClick() {
    const bao = (text, kind) => { dMsg = text ? { text, kind } : null; };
    const xong = (k) => bao(`Đã điền ALT cho ${k} ảnh trong mô tả. Bấm Cập nhật để lưu.`, 'done');
    if (mode) { dArmAt = 0; return bao('Đang chọn ảnh sản phẩm, bấm Thoát trước rồi bấm lại.', 'warn'); } // v1.2.2: chính tool này, không phải "script khác"
    if (HRV.dangKhoa()) { dArmAt = 0; return bao('Script khác đang thao tác, chờ xong rồi bấm lại.', 'warn'); }
    const ed = ckEditor();
    if (!ed) { dArmAt = 0; return bao('Khung soạn thảo chưa sẵn sàng, chờ một chút rồi bấm lại.', 'warn'); }
    try {
      const pl = descPlan(ed);
      if (!pl.name) { dArmAt = 0; return bao('Chưa có tên sản phẩm nên chưa điền được ALT.', 'warn'); }
      if (pl.empty.length) { // lần bấm nào cũng chỉ điền ảnh trống trước; còn ảnh mang ALT khác thì xin xác nhận
        descWrite(ed, pl.empty, pl.name);
        xong(pl.empty.length);
        dArmAt = pl.other.length ? Date.now() : 0;
        dArmSig = pl.sig;
        return;
      }
      if (!pl.other.length) { dArmAt = 0; return bao('Mọi ảnh trong mô tả đã có ALT đúng tên sản phẩm.', 'done'); }
      if (dArmAt && Date.now() - dArmAt <= ARM_MS && dArmSig === pl.sig) { // lần 2: việc y hệt lúc xin xác nhận
        if (Date.now() - dArmAt < DOUBLE_MS) return; // bấm đúp không tính
        descWrite(ed, pl.other, pl.name);
        dArmAt = 0;
        return xong(pl.other.length);
      }
      dArmAt = Date.now(); // lần 1: chỉ xin xác nhận
      dArmSig = pl.sig;
      bao('');
    } catch (err) {
      log.error(err);
      dArmAt = 0;
      bao('Script gặp lỗi nên chưa điền ALT ảnh mô tả. Xem Console (F12) và báo lại.', 'error');
    }
  }
  function paintDesc() {
    const wrap = HRV.trang.sanPham() && document.querySelector(EDITOR_WRAP);
    if (!wrap) { if (dBar) dBar.remove(); dArmAt = 0; dMsg = null; return; }
    if (!dBar) {
      dBar = document.createElement('div');
      dBar.className = 'hrv-alt-desc';
      dBar.title = 'Script ALT ảnh v' + VERSION;
      dBtn = document.createElement('button');
      dBtn.type = 'button';
      dBtn.addEventListener('mousedown', (e) => { if (e.isTrusted) e.preventDefault(); }); // không cướp con trỏ đang ở khung soạn thảo
      dBtn.addEventListener('click', (e) => { if (e.isTrusted) { descClick(); try { paintDesc(); } catch (err) { log.error(err); } } });
      dCount = document.createElement('span');
      dCount.className = 'hrv-alt-desc-count';
      dNote = document.createElement('span');
      dNote.className = 'hrv-alt-desc-note';
      dBar.append(dBtn, dCount, dNote);
    }
    if (dBar.nextElementSibling !== wrap) wrap.before(dBar); // ngay trên khung soạn thảo (Q-20g); bị Haravan gỡ thì đặt lại
    const ed = ckEditor();
    let label = '✏️ ALT ảnh mô tả', count = '', off = false;
    if (ed) {
      const pl = descPlan(ed);
      count = !pl.imgs.length ? 'Mô tả chưa có ảnh' : pl.empty.length ? pl.empty.length + ' ảnh mô tả chưa có ALT' : 'Ảnh mô tả đã có ALT';
      off = !pl.imgs.length;
      if (dArmAt && (Date.now() - dArmAt > ARM_MS || dArmSig !== pl.sig)) dArmAt = 0; // quá hạn, hoặc tên / ALT viết tay đã đổi
      if (dMsg && dMsg.kind === 'done' && pl.empty.length) dMsg = null; // anh vừa Ctrl+Z hoặc chèn ảnh mới: câu "Đã điền…" không còn đúng
      if (dArmAt) label = `Bấm lần nữa: ghi đè ALT của ${pl.other.length} ảnh mô tả`;
    } else dArmAt = 0;
    setText(dBtn, label);
    setOff(dBtn, off);
    setText(dCount, count);
    setText(dNote, dMsg ? dMsg.text : '');
    const kind = dMsg ? dMsg.kind : '';
    if ((dNote.dataset.kind || '') !== kind) dNote.dataset.kind = kind;
  }

  // ---- Khóa phím và chuột thật lúc máy điền chạy (Spec mục 12) ----
  const BLOCKED = ['keydown', 'keypress', 'keyup', 'beforeinput', 'paste', 'cut', 'drop', 'dragstart', 'mousedown', 'mouseup', 'click',
    'dblclick', 'pointerdown', 'pointerup', 'contextmenu']; // không chặn cuộn (wheel, scroll)
  let locked = false, banner = null, bannerMsg = null, lockTargets = [], saved = null;
  function blocker(e) {
    if (!e.isTrusted) return; // lượt bấm của chính script thì cho qua
    const t = e.target;
    if (t && t.closest && t.closest('.hrv-alt-stop')) return; // ngoại lệ duy nhất: nút Dừng (trên thanh và trong banner)
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function frameDocs() { // document của mọi iframe cùng nguồn đọc được (khung soạn thảo mô tả)
    const docs = [];
    for (const f of document.querySelectorAll('iframe')) { try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) { /* khác nguồn */ } }
    return docs;
  }
  function attachLock() { // gắn lên window và document của mọi iframe đọc được; gọi lại được nhiều lần
    for (const t of [window, ...frameDocs()]) {
      if (lockTargets.includes(t)) continue;
      for (const ev of BLOCKED) t.addEventListener(ev, blocker, true);
      lockTargets.push(t);
    }
  }
  function syncBanner() {
    if (!locked) return;
    if (!banner || !banner.isConnected) {
      banner = document.createElement('div');
      banner.className = 'hrv-alt-banner';
      bannerMsg = document.createElement('span');
      bannerMsg.className = 'hrv-alt-banner-msg';
      banner.append(bannerMsg, makeStop(true));
      (document.body || document.documentElement).appendChild(banner);
    }
    const t = note && note.kind === 'run' ? note.text : bannerMsg.textContent;
    if (bannerMsg.textContent !== t) bannerMsg.textContent = t;
  }
  function khoaPhim(on) {
    try {
      if (on && !locked) {
        const a = document.activeElement;
        saved = { el: a, range: null };
        if (a && a.tagName === 'IFRAME') {
          try { const sel = a.contentWindow.getSelection(); saved.range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null; } catch (e) { /* khác nguồn */ }
        }
        locked = true;
        attachLock();
        syncBanner();
      } else if (!on && locked) {
        locked = false;
        for (const t of lockTargets) for (const ev of BLOCKED) { try { t.removeEventListener(ev, blocker, true); } catch (e) { /* khung đã đóng */ } }
        lockTargets = [];
        if (banner) banner.remove();
        banner = bannerMsg = null;
        const a = saved && saved.el;
        if (a && a.isConnected && a !== document.body && document.activeElement !== a) {
          a.focus();
          if (saved.range) { try { const sel = a.contentWindow.getSelection(); sel.removeAllRanges(); sel.addRange(saved.range); } catch (e) { /* khung đã đổi */ } }
        }
        saved = null;
      }
    } catch (err) { log.error(err); }
  }

  // ---- Máy điền (Spec mục 7): làm từng ảnh một, chỉ chạy từ lượt bấm của người dùng (isTrusted) ----
  const altOf = (j) => { const it = items().filter((x) => key(x) === j.src)[j.thu]; return it ? it.querySelector('img').getAttribute('alt') : undefined; };
  // Giữ cờ chung suốt lượt điền, luôn gỡ khi xong; script khác đang giữ cờ thì không chạy (Q-17)
  function dien(jobs, boQua) { // boQua: số ảnh đã chọn bị bỏ qua vì tên file không dùng được (chỉ để báo)
    if (jobs.length && mode !== 'run') HRV.voiKhoa('alt', () => dienDangKhoa(jobs, boQua));
  }
  async function dienDangKhoa(jobs, boQua) {
    const total = jobs.length;
    const path = location.pathname;
    let done = 0, gone = 0, stalled = false, tick = Date.now();
    let errSeen = false, curJob = -1, errJob = -1; // errSeen: đã thấy thông báo lỗi của Haravan lúc nào đó trong lượt chạy (không chỉ lúc kiểm); errJob: ảnh vừa bấm Lưu lúc đó
    let res = { kq: 'loi', kind: 'error', text: 'Script gặp lỗi nên đã dừng. Xem Console (F12) và báo lại.' };
    stopReq = false;
    let watch = 0;
    const lost = () => location.pathname !== path || !product();
    const out = (kq, kind, text, i) => ({ kq, kind, text: `${text} Đã điền ${i == null ? done : i}/${total} ảnh.` });
    const chuyen = () => out('chuyen', 'warn', 'Đã dừng vì trang đã chuyển.');
    const dung = () => out('dung', 'warn', 'Đã dừng.');
    // Đồng hồ canh tự dừng: không phải người dùng bấm Dừng, nên câu báo riêng, màu đỏ
    const treo = () => ({ kq: 'loi', kind: 'error', text: `Script tự dừng vì quá ${STALL_MS / 1000} giây không có tiến triển. Đã điền ${done}/${total} ảnh. Tải lại trang rồi kiểm tra.` });
    // Thông báo lỗi chỉ hiện vài giây và thông báo sau thay thế thông báo trước (H-13): ghi nhớ cả lúc nó chỉ lướt qua
    const nhin = () => { if (!errSeen && loiDangHien()) { errSeen = true; errJob = curJob; } return errSeen; };
    let obs = null, xem = null, nhinTimer = 0;
    // Chỉ theo dõi khung thông báo (H-13: có sẵn trong trang), không theo dõi cả trang: lúc lưu Haravan vẽ lại danh sách ảnh liên tục (v1.2.4).
    // Chưa thấy khung thì tạm theo dõi body; Haravan thay khung mới, hoặc khung hiện ra sau, thì chuyển sang khung đó
    const theoDoi = () => {
      const dich = document.querySelector(TOAST) || document.body || document.documentElement;
      if (dich === xem) return;
      try {
        if (!obs) obs = new MutationObserver(nhin);
        obs.disconnect();
        obs.observe(dich, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], characterData: true });
        xem = dich;
      } catch (e) { /* phòng khi DOM chưa sẵn sàng để observe: vẫn còn nhinTimer 100ms */ }
    };
    // Đồng hồ canh không tính lúc tab bị ẩn (trình duyệt bóp nhịp nên không tiến triển là bình thường): hiện lại thì dời mốc tick
    // đúng bằng phần thời gian ẩn kể từ mốc đó (v1.2.4)
    let anTu = document.hidden ? Date.now() : 0;
    const doiAnHien = () => {
      const now = Date.now();
      if (document.hidden) { if (!anTu) anTu = now; return; }
      if (anTu) tick += Math.max(0, now - Math.max(anTu, tick));
      anTu = 0;
    };
    const loi = (text) => out('loi', 'error', text);
    // i không tính ảnh vừa làm ngay trước đó (chưa chắc đã lưu được)
    // Ảnh bị từ chối được chọn lại và lần sau luôn mở hộp ghi lại (alt trên trang đã đổi dù máy chủ từ chối, H-13)
    const loiLuu = () => {
      nghiPath = location.pathname;
      if (errJob >= 0 && jobs[errJob]) picked.add(jobs[errJob].id);
      return out('loi', 'error', 'Haravan báo lưu ALT không thành công nên script dừng. Tải lại trang để xem ảnh nào đã lưu.', Math.max(0, done - 1));
    };
    // Xong ảnh thứ idx: bỏ chọn đúng ô đó
    const release = (idx) => { picked.delete(jobs[idx].id); };
    async function chay() {
      await HRV.until(() => !loiDangHien() || stalled, ERR_CLEAR_MS); // thông báo lỗi cũ còn hiện thì chờ tắt
      nhin(); // từ đây thông báo lỗi nào lướt qua cũng được ghi nhớ
      nhinTimer = setInterval(() => { theoDoi(); nhin(); }, 100);
      theoDoi();
      for (let idx = 0; idx < total; idx++) {
        const j = jobs[idx];
        if (nhin()) return loiLuu(); // lưu hỏng đứng trước mọi lý do dừng khác: không để "Đã dừng" che lỗi
        if (stopReq) return dung();
        if (stalled) return treo();
        if (lost()) return chuyen();
        tick = Date.now();
        say(`Đang điền ALT ảnh ${idx + 1}/${total}…`, 'run');
        paint();
        const it = items().filter((x) => key(x) === j.src)[j.thu]; // tìm lại ô theo src, không theo vị trí
        if (!it) { gone++; release(idx); continue; } // ảnh không còn trên trang
        if (nghiPath !== location.pathname && it.querySelector('img').getAttribute('alt') === j.alt) { done++; release(idx); continue; } // đã đúng chữ, không mở hộp (trừ khi trang này từng có lưu hỏng)
        if (document.querySelector(DIALOG)) return loi('Đang có hộp thoại khác mở nên script dừng.');
        const btn = it.querySelectorAll(ACTION)[1];
        if (!btn || btn.textContent.trim() !== ALT_LABEL) return loi('Không tìm thấy nút ALT của Haravan trên ảnh nên script dừng.');
        btn.click();
        const dlg = await HRV.until(() => lost() ? 'lost' : stalled ? 'stall' : document.querySelector(DIALOG), OPEN_MS, OPEN_STEP);
        if (dlg === 'lost' || lost()) return chuyen();
        if (dlg === 'stall') return treo();
        if (!dlg) return loi('Haravan không hiện hộp "Chỉnh sửa mô tả" nên script dừng.');
        const title = dlg.querySelector(DIALOG_TITLE_EL);
        const inputs = dlg.querySelectorAll(DIALOG_INPUT);
        const save = dlg.querySelector(DIALOG_SAVE);
        // Không đúng hộp thì không bấm gì trong đó (Haravan có thể đã đổi giao diện)
        if (!title || title.textContent.trim() !== DIALOG_TITLE || inputs.length !== 1 || !save) {
          return loi('Hộp thoại Haravan vừa mở không phải hộp "Chỉnh sửa mô tả" nên script dừng, không bấm gì. Anh tự đóng hộp đó.');
        }
        const input = inputs[0];
        HRV.ganGiaTri(input, j.alt);
        if (input.value !== j.alt) return loi('Ô ALT của Haravan không nhận chữ nên script dừng, chưa bấm Lưu. Anh tự đóng hộp đó.');
        curJob = idx;
        save.click();
        const r = await HRV.until(() => lost() ? 'lost' : stalled ? 'stall' : (!document.querySelector(DIALOG) && altOf(j) === j.alt) ? 'ok' : '', SAVE_MS);
        if (r === 'lost') return chuyen(); // ảnh đang lưu dở có thể đã lưu
        if (r === 'stall') return treo();
        if (r !== 'ok') return loi('Haravan chưa lưu xong ALT sau 15 giây nên script dừng. Kiểm tra mạng rồi thử lại.');
        done++;
        release(idx);
        tick = Date.now();
        await HRV.sleep(150); // cho Haravan vẽ lại danh sách và hiện thông báo
      }
      await HRV.sleep(ERR_WAIT_MS); // thông báo lỗi của ảnh cuối hiện sau khoảng 0,1 giây
      if (lost()) return chuyen();
      if (nhin()) return loiLuu();
      const tail = (boQua ? ` Bỏ qua ${boQua} ảnh vì tên file không dùng được.` : '') + (gone ? ` ${gone} ảnh không còn trên trang nên bỏ qua.` : '');
      return { kq: 'xong', kind: 'done', text: `Đã điền ALT cho ${done} ảnh.` + tail };
    }
    try { // mọi thứ (kể cả phần dựng ban đầu) nằm trong try để finally luôn gỡ được
      setMode('run'); // danh sách chọn giữ nguyên để tô dấu các ảnh chưa làm
      khoaPhim(true);
      say(`Đang điền ALT ảnh 1/${total}…`, 'run');
      paint();
      document.addEventListener('visibilitychange', doiAnHien);
      watch = setInterval(() => { if (!document.hidden && Date.now() - tick > STALL_MS) stalled = true; }, 1000); // đồng hồ canh: không tiến thêm thì tự dừng
      res = await chay();
    } catch (err) {
      log.error(err);
    } finally { // mọi lối ra đều qua đây: gỡ khóa phím, banner, đồng hồ canh (cờ chung do HRV.voiKhoa gỡ)
      clearInterval(watch);
      document.removeEventListener('visibilitychange', doiAnHien);
      clearInterval(nhinTimer);
      if (obs) obs.disconnect();
      khoaPhim(false);
      stopReq = false;
      try {
        if (res.kq === 'xong') setMode('');
        else if (res.kq === 'chuyen') { picked.clear(); pageChanged(); setMode(''); dMsg = null; dArmAt = 0; }
        else if (picked.size && product()) setMode('pick', true); // ảnh chưa làm vẫn đang được chọn
        else setMode('');
        say(res.text, res.kind);
        paint();
      } catch (err) { log.error(err); setMode(''); }
    }
  }
  // Đang điền mà đóng hoặc tải lại trang thì trình duyệt hỏi lại
  window.addEventListener('beforeunload', (e) => {
    if (mode !== 'run') return;
    e.preventDefault();
    e.returnValue = '';
  });

  // Đang chọn: bấm vào ảnh là chọn / bỏ chọn; đang điền: chặn lượt bấm lên ảnh (khối CHON)
  CHON.nghe(() => mode, () => {
    armedAt = 0; // lựa chọn vừa được đụng tới: xác nhận ghi đè đang chờ không còn hiệu lực
    say('');
    paint();
  });

  // Phím Escape trong chế độ chọn: lần 1 hủy chờ xác nhận ghi đè, lần 2 thoát chế độ chọn
  document.addEventListener('keydown', (e) => {
    if (mode !== 'pick' || !e.isTrusted || e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    if (armedAt) { armedAt = 0; paint(); return; }
    setMode('');
    say('');
    paint();
  });

  HRV.nhip(paint, { log, dangChay: () => mode === 'run' });
})();
