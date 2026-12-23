// ==UserScript==
// @name         Haravan - Xem sản phẩm trên web / Sửa trong admin
// @namespace    https://haravan.com/
// @version      1.2.3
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

  const VERSION = '1.2.3'; // Phải trùng @version ở trên (Q-8; test V4 tự kiểm)
  const RUNNING = 'data-hrv-view-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Xem trên web', VERSION)) return;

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
    const PAGE = /^\/(?:admin|store\/[^/]+)\/products\/(\d+)\/?$/;     // chỉ trang sửa một sản phẩm đã có (không phải trang tạo mới)
    const LIST_PAGE = /^\/(?:admin|store\/[^/]+)\/products\/?$/;       // trang danh sách sản phẩm (H-16)
    const LIST_LINK = 'table.haravan-table tbody tr a[href^="/admin/products/"], table.haravan-table tbody tr a[href^="/store/"][href*="/products/"]'; // (H-16, H-18)
    const SEO_URL = '.collection-seo--preview-url';   // dòng địa chỉ trong khung "Tối ưu SEO"
    const TITLE = '.title-header';                    // tên sản phẩm ở đầu trang; cùng hàng có nút "Ứng dụng", "Thao tác"

    addStyle(`.hrv-view-link { text-decoration: none !important; white-space: nowrap; }
      .hrv-view-list-open { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;
        width: 22px; height: 22px; border-radius: 4px; border: 1px solid #cbd5e1; background: #fff; color: #1e40af !important;
        font: 600 12px/1 system-ui, sans-serif; text-decoration: none !important; opacity: .75; }
      .hrv-view-list-open:hover { opacity: 1; background: #eff6ff; border-color: #2563eb; }`);

    let wrap = null, link = null;
    let lastId = '', lastHref = ''; // sản phẩm và địa chỉ của lần gần nhất nút được hiện

    // Địa chỉ sản phẩm ngoài website; '' nếu không phải trang sản phẩm hoặc Haravan chưa ghi địa chỉ hợp lệ
    function target() {
      const id = (location.pathname.match(PAGE) || [])[1];
      if (!id) { lastId = ''; lastHref = ''; return ''; } // đã rời trang sản phẩm: quên sản phẩm trước
      const el = id && document.querySelector(SEO_URL);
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
      if (!LIST_PAGE.test(location.pathname)) {
        document.querySelectorAll('.hrv-view-list-open').forEach((el) => el.remove());
        return;
      }
      for (const a of document.querySelectorAll(LIST_LINK)) {
        const href = a.getAttribute('href') || '';
        if (!PAGE.test(href)) continue;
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

    // Chạy mỗi 0,5 giây: Haravan chuyển trang và vẽ lại đầu trang không báo trước
    function paint() {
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
      const title = document.querySelector(TITLE);
      const row = title && title.closest('.row');
      const slot = (row && row.querySelector('.col-auto')) || document.querySelector(SEO_URL).parentElement;
      if (wrap.parentElement !== slot) slot.appendChild(wrap);
    }

    setInterval(paint, 500);
    paint();
  }

  // -------------------------------------------------------------------------
  // Website: nút "Sửa trong admin" ở góc trái dưới trang SP / Nhóm SP; bài viết không có nút (H-11, H-15, H-21, Q-16)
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
    addStyle(`.hrv-admin-link { position: fixed; left: 10px; bottom: 10px; z-index: 2147483000; padding: 8px 12px; border-radius: 6px;
      background: #1e40af; color: #fff !important; font: 600 13px/1.2 system-ui, sans-serif; text-decoration: none !important;
      box-shadow: 0 2px 6px rgba(0, 0, 0, .35); opacity: .9; }
      .hrv-admin-link:hover { opacity: 1; }
      @media print { .hrv-admin-link { display: none; } }`);
    const link = newLink('hrv-admin-link', '✏️ Sửa trong admin');
    link.href = href;
    link.title = `Mở trang sửa trong admin Haravan (tab mới). Chỉ máy có cài script mới thấy nút này, khách không thấy. (Script Xem trên web v${VERSION})`;
    document.body.appendChild(link);
  }
})();
