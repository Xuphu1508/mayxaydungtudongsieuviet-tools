// ==UserScript==
// @name         Haravan - Sửa chữ tổ hợp (tìm kiếm không ra)
// @namespace    https://haravan.com/
// @version      1.0.4
// @description  Báo khi tên, mô tả, SEO của sản phẩm có chữ gõ kiểu Unicode tổ hợp (làm tìm kiếm không ra), và có nút chuyển sang chữ chuẩn ngay trên trang; anh tự bấm Cập nhật để lưu.
// @author       Antigravity
// @match        *://*.myharavan.com/admin
// @match        *://*.myharavan.com/admin?*
// @match        *://*.myharavan.com/admin/*
// @match        *://admin.haravan.com/*
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-sua-chu.user.js
// @downloadURL  https://raw.githubusercontent.com/Xuphu1508/mayxaydungtudongsieuviet-tools/main/haravan-sua-chu.user.js
// ==/UserScript==

// Chữ có dấu có 2 cách lưu: dựng sẵn (NFC, "ỉ" là 1 ký tự) và tổ hợp (NFD, "i" + dấu hỏi rời; máy Mac hay sinh ra).
// Ô tìm kiếm của Haravan so từng ký tự, nên sản phẩm lưu kiểu tổ hợp thì gõ tìm bình thường không ra (H-17).
// Tool KHÔNG gọi máy chủ, KHÔNG tự bấm Cập nhật, chỉ sửa chữ trên trang khi anh bấm nút (Q-2, Q-23).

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

  const VERSION = '1.0.4'; // Phải trùng @version ở trên (Q-8; test V tự kiểm)
  const RUNNING = 'data-hrv-chu-script';
  if (!HRV.chayMotBan(RUNNING, 'Haravan Sửa chữ', VERSION)) return;

  // Selector của Haravan (đo trên sản phẩm Test 16/12/2026, H-17)
  const O_TEN = 'input.next-input[placeholder="Nhập tên sản phẩm"]';
  const O_SEO_TIEU_DE = 'input.next-input[placeholder="Tiêu đề trang"]';
  const O_SEO_MO_TA = 'textarea.hrv-ui-textarea[placeholder="Mô tả trang"]';
  const XEM_TRUOC_TIEU_DE = '.collection-seo--preview-title';
  const XEM_TRUOC_MO_TA = '.collection-seo--preview-mota';
  const TRANG_SP = /^\/(?:admin|store\/[^/]+)\/products\/\d+\/?$/; // /admin/… (cũ) hoặc /store/<shop>/… (admin.haravan.com, H-18)
  const log = HRV.ghi('Haravan Sửa chữ');
  const KHUNG_MO_TA = '#editorWrapperIframe'; // khung bọc trình soạn thảo mô tả (H-14)

  const THU_TU = ['Tên', 'Mô tả', 'Tiêu đề SEO', 'Mô tả SEO'];
  const laNFD = (s) => typeof s === 'string' && s !== s.normalize('NFC');
  const pageChanged = HRV.theoDoiTrang();
  let bar = null;

  // CKEditor của mô tả. Không tìm theo tên 'editor1': Haravan chuyển trang không tải lại, sang sản phẩm thứ 2 thì instance
  // là editor2, editor3… (đo 16/12/2026, H-14). Tìm instance có khung nằm trong #editorWrapperIframe (v1.0.1).
  function ckMoTa() {
    const khung = document.querySelector(KHUNG_MO_TA), all = window.CKEDITOR && CKEDITOR.instances;
    if (!khung || !all) return null;
    return Object.values(all).find((e) => e && e.container && e.container.$ && khung.contains(e.container.$)) || null;
  }
  // Trình soạn thảo mô tả, chỉ khi đang ở chế độ soạn thảo thường (H-14)
  function editor() {
    const ed = ckMoTa();
    if (!ed || ed.mode !== 'wysiwyg') return null;
    try { return ed.editable() ? ed : null; } catch (e) { return null; } /* editor đang dựng lại */
  }
  const laAnhGia = (el) => el.hasAttribute('data-cke-realelement') || [...el.classList].some((c) => c.startsWith('cke_'));
  // Duyệt mọi chữ và thuộc tính alt / title trong mô tả (bỏ ảnh giả của CKEditor); fn trả true thì dừng
  function duyetMoTa(ed, fn) {
    const root = ed.editable().$;
    const w = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode());) if (fn({ get: () => t.nodeValue, set: (v) => { t.nodeValue = v; } })) return;
    for (const el of root.querySelectorAll('[alt], [title]')) {
      if (laAnhGia(el)) continue;
      for (const a of ['alt', 'title']) {
        if (el.hasAttribute(a) && fn({ get: () => el.getAttribute(a), set: (v) => el.setAttribute(a, v) })) return;
      }
    }
  }
  function moTaLoi(ed) {
    let loi = false;
    duyetMoTa(ed, (x) => (loi = laNFD(x.get())));
    return loi;
  }
  // Ô SEO đã mở thì đọc ô; chưa mở thì đọc khung xem trước
  const docSeo = (o, xemTruoc) => {
    const el = document.querySelector(o);
    if (el) return el.value;
    const p = document.querySelector(xemTruoc);
    return p ? p.textContent : '';
  };
  // Danh sách chỗ đang có chữ tổ hợp, theo thứ tự THU_TU
  function timLoi() {
    const ten = document.querySelector(O_TEN);
    const ed = editor();
    const loi = {
      'Tên': !!ten && laNFD(ten.value),
      'Mô tả': !!ed && moTaLoi(ed),
      'Tiêu đề SEO': laNFD(docSeo(O_SEO_TIEU_DE, XEM_TRUOC_TIEU_DE)),
      'Mô tả SEO': laNFD(docSeo(O_SEO_MO_TA, XEM_TRUOC_MO_TA)),
    };
    return THU_TU.filter((k) => loi[k]);
  }

  function taoThanh() {
    const b = document.createElement('div');
    b.className = 'hrv-chu-bar';
    b.title = 'Script Sửa chữ tổ hợp v' + VERSION;
    b.style.cssText = 'margin:6px 0 0;padding:6px 10px;border-radius:6px;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
    const msg = document.createElement('span');
    msg.className = 'hrv-chu-msg';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hrv-chu-fix';
    btn.textContent = '🔤 Sửa chữ';
    btn.style.cssText = 'padding:3px 10px;border:1px solid #b26a00;border-radius:4px;background:#fff;cursor:pointer;font-size:13px';
    // Chỉ lượt bấm thật của người dùng mới sửa (Q-2); nút không cướp con trỏ của ô đang gõ
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => { if (e.isTrusted && !btn.disabled) suaChu(); });
    // Lý do nút đang mờ, ghi thành chữ để anh thấy mà không phải rê chuột (v1.0.2)
    const lyDo = document.createElement('span');
    lyDo.className = 'hrv-chu-lydo';
    lyDo.style.cssText = 'font-size:12px;opacity:.85';
    b.append(msg, btn, lyDo);
    return b;
  }
  const MAU = { warn: ['#fff4e0', '#8a5200'], ok: ['#e6f4ea', '#1e6b34'], err: ['#fde8e8', '#a61b1b'] };
  function ve(tone, text, coNut) {
    if (!bar) bar = taoThanh();
    const msg = bar.querySelector('.hrv-chu-msg');
    if (msg.textContent !== text) msg.textContent = text;
    if (bar.getAttribute('data-hrv-chu-tone') !== tone) {
      bar.setAttribute('data-hrv-chu-tone', tone);
      bar.style.background = MAU[tone][0];
      bar.style.color = MAU[tone][1];
    }
    const btn = bar.querySelector('.hrv-chu-fix');
    if (btn.hidden === coNut) btn.hidden = !coNut;
  }

  // Lúc nào không được sửa (Q-23): script khác đang thao tác hộ trên Haravan, mô tả ở chế độ mã nguồn, hộp thoại CKEditor đang mở
  function lyDoKhongSua() {
    if (HRV.dangKhoa()) return 'Script khác đang thao tác trên trang, chờ xong mới sửa được.';
    const ed = ckMoTa();
    if (ed && ed.mode !== 'wysiwyg') return 'Khung mô tả đang ở chế độ mã HTML, chuyển về chế độ thường rồi bấm lại.';
    if ([...document.querySelectorAll('.cke_dialog')].some((d) => d.getClientRects().length)) return 'Đang mở hộp thoại của khung mô tả, đóng lại rồi bấm.';
    return '';
  }

  // Gán giá trị cho ô của Haravan qua setter gốc rồi phát input, để Haravan nhận (H-17)
  function gan(el, v) {
    const P = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(P, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  let note = null; // câu báo sau lượt bấm: { tone, text, path, tam }; tam = chỉ đúng khi còn lý do không sửa được
  let dangSua = false;
  async function suaChu() {
    const loi = timLoi();
    if (!loi.length || dangSua || lyDoKhongSua()) return;
    dangSua = true;
    const path = location.pathname;
    try {
      // Ô SEO đang đóng thì bấm hộ "Chỉnh sửa SEO" (chỉ mở khung, không làm trang thành chưa lưu, H-17)
      if ((loi.includes('Tiêu đề SEO') || loi.includes('Mô tả SEO')) && !document.querySelector(O_SEO_TIEU_DE)) {
        const khung = [...document.querySelectorAll('.ui-information')].find((k) => /Tối ưu SEO/.test(k.textContent));
        const nut = khung && [...khung.querySelectorAll('button')].find((b) => /Chỉnh sửa SEO/.test(b.textContent));
        if (nut) nut.click();
        await HRV.until(() => document.querySelector(O_SEO_TIEU_DE), 2000);
      }
      if (location.pathname !== path) return;
      // Trong lúc chờ khung SEO mở (tới 2 giây) có thể script khác đã bắt đầu, hoặc anh chuyển khung mô tả sang mã HTML: kiểm lại (v1.0.4)
      const lyDo = lyDoKhongSua();
      if (lyDo) {
        note = { tone: 'err', text: `Đã dừng, chưa sửa gì. ${lyDo}`, path, tam: true };
        return;
      }
      // Sửa 2 ô SEO TRƯỚC ô Tên: Tên đổi giá trị thì Haravan đóng ngay khung SEO, 2 ô SEO biến mất (H-17)
      for (const o of [O_SEO_TIEU_DE, O_SEO_MO_TA, O_TEN]) {
        const el = document.querySelector(o);
        if (el && laNFD(el.value)) gan(el, el.value.normalize('NFC'));
      }
      // Mô tả: sửa thẳng trong vùng soạn thảo, giữa 2 saveSnapshot để một lần Ctrl+Z trả lại như cũ (cách của Q-22c)
      const ed = editor();
      if (ed && moTaLoi(ed)) {
        ed.fire('saveSnapshot');
        duyetMoTa(ed, (x) => { const v = x.get(); if (laNFD(v)) x.set(v.normalize('NFC')); });
        ed.fire('saveSnapshot');
        ed.fire('change');
      }
      await HRV.sleep(300);
      if (location.pathname !== path) return;
      const con = timLoi();
      note = con.length
        ? { tone: 'err', text: `Chưa chuyển được: ${con.join(', ')}.`, path }
        : { tone: 'ok', text: 'Đã chuyển xong. Bấm Cập nhật để lưu.', path };
    } catch (e) { // v1.0.2: lỗi giữa chừng (CKEditor đang dựng lại…) thì báo đỏ, không im lặng
      log.error(e);
      note = { tone: 'err', text: 'Script gặp lỗi khi sửa chữ, xem Console (F12).', path };
    } finally {
      dangSua = false;
      paint();
    }
  }

  function paint() {
    if (pageChanged()) note = null; // câu báo của sản phẩm trước không đi theo
    const ten = TRANG_SP.test(location.pathname) && document.querySelector(O_TEN);
    const loi = ten ? timLoi() : [];
    if (note && (note.path !== location.pathname || (note.tone === 'ok' && loi.length) || (note.tone === 'err' && !loi.length))) note = null;
    const lyDo = lyDoKhongSua();
    if (note && note.tam && !lyDo) note = null; // hết lý do rồi thì thôi báo "chờ xong", hiện lại cảnh báo thường
    if (!ten || (!loi.length && !note)) { if (bar) bar.remove(); return; }
    if (note) ve(note.tone, note.text, note.tone === 'err');
    else ve('warn', `⚠ Có chữ gõ kiểu tổ hợp ở: ${loi.join(', ')}. Tìm kiếm sẽ không ra sản phẩm này.`, true);
    const btn = bar.querySelector('.hrv-chu-fix');
    if (btn.disabled !== !!lyDo) { btn.disabled = !!lyDo; btn.style.opacity = lyDo ? '0.5' : ''; }
    if (btn.title !== lyDo) btn.title = lyDo;
    const dongLyDo = bar.querySelector('.hrv-chu-lydo');
    const chuLyDo = note && note.text.includes(lyDo) ? '' : lyDo; // câu báo đã ghi đúng lý do này thì không lặp lại
    if (dongLyDo.textContent !== chuLyDo) dongLyDo.textContent = chuLyDo;
    const nhom = ten.closest('.form-group') || ten.parentElement;
    if (bar.parentElement !== nhom) nhom.appendChild(bar);
  }

  setInterval(paint, 700);
  paint();
})();
