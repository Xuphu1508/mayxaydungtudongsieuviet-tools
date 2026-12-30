// ==UserScript==
// @name         Haravan - Xem sản phẩm trên web / Sửa trong admin
// @namespace    https://haravan.com/
// @version      1.2.5
// @description  Admin: nút "Xem trên web" ở trang sửa SP và nút "↗" mở tab mới ở danh sách SP. Website: nút "Sửa trong admin" ở trang sản phẩm và nhóm sản phẩm.
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @match        *://mayxaydungtudong.com/*
// @match        *://www.mayxaydungtudong.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-xem-tren-web.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-xem-tren-web.user.js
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

  const VERSION = '1.2.5'; // Phải trùng @version ở trên (Q-8; test V4 tự kiểm)
  const RUNNING = 'data-hrv-view-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Xem trên web', VERSION)) return;
  const log = HRV.ghi('Haravan Xem trên web');

  // Script không gọi máy chủ, không sửa gì của sản phẩm, không bấm nút nào. Nó chỉ đọc thông tin có sẵn
  // trong trang rồi đặt một link thường, mở ở tab mới (Q-15, Q-16).
  const newLink = (cls, text) => {
    const a = document.createElement('a');
    a.className = cls;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  };
  const addStyle = (css) => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); };

  // Trang quản trị: /admin/… trên <shop>.myharavan.com (cũ) hoặc admin.haravan.com/store/<shop>/… (từ 18/12/2026, H-18);
  // mọi trang khác mà script được chạy là website bán hàng
  if (location.hostname === 'admin.haravan.com' || /^\/(admin|store\/[^/]+)(\/|$)/.test(location.pathname)) admin(); else web();

  // -------------------------------------------------------------------------
  // Trang quản trị: nút "Xem trên web" (H-10, Q-15) + nút "↗" ở danh sách SP (H-16)
  // -------------------------------------------------------------------------
  function admin() {
    const LIST_TABLE = 'table.haravan-table';         // bảng ở trang Danh sách sản phẩm (H-16)
    const LIST_LINK = `${LIST_TABLE} tbody tr a[href^="/admin/products/"], ${LIST_TABLE} tbody tr a[href^="/store/"][href*="/products/"]`; // (H-16, H-18)
    const SEO_URL = '.collection-seo--preview-url';   // dòng địa chỉ trong khung "Tối ưu SEO"
    const { NAME } = HRV.SEL;                         // tên sản phẩm ở đầu trang; cùng hàng có nút "Ứng dụng", "Thao tác"

    addStyle(`.hrv-view-link { text-decoration: none !important; white-space: nowrap; }
      .hrv-view-list-open { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
        width: 22px; height: 22px; border-radius: 4px; border: 1px solid #cbd5e1; background: #fff; color: #1e40af !important;
        font: 600 12px/1 system-ui, sans-serif; text-decoration: none !important; opacity: .75; }
      .hrv-view-list-open:hover { opacity: 1; background: #eff6ff; border-color: #2563eb; }`);

    let wrap = null, link = null;
    let lastId = '', lastHref = ''; // sản phẩm và địa chỉ của lần gần nhất nút được hiện
    let roiLuc = 0; // lúc bắt đầu thấy đã rời trang sản phẩm (0 = đang ở trang sản phẩm)
    const QUEN_MS = 500; // rời hẳn chừng này mới quên sản phẩm trước: đi qua danh sách nhanh hơn thì khung SEO của nó có thể còn trên trang

    // Địa chỉ sản phẩm ngoài website; '' nếu không phải trang sản phẩm hoặc Haravan chưa ghi địa chỉ hợp lệ
    function target() {
      const id = HRV.trang.sanPham();
      if (!id && !roiLuc) roiLuc = Date.now();
      if (roiLuc && Date.now() - roiLuc >= QUEN_MS) { lastId = ''; lastHref = ''; } // đã rời hẳn trang sản phẩm: quên sản phẩm trước
      if (!id) return '';
      roiLuc = 0;
      const el = document.querySelector(SEO_URL);
      if (!el) return '';
      let href = '';
      try {
        const u = new URL(el.textContent.trim());
        if (/^https?:$/.test(u.protocol) && /^\/products\/[^/]+$/.test(u.pathname)) href = u.href;
      } catch (e) { /* chữ trong khung không phải một địa chỉ */ }
      // Vừa chuyển sang sản phẩm khác mà khung SEO còn ghi địa chỉ của sản phẩm trước (Haravan chưa vẽ xong):
      // chưa hiện nút, để không mở nhầm sản phẩm cũ
      if (!href || (id !== lastId && href === lastHref)) return '';
      lastId = id; lastHref = href;
      return href;
    }

    // Gắn nút "↗" mở tab mới cho từng dòng ở trang Danh sách sản phẩm (H-16)
    function paintList() {
      if (!HRV.trang.danhSach()) {
        document.querySelectorAll('.hrv-view-list-open').forEach((el) => el.remove());
        return;
      }
      for (const a of document.querySelectorAll(LIST_LINK)) {
        const href = a.getAttribute('href') || '';
        if (!HRV.trang.sanPham(href)) continue;
        const host = a.closest('.d-flex') || a.parentElement;
        if (!host) continue;
        // Haravan có thể dùng lại dòng cũ cho sản phẩm khác (đổi trang danh sách, lọc, sắp xếp): nút có sẵn phải trỏ theo link hiện tại (v1.2.3)
        const cu = host.querySelector('.hrv-view-list-open');
        if (cu) {
          if (cu.getAttribute('href') !== href) cu.setAttribute('href', href);
          continue;
        }
        const open = newLink('hrv-view-list-open', '↗');
        open.setAttribute('href', href);
        open.title = `Mở sản phẩm trong tab mới (Script Xem trên web v${VERSION})`;
        open.addEventListener('click', (e) => { e.stopPropagation(); }); // tránh kích hoạt click mở cùng tab của tr.cursor-pointer
        host.appendChild(open);
      }
    }

    const khamSp = HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'dòng địa chỉ sản phẩm trong khung Tối ưu SEO': SEO_URL } });
    const khamDs = HRV.kham({ log, trang: () => HRV.trang.danhSach(), can: { 'bảng danh sách sản phẩm (danh sách đang trống thì bỏ qua dòng này)': LIST_TABLE } });

    // Chạy theo HRV.nhip (ngay khi chuyển trang và mỗi 0,5 giây): Haravan chuyển trang và vẽ lại đầu trang không báo trước
    function paint() {
      khamSp();
      khamDs();
      paintList();
      const href = target();
      if (!href) { if (wrap) wrap.remove(); return; }
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.className = 'hrv-view-wrap d-inline-block ml-3';
        link = newLink('hrv-view-link btn btn-clean fix-height--button btn-bg', '🔗 Xem trên web'); // class nút của Haravan, cho giống 2 nút bên cạnh
        wrap.appendChild(link);
      }
      if (link.getAttribute('href') !== href) {
        link.setAttribute('href', href);
        link.title = `Mở ${href} trong tab mới. Sản phẩm đang ẩn trên Website, hoặc vừa đổi đường dẫn mà chưa bấm Cập nhật, thì trang sẽ báo không tìm thấy. (Script Xem trên web v${VERSION})`;
      }
      // Đặt sau nút "Thao tác"; không thấy đầu trang thì đặt ngay dưới dòng địa chỉ trong khung SEO.
      // Đầu trang hiện ra sau thì dời nút lên đó
      const title = document.querySelector(NAME);
      const row = title && title.closest('.row');
      const slot = (row && row.querySelector('.col-auto')) || document.querySelector(SEO_URL).parentElement;
      if (wrap.parentElement !== slot) slot.appendChild(wrap);
    }

    HRV.nhip(paint, { log });
  }

  // -------------------------------------------------------------------------
  // Website: nút "Sửa trong admin" ở góc phải trên (dưới thanh menu) của trang SP / Nhóm SP; bài viết không có nút (H-11, H-15, H-21, Q-16)
  // -------------------------------------------------------------------------
  async function web() {
    // Trỏ thẳng admin mới admin.haravan.com/store/<shop>/… (H-18, v1.2.2); địa chỉ cũ <shop>.myharavan.com/admin/… vẫn tự chuyển
    // tới đây nhưng mất thêm một lần chuyển hướng. <shop> = phần đầu của Haravan.shop (đo 18/12/2026: mayxaydungsieuviet)
    const ROUTES = {
      product: (id) => `/products/${id}`,
      collection: (id) => `/products/collections/${id}`,
      // Bài viết: không có nút. Trang sửa bài viết ở admin mới cần cả mã blog (…/blogs/<blog>/articles/<bài>), thiếu thì 404,
      // mà trang bài viết ngoài website không có mã blog; lấy được thì phải gọi máy chủ (trái Q-16). Anh chốt ẩn (H-21, 19/12/2026)
    };
    // Địa chỉ trang sửa trong admin; '' nếu không phải trang hỗ trợ hoặc trang thiếu thông tin
    function target() {
      const page = window.meta && window.meta.page; // Haravan ghi sẵn: { resourceType: 'product'|'collection'|'article', resourceId: <số> }
      const tag = document.querySelector('meta[property="product:retailer_item_id"]');
      const type = page ? page.resourceType : (tag ? 'product' : '');
      const id = String(page ? (ROUTES[type] ? page.resourceId : '') : (tag ? tag.content : ''));
      const shop = window.Haravan && typeof window.Haravan.shop === 'string' ? window.Haravan.shop : ''; // <tên>.myharavan.com
      if (!ROUTES[type] || !/^\d+$/.test(id) || !/^[a-z0-9-]+\.myharavan\.com$/.test(shop)) return '';
      return `https://admin.haravan.com/store/${shop.split('.')[0]}${ROUTES[type](id)}`;
    }

    // Chờ ngắn tối đa 2,5 giây phòng khi Tampermonkey chạy trước khi trang ghi xong window.meta / Haravan.shop (v1.2.0)
    const href = await HRV.until(target, 2500);
    if (!href) return;
    // top 134px: ngay dưới đầu trang dính của website, cao 124px (đo 30/12/2026, H-23), để không che giỏ hàng / ô tìm kiếm
    addStyle(`.hrv-admin-link { position: fixed; right: 12px; top: 134px; z-index: 2147483000; padding: 12px 20px; border-radius: 8px;
      background: #1e40af; color: #fff !important; font: 700 16px/1.25 system-ui, sans-serif; text-decoration: none !important;
      box-shadow: 0 2px 6px rgba(0, 0, 0, .35); opacity: .9; }
      .hrv-admin-link:hover { opacity: 1; }
      @media print { .hrv-admin-link { display: none; } }`);
    const link = newLink('hrv-admin-link', '✏️ Sửa trong admin');
    link.href = href;
    link.title = `Mở trang sửa trong admin Haravan (tab mới). Chỉ máy có cài script mới thấy nút này, khách không thấy. (Script Xem trên web v${VERSION})`;
    document.body.appendChild(link);
  }
})();
