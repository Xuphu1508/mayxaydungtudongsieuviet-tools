// ==UserScript==
// @name         Haravan - Mở và copy liên kết trong Nhãn
// @namespace    https://haravan.com/
// @version      2.0.0
// @description  Dưới khung Nhãn ở trang sửa sản phẩm: liệt kê các nhãn có liên kết (sản phẩm, nhóm sản phẩm, PDF, YouTube…), bấm để mở, có nút copy từng nhãn hoặc copy tất cả để dán sang sản phẩm khác.
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-nhan-lien-ket.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-nhan-lien-ket.user.js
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

  const VERSION = '2.0.0'; // Phải trùng @version ở trên (Q-8; test V10 tự kiểm)
  const RUNNING = 'data-hrv-nhan-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Nhãn', VERSION)) return;

  // Khung ngay dưới khung "Nhãn" ở trang sửa sản phẩm: mỗi nhãn có liên kết là một dòng, bấm để mở ở tab mới, có nút copy nhãn (Q-24).
  // Tool CHỈ đọc chữ của các nhãn đang hiện: không gọi máy chủ, không ghi vào ô nào của sản phẩm, không bấm hộ nút của Haravan.
  // Phần tải PDF lên Haravan Files (bản 1.x, tên cũ haravan-upload-catalogue) đã bỏ theo yêu cầu của anh ngày 30/12/2026 (4c).

  // (H-22) khung bọc của mục Nhãn. Kèm ô "Tìm nhãn" bên trong để không gắn nhầm vào khung khác dùng cùng class
  const KHUNG_NHAN = 'div.form-group.p-0.product-new--comboboxCollection:has(.ui-selectbox input.next-input[placeholder="Tìm nhãn"])';
  // (H-22) chữ của từng nhãn đã gắn, tìm bên trong KHUNG_NHAN
  const CHU_NHAN = 'ul.next-token-list > li.tagit-choice > span.tagit-label';
  const WEB = 'https://mayxaydungtudong.com'; // website của shop (H-11)
  // (H-23) nhãn "<loại>_<đường dẫn>": 2 loại này dẫn tới nhóm sản phẩm, mọi loại khác dẫn tới sản phẩm
  const LOAI_NHOM = new Set(['phutunglist', 'muacung']);

  const log = HRV.ghi('Haravan Nhãn');

  // ---------------------------------------------------------------- Đọc nhãn
  // Link http(s) hợp lệ → URL; null nếu không phải
  function webUrl(chu) {
    let u;
    try { u = new URL(chu); } catch (e) { return null; /* không phải link: bỏ qua nhãn này */ }
    return /^https?:$/.test(u.protocol) ? u : null;
  }
  function tenFile(u) {
    const f = u.pathname.split('/').pop() || u.hostname;
    try { return decodeURIComponent(f); } catch (e) { return f; /* mã hóa % sai: để nguyên */ }
  }

  // Một nhãn → { nhan (nguyên văn), url, ten (chữ đậm), dich (chữ phụ) }; null nếu nhãn không có liên kết. Các dạng của shop (H-23):
  //   youtube*_*<mã video>*_*<tên>      catalog_<URL>#<tên>      pdf*_*<URL>*_*<tên>      link trần
  //   <tên>**<đường dẫn sản phẩm>       <loại>_<đường dẫn>       <loại>_<đường dẫn>_<tên>
  function docNhan(nhan) {
    let m = /^youtube\*_\*([\w-]{6,20})(?:\*_\*(.*))?$/i.exec(nhan);
    if (m) return { nhan, url: 'https://www.youtube.com/watch?v=' + m[1], ten: m[2] || 'YouTube', dich: 'YouTube' };
    m = /^(.*?)(https?:\/\/.+)$/i.exec(nhan);
    if (m) {
      // Có loại đứng trước (catalog_, pdf*_*) thì cả phần sau là link, tên file có thể chứa khoảng trắng; không thì link dừng ở khoảng trắng
      const phan = /[_*]$/.test(m[1]) ? m[2] : m[2].split(/\s/)[0];
      const [link, ten] = phan.includes('*_*') ? phan.split('*_*') : [phan.split('#')[0], phan.split('#').slice(1).join('#')];
      const u = webUrl(link.trim());
      return u && { nhan, url: u.href, ten: (ten || '').trim() || m[1].replace(/[_*\s]+$/, '') || 'Link', dich: tenFile(u) };
    }
    m = /^(.+?)\*\*([a-z0-9]+(?:-[a-z0-9]+)*)$/i.exec(nhan);
    if (m) return { nhan, url: WEB + '/products/' + m[2], ten: m[1].trim(), dich: m[2] };
    // Đường dẫn phải có gạch nối: "trangthai_Còn hàng", "1_2" không phải liên kết
    m = /^([a-z0-9]+(?:-[a-z0-9]+)*)_([a-z0-9]+(?:-[a-z0-9]+)+)(?:_(.+))?$/i.exec(nhan);
    if (!m || m[1].toLowerCase() === 'trangthai') return null;
    return { nhan, url: WEB + (LOAI_NHOM.has(m[1].toLowerCase()) ? '/collections/' : '/products/') + m[2], ten: (m[3] || '').trim() || m[1], dich: m[2] };
  }

  // ---------------------------------------------------------------- Copy
  async function copy(chu) {
    try { await navigator.clipboard.writeText(chu); return true; } catch (e) { /* trình duyệt chặn: thử cách cũ ngay dưới */ }
    const o = document.createElement('textarea'), truoc = document.activeElement;
    o.value = chu;
    o.style.cssText = 'position:absolute;left:-9999px;top:0';
    box.appendChild(o); // trong khung của tool, không vào khung của Haravan
    o.select();
    let duoc = false;
    try { duoc = document.execCommand('copy'); } catch (e) { log.warn('Không copy được.', e); }
    o.remove();
    if (truoc && truoc.focus) truoc.focus();
    return duoc;
  }
  // Nút copy: chu() cho chữ cần copy lúc bấm. Kết quả báo ngay trên nút rồi trở lại như cũ
  function nutCopy(ten, nhanNut, chuThich, chu) {
    const b = tao('button', ten, NUT, nhanNut);
    let hen = 0;
    b.title = chuThich;
    b.addEventListener('click', async (e) => {
      if (!e.isTrusted) return;
      const duoc = await copy(chu());
      b.textContent = duoc ? '✓ Đã copy' : 'Không copy được';
      b.style.color = duoc ? '#1e6b34' : '#a61b1b';
      clearTimeout(hen);
      hen = setTimeout(() => { b.textContent = nhanNut; b.style.color = '#1f2937'; }, 1500);
    });
    return b;
  }

  // ---------------------------------------------------------------- Giao diện
  let box = null, dau = null, dong = null, ds = [], dsCu = '';
  const NUT = 'flex-shrink:0;padding:4px 10px;border:1px solid #b8c2cc;border-radius:4px;background:#fff;color:#1f2937;cursor:pointer;font-size:12px;line-height:1.4;white-space:nowrap';

  function tao(tag, ten, css, chu = '') {
    const e = document.createElement(tag);
    e.className = 'hrv-nhan-' + ten;
    e.style.cssText = css;
    e.textContent = chu;
    if (tag === 'button') e.type = 'button'; // không gửi form của Haravan
    return e;
  }

  function taoKhung() {
    box = tao('div', 'box', 'position:relative;margin:12px 0;padding:10px 12px;border:1px dashed #b8c2cc;border-radius:6px;background:#fafbfc;font-size:13px;line-height:1.5');
    box.title = 'Script Liên kết trong Nhãn v' + VERSION;
    const hang = tao('div', 'head', 'display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap');
    dau = tao('strong', 'title', 'font-weight:600');
    // Ô "Tìm nhãn" của Haravan tách nhiều nhãn theo dấu phẩy (H-23)
    hang.append(dau, nutCopy('copy-all', 'Copy tất cả', 'Copy mọi nhãn trong danh sách này, ngăn bằng dấu phẩy. Sang sản phẩm khác: dán vào ô Tìm nhãn rồi nhấn Enter.', () => ds.map((d) => d.nhan).join(',')));
    dong = tao('div', 'list', 'max-height:340px;overflow-y:auto');
    box.append(hang, dong);
  }

  function taoDong(d) {
    const hang = tao('div', 'row', 'display:flex;gap:6px;align-items:center;margin-top:6px');
    const a = tao('a', 'link', 'flex:1 1 0;min-width:0;padding:4px 8px;border:1px solid #b8c2cc;border-radius:4px;background:#fff;color:#1e40af;text-decoration:none;overflow-wrap:anywhere');
    a.href = d.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.title = `Mở ${d.url}\nNhãn: ${d.nhan}`;
    a.append(tao('strong', 'name', 'font-weight:600', d.ten), ' · ', tao('span', 'dest', 'color:#5f6b7a', d.dich));
    hang.append(a, nutCopy('copy', 'Copy', 'Copy nhãn: ' + d.nhan, () => d.nhan));
    return hang;
  }

  const kham = HRV.kham({ log, trang: () => HRV.trang.sanPham(), can: { 'khung Nhãn': KHUNG_NHAN } });

  // Danh sách theo đúng những gì khung Nhãn đang hiện. Chỉ dựng lại khi các nhãn có liên kết thay đổi, để nút đang bấm dở không bị thay
  function paint() {
    kham();
    const khung = HRV.trang.sanPham() && document.querySelector(KHUNG_NHAN);
    ds = khung ? [...khung.querySelectorAll(CHU_NHAN)].map((e) => docNhan(e.textContent.trim())).filter(Boolean) : [];
    if (!ds.length) { if (box) box.remove(); return; }
    if (!box) taoKhung();
    const chuKy = JSON.stringify(ds);
    if (chuKy !== dsCu) {
      dsCu = chuKy;
      dau.textContent = `Liên kết trong Nhãn (${ds.length})`;
      dong.replaceChildren(...ds.map(taoDong));
    }
    // Đặt ngay SAU khung Nhãn, không đặt vào trong: bên trong do Haravan tự vẽ lại (Q-20g)
    if (khung.nextElementSibling !== box) khung.after(box);
  }

  HRV.nhip(paint, { log });
})();
