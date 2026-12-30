// ==UserScript==
// @name         Haravan - Xóa nhiều ảnh sản phẩm
// @namespace    https://haravan.com/
// @version      1.3.4
// @description  Chọn nhiều ảnh trong khung "Hình ảnh sản phẩm" rồi xóa một lượt, thay vì bấm xóa và xác nhận từng ảnh.
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-xoa-nhieu-anh.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-xoa-nhieu-anh.user.js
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

  const VERSION = '1.3.4'; // Phải trùng @version ở trên (Q-8; test V3 tự kiểm)
  const RUNNING = 'data-hrv-delete-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Xóa ảnh', VERSION)) return;

  // Script không gọi máy chủ. Với mỗi ảnh đã chọn, nó bấm hộ đúng 2 nút của Haravan:
  // nút thùng rác trên ảnh, rồi nút "Xóa" trong hộp "Xóa hình ảnh", và chờ ảnh biến mất mới làm ảnh kế.
  // Ảnh được nhớ theo địa chỉ (src), không theo vị trí, vì sau mỗi lần xóa Haravan vẽ lại danh sách.
  // Selector dùng chung với tool khác lấy từ HRV.SEL trong khối lõi (Q-20d)
  const { PRODUCT, ITEM, PHOTO_BOX, OVERLAY, ACTION, HEAD, DIALOG, DIALOG_TITLE_EL } = HRV.SEL; // ACTION: 3 nút xem, ALT, thùng rác (nút cuối)
  const DIALOG_YES = '.modal-footer .btn-danger';   // nút "Xóa" trong hộp (H-9)
  const DIALOG_TITLE = 'Xóa hình ảnh';
  const LOADING = `${PRODUCT} .loading-fileupload`; // vòng xoay lúc Haravan tải và xử lý ảnh (H-7, H-19)
  const MODE = 'data-hrv-del-mode';                 // gắn lên <html>: pick = đang chọn, run = đang xóa
  const MARK = 'data-hrv-del';                      // gắn lên ô ảnh đã chọn
  const OPEN_MS = 3000;    // chờ hộp "Xóa hình ảnh" hiện
  const OPEN_STEP = 30;    // nhịp kiểm lúc chờ hộp hiện (chỉ để thấy hộp sớm hơn)
  const GONE_MS = 30000;   // chờ Haravan xóa xong một ảnh
  const ARM_MS = 5000;     // nút "Bấm lần nữa" tự trở lại sau 5 giây
  const { sleep, until } = HRV;
  const log = HRV.ghi('Haravan Xóa ảnh');
  const pageChanged = HRV.theoDoiTrang();

  const { picked, product, key, items, slots } = CHON; // khối chọn ảnh dùng chung: picked = id "<src>#<thứ tự>" của các ô đang chọn
  let mode = '';            // '' | 'pick' | 'run'
  let stop = false;         // người dùng bấm Dừng
  let armedAt = 0;          // lúc bấm "Xóa N ảnh" lần 1 (0 = chưa bấm)
  let note = null;          // { text, kind } dòng báo trên thanh
  let bar = null, sig = '';
  let banner = null;        // thanh báo nổi lúc đang xóa (v1.3.1), nằm trên lớp phủ của hộp thoại Haravan

  const count = (k) => items().filter((it) => key(it) === k).length;
  // Script khác (upload nhiều ảnh) đang gửi ảnh vào Haravan
  const uploading = () => { const who = HRV.dangKhoa(); return !!who && who !== 'xoa'; };
  // Haravan đang tự tải / xử lý ảnh sản phẩm (lượt từ 10 ảnh trở xuống không có cờ của script upload). Chỉ kiểm trước khi bắt đầu xóa
  const loading = () => !!document.querySelector(LOADING);
  // Lý do chưa được xóa lúc này, '' nếu xóa được
  const waitReason = () => (uploading() ? 'Script khác đang thao tác trên ảnh sản phẩm, chờ xong mới xóa được.'
    : loading() ? 'Haravan đang tải ảnh lên, chờ xong mới xóa được.' : '');

  const style = document.createElement('style');
  style.textContent = `
    [${MODE}] ${PRODUCT} ${ITEM} { cursor: pointer; }
    [${MODE}] ${PRODUCT} ${OVERLAY} { display: none !important; }
    ${PRODUCT} ${ITEM}[${MARK}] ${PHOTO_BOX} { position: relative; }
    ${PRODUCT} ${ITEM}[${MARK}] ${PHOTO_BOX}::after { content: '✓'; position: absolute; inset: 0; z-index: 2; pointer-events: none;
      display: flex; align-items: center; justify-content: center; border: 3px solid #dc2626; background: rgba(220, 38, 38, .35);
      color: #fff; font: bold 32px/1 system-ui, sans-serif; text-shadow: 0 0 4px #7f1d1d; }
    .hrv-delete-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font: 13px/1.4 system-ui, sans-serif; }
    [${MODE}] .hrv-delete-bar { position: sticky; top: 56px; z-index: 20; background: #fff; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; box-shadow: 0 1px 3px rgba(0, 0, 0, .08); }
    .hrv-delete-bar button { padding: 4px 10px; border: 1px solid #c4cdd5; border-radius: 4px; background: #fff; color: #212b36; cursor: pointer; font: inherit; }
    .hrv-delete-bar button[data-kind="danger"] { background: #dc2626; border-color: #dc2626; color: #fff; }
    .hrv-delete-bar button:disabled { opacity: .5; cursor: default; }
    .hrv-delete-bar [data-kind="done"] { color: #15803d; }
    .hrv-delete-bar [data-kind="hint"] { color: #6b7280; }
    .hrv-delete-bar [data-kind="warn"] { color: #b45309; }
    .hrv-delete-bar [data-kind="error"] { color: #b91c1c; }
    .hrv-delete-bar [data-kind="run"] { color: #1e40af; }
    .hrv-delete-banner { position: fixed; top: 64px; left: 50%; transform: translateX(-50%); z-index: 2147483000; padding: 10px 18px; display: flex; align-items: center; gap: 14px;
      border-radius: 6px; background: #b91c1c; color: #fff; font: 600 15px/1.4 system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0, 0, 0, .35); pointer-events: auto; }
    .hrv-delete-banner button { padding: 4px 12px; border: 1px solid #fff; border-radius: 4px; background: #fff; color: #b91c1c; cursor: pointer; font: inherit; }
  `;
  document.head.appendChild(style);

  function setMode(m) {
    mode = m;
    armedAt = 0;
    CHON.boMoc();
    if (!m) picked.clear();
    m ? document.documentElement.setAttribute(MODE, m) : document.documentElement.removeAttribute(MODE);
  }

  function say(text, kind) {
    note = text ? { text, kind } : null;
    if (kind === 'warn' || kind === 'error') log.warn(text);
  }

  // Thanh báo nổi giữa mép trên, chỉ có lúc đang xóa (v1.3.1). Hộp "Xóa hình ảnh" của Haravan có lớp phủ kín trang
  // (như hộp ALT, H-13) nên nút Dừng trên thanh có lúc không bấm được; nút Dừng ở đây nằm trên lớp phủ.
  // Dùng chung chỗ với thanh báo của tool ALT (Q-20g): hai tool không chạy cùng lúc vì cùng giữ cờ data-hrv-busy.
  function paintBanner() {
    if (mode !== 'run') { if (banner) { banner.remove(); banner = null; } return; }
    if (!banner || !banner.isConnected) {
      banner = document.createElement('div');
      banner.className = 'hrv-delete-banner';
      const msg = document.createElement('span');
      msg.className = 'hrv-delete-banner-msg';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hrv-delete-stop';
      b.textContent = 'Dừng';
      b.addEventListener('click', (e) => { if (e.isTrusted) stop = true; });
      // Lượt bấm lên thanh báo không nổi bọt lên trang Haravan (để hộp thoại không coi là bấm ra ngoài)
      for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click']) banner.addEventListener(t, (e) => e.stopPropagation());
      banner.append(msg, b);
      (document.body || document.documentElement).appendChild(banner);
    }
    const msg = banner.querySelector('.hrv-delete-banner-msg');
    const t = note ? note.text : '';
    if (msg.textContent !== t) msg.textContent = t;
  }

  const kham = HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'khung Hình ảnh sản phẩm': PRODUCT } });

  // Vẽ lại dấu chọn trên ảnh và thanh nút. Chạy sau mỗi thao tác và theo HRV.nhip (ngay khi chuyển trang và mỗi 0,5 giây)
  function paint() {
    kham();
    paintBanner();
    if (pageChanged()) { // sang trang khác trong admin: lựa chọn và dòng báo của trang trước không còn đúng
      if (mode === 'pick') setMode('');
      if (mode !== 'run') say('');
    }
    const p = product();
    if (!p) { // rời trang sản phẩm
      if (mode === 'pick') setMode('');
      if (bar) bar.remove();
      return;
    }
    const list = items();
    const sl = slots(list);
    if (mode === 'pick') CHON.boAnhMat(sl);
    CHON.danhDau(MARK, !!mode, sl);
    if (armedAt && Date.now() - armedAt > ARM_MS) armedAt = 0;

    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'hrv-delete-bar';
      bar.title = 'Script Xóa nhiều ảnh v' + VERSION;
    }
    if (!bar.isConnected) { // đặt cuối phần tiêu đề "Hình ảnh sản phẩm"; không có thì đặt ngay trên khung ảnh
      const head = p.parentElement && p.parentElement.querySelector(HEAD);
      head ? head.appendChild(bar) : p.before(bar);
      sig = '';
    }
    const wait = mode === 'pick' ? waitReason() : '';
    // Đang xóa thì dòng tiến độ, số ảnh đổi sau mỗi ảnh: chỉ đổi chữ, không vẽ lại thanh (v1.3.1: vẽ lại thì nút Dừng
    // bị thay bằng nút mới, lượt bấm đang dở bị mất và script xóa tiếp)
    const next = mode === 'run' ? 'run' : [mode, picked.size, list.length, !!armedAt, wait, note && note.kind + note.text].join('|');
    if (next === sig) { // không đổi thì không vẽ lại, để nút đang bấm dở không bị thay
      if (mode === 'run') {
        const n = bar.querySelector('.hrv-delete-note');
        if (n && note) { if (n.dataset.kind !== note.kind) n.dataset.kind = note.kind; if (n.textContent !== note.text) n.textContent = note.text; }
      }
      return;
    }
    sig = next;
    bar.textContent = '';
    const btn = (text, fn, kind) => {
      const b = document.createElement('button');
      b.type = 'button'; // nằm trong form của Haravan thì không gửi form
      b.textContent = text;
      if (kind) b.dataset.kind = kind;
      b.addEventListener('click', (e) => { if (e.isTrusted) { fn(); paint(); } });
      bar.appendChild(b);
      return b;
    };
    if (mode === 'run') {
      btn('Dừng', () => { stop = true; }).classList.add('hrv-delete-stop');
    } else if (mode === 'pick') {
      const all = sl.length > 0 && picked.size === sl.length;
      btn(all ? 'Bỏ chọn tất cả' : 'Chọn tất cả', () => {
        armedAt = 0; say('');
        all ? CHON.boHet() : CHON.chonHet();
      });
      const inv = btn('Đảo chọn', () => {
        armedAt = 0; say('');
        CHON.daoChon();
      });
      inv.disabled = !sl.length;
      const del = btn(armedAt ? `Bấm lần nữa để xóa ${picked.size} ảnh (không khôi phục được)` : `Xóa ${picked.size} ảnh đã chọn`, () => {
        if (waitReason()) return;
        if (!armedAt || Date.now() - armedAt > ARM_MS) { armedAt = Date.now(); say(''); return; } // quá hạn mà nhịp vẽ chưa kịp trả nút về (tab vừa ẩn): tính là lần 1
        if (Date.now() - armedAt < 500) return; // bấm đúp không tính là xác nhận
        run();
      }, 'danger');
      del.disabled = !picked.size || !!wait;
      btn('Thoát', () => { setMode(''); say(''); });
    } else {
      const start = btn('🗑 Chọn ảnh để xóa', () => { setMode('pick'); say('Bấm vào từng ảnh để chọn.', 'run'); });
      start.disabled = !list.length;
    }
    const line = (cls, kind, text) => {
      const s = document.createElement('span');
      s.className = cls;
      s.dataset.kind = kind;
      s.textContent = text;
      bar.appendChild(s);
    };
    if (mode === 'pick') line('hrv-delete-hint', 'hint', 'Giữ Shift để chọn cả dải ảnh. Bấm Esc để thoát.');
    if (wait) line('hrv-delete-wait', 'warn', wait);
    if (note) line('hrv-delete-note', note.kind, note.text);
  }

  // Xóa lần lượt các ảnh đã chọn, theo thứ tự trên trang
  // Giữ cờ chung suốt lúc xóa để script upload không gửi ảnh chen vào; luôn gỡ khi xong, dừng hay lỗi (Q-17)
  function run() {
    if (!waitReason()) HRV.voiKhoa('xoa', xoaDangKhoa);
  }
  async function xoaDangKhoa() {
    const jobs = slots().filter((s) => picked.has(s.id)).map(({ src, thu, id }) => ({ src, thu, id }));
    const path = location.pathname;
    const removedBySrc = new Map();
    let done = 0, skipped = 0;
    setMode('run'); // danh sách chọn giữ nguyên để tô dấu các ảnh đang chờ xóa
    stop = false;
    // Khi xóa xong 1 ô cùng src, các ô cùng src phía sau tụt chỉ số thu xuống 1: cập nhật picked cho khớp khi Dừng giữa chừng
    const shiftPickedAfterRemove = (src, deletedThu) => {
      const next = [];
      for (const id of [...picked]) {
        const sep = id.lastIndexOf('#');
        if (sep < 0 || id.slice(0, sep) !== src) continue;
        const t = Number(id.slice(sep + 1));
        picked.delete(id);
        if (t > deletedThu) next.push(`${src}#${t - 1}`);
      }
      for (const id of next) picked.add(id);
    };
    // Dừng giữa chừng: quay lại chế độ chọn, các ảnh chưa xóa vẫn đang được chọn
    const halt = (text, kind) => { setMode(picked.size && product() ? 'pick' : ''); say(`${text} Đã xóa ${done}/${jobs.length} ảnh.`, kind); paint(); };
    // Trang đã chuyển: các ảnh đã chọn là của trang trước, bỏ hết lựa chọn
    const moved = (text) => { picked.clear(); pageChanged(); return halt(text, 'warn'); };
    try {
      for (const j of jobs) {
        if (stop) return halt('Đã dừng.', 'warn');
        if (location.pathname !== path || !product()) return moved('Đã dừng vì trang đã chuyển.');
        say(`Đang xóa ảnh ${done + skipped + 1}/${jobs.length}…`, 'run'); paint();
        const curThu = j.thu - (removedBySrc.get(j.src) || 0);
        const sameList = items().filter((it) => key(it) === j.src);
        const item = sameList[curThu];
        if (!item) { skipped++; picked.delete(`${j.src}#${curThu}`); continue; } // ảnh không còn trên trang
        if (document.querySelector(DIALOG)) return halt('Đang có hộp thoại khác mở nên script dừng.', 'error');
        const acts = item.querySelectorAll(ACTION);
        if (!acts.length) return halt('Không tìm thấy nút xóa của Haravan trên ảnh.', 'error');
        const before = count(j.src);
        acts[acts.length - 1].click();
        const dlg = await until(() => document.querySelector(DIALOG), OPEN_MS, OPEN_STEP);
        const title = dlg && dlg.querySelector(DIALOG_TITLE_EL);
        const yes = dlg && dlg.querySelector(DIALOG_YES);
        // Không đúng hộp "Xóa hình ảnh" thì không bấm gì trong đó (Haravan có thể đã đổi giao diện)
        if (!dlg) return halt('Haravan không hiện hộp "Xóa hình ảnh" nên script dừng.', 'error');
        if (!title || title.textContent.trim() !== DIALOG_TITLE || !yes) return halt('Hộp thoại Haravan vừa mở không phải hộp "Xóa hình ảnh" nên script dừng, không bấm gì. Anh tự đóng hộp đó.', 'error');
        if (location.pathname !== path) return moved('Đã dừng vì trang đã chuyển.'); // hộp này có thể thuộc trang khác
        yes.click();
        const r = await until(() => (location.pathname !== path || !product()) ? 'lost'
          : (!document.querySelector(DIALOG) && count(j.src) < before) ? 'ok' : '', GONE_MS);
        if (r === 'lost') return moved('Đã dừng vì trang đã chuyển (ảnh đang xóa dở có thể đã bị xóa).');
        if (r !== 'ok') { // ảnh này có thể Haravan đang xóa dở: bỏ chọn, để lượt Xóa sau không trỏ nhầm ô (v1.3.1)
          picked.delete(`${j.src}#${curThu}`);
          return halt('Haravan chưa xóa xong ảnh sau 30 giây nên script dừng. Kiểm tra mạng rồi thử lại.', 'error');
        }
        done++;
        removedBySrc.set(j.src, (removedBySrc.get(j.src) || 0) + 1);
        shiftPickedAfterRemove(j.src, curThu);
        await sleep(150); // cho Haravan vẽ lại danh sách
      }
      setMode('');
      say(`Đã xóa xong ${done} ảnh.` + (skipped ? ` ${skipped} ảnh không còn trên trang nên bỏ qua.` : ''), 'done');
      paint();
    } catch (err) {
      log.error(err);
      halt('Script gặp lỗi nên đã dừng. Xem Console (F12) và báo lại.', 'error');
    }
  }

  // Đang chọn: bấm vào ảnh là chọn / bỏ chọn (chỉ đổi lựa chọn, không bao giờ tự xóa); đang xóa: chặn lượt bấm lên ảnh (khối CHON)
  CHON.nghe(() => mode, () => {
    armedAt = 0;
    say('');
    paint();
  });

  // Phím Escape trong chế độ chọn: lần 1 hủy chờ xác nhận xóa (nếu đang chờ), lần 2 thoát chế độ chọn
  document.addEventListener('keydown', (e) => {
    if (mode !== 'pick' || !e.isTrusted || e.key !== 'Escape') return;
    e.preventDefault();
    if (armedAt) { armedAt = 0; paint(); return; }
    setMode('');
    say('');
    paint();
  });

  // Đang xóa: không nhận ảnh mới thả / chọn vào khung Hình ảnh sản phẩm (Haravan vừa xóa vừa nhận ảnh thì không lường được).
  // Script upload (nếu có cài) cũng tự từ chối ảnh mới khi thấy cờ 'xoa'; đoạn này để script xóa chạy một mình vẫn an toàn.
  function blockAdd(e) {
    if (mode !== 'run' || !e.isTrusted) return;
    const t = e.target;
    if (!t.closest || !t.closest(PRODUCT)) return;
    if (e.type === 'change' && !t.matches('input[type="file"]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'change') t.value = '';
  }
  for (const type of ['drop', 'change']) document.addEventListener(type, blockAdd, true);

  // Đang xóa mà đóng hoặc tải lại trang thì trình duyệt hỏi lại
  window.addEventListener('beforeunload', (e) => {
    if (mode !== 'run') return;
    e.preventDefault();
    e.returnValue = '';
  });

  HRV.nhip(paint, { log, dangChay: () => mode === 'run' });
})();
