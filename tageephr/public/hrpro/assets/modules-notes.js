'use strict';

/* ═══════════════════════════════════════════════════════════════
   [إضافة 2026-12-26] وحدة الملاحظات — توثيق وقائع الموظفين بالأدلة
   نافذة مستقلة: السجل، الأرشيف المقفل، التنبيهات، التقارير،
   الأنواع والإعدادات، سجل العمليات. الملاحظة توثيق فقط ولا تنشئ
   خصمًا أو مكافأة أو مخالفة تلقائيًا.
   ═══════════════════════════════════════════════════════════════ */

(function () {
    const A = window.App;
    const h = A.h;

    // [تعطيل 2026-12-26] كانت نافذة الملاحظات مسارًا مستقلًا في القائمة الجانبية
    // A.registerRoutes([
    //     {
    //         path: 'notes', module: 'notes', label: 'الملاحظات',
    //         subtitle: 'توثيق وقائع الموظفين بالأدلة — إيجابية وسلبية ومالية',
    //         icon: 'notes', group: 'الموارد البشرية', permission: 'notes'
    //     }
    // ]);
    // [تعديل 2026-12-26] الملاحظات أصبحت تبويبًا داخل «المستحقات والخصومات»

    const EVIDENCE = {
        image: { label: 'صورة', icon: '📷' },
        video: { label: 'فيديو', icon: '🎥' },
        link: { label: 'رابط', icon: '🔗' },
        audio: { label: 'تسجيل صوتي', icon: '🎤' },
        transcript: { label: 'تفريغ نصي', icon: '📝' },
        none: { label: 'بدون دليل', icon: '🚫' }
    };
    const PURPOSES = {
        note_directed: 'توجيه ملاحظة للموظف',
        repeat_alert: 'تنبيه تكرار للإدارة',
        quality_alert: 'تنبيه جودة الإدخال للإدارة'
    };
    const MESSAGE_STATUS = {
        not_configured: 'لم تُرسل — البوابة غير متصلة',
        pending: 'بانتظار الإرسال',
        failed: 'فشل الإرسال',
        sent: 'أُرسلت (مؤكدة)'
    };
    const STATUS_TONE = { draft: '', new: 'info', reviewed: 'warning', converted: 'purple', saved: 'success', cancelled: '' };
    const POLARITY_TONE = { positive: 'success', negative: 'danger', financial: 'warning', neutral: '' };

    const S = {
        tab: 'records', scope: 'active', meta: null, types: [], settings: {},
        notes: [], total: 0, counts: {}, byId: {},
        filters: { q: '', employeeId: '', branchId: '', typeId: '', status: '', from: '', to: '', evidence: '' },
        alerts: null, reportId: 'daily_notes', reportFilters: {}, reportResult: null,
        logs: [], logQuery: '', messages: []
    };
    let currentView = null;

    const meta = () => S.meta || {};
    const typeById = id => (S.types || []).find(t => t.id === id) || {};
    const employeeById = id => ((meta().employees) || []).find(e => e.id === id) || {};
    const branchName = id => (((meta().branches) || []).find(b => b.id === id) || {}).name || '—';
    const statusBadge = note => `<span class="badge ${STATUS_TONE[note.status] || ''}">${h(note.statusLabel || note.status || '')}</span>`;
    const polarityBadge = note => {
        const value = (note || {}).typePolarity || '';
        const label = (note || {}).polarityLabel || (((meta().polarities) || []).find(p => p.value === value) || {}).label || '';
        return label ? `<span class="badge ${POLARITY_TONE[value] || ''}">${h(label)}</span>` : '';
    };
    const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const unwrapUpload = res => {
        const inner = res && res.message !== undefined ? res.message : res;
        return (inner && inner.data) || inner || {};
    };
    const errorText = err => (err && err.message) || 'تعذر تنفيذ العملية';

    function evidenceHtml(note, clickable = true) {
        const keys = (note && note.evidenceKeys && note.evidenceKeys.length) ? note.evidenceKeys : ['none'];
        return `<div class="note-ev-list">${keys.map(key => {
            const e = EVIDENCE[key] || EVIDENCE.none;
            if (key === 'none') return `<span class="note-ev none">${e.icon} ${h(e.label)}</span>`;
            if (!clickable) return `<span class="note-ev ${key}">${e.icon} ${h(e.label)}</span>`;
            return `<button type="button" class="note-ev ${key}" data-evidence="${key}" data-note="${h(note.id || '')}" title="عرض الدليل">${e.icon} ${h(e.label)}</button>`;
        }).join('')}</div>`;
    }

    // ───────────── معاينة الأدلة ─────────────
    function mimeOfAtt(att) {
        if (att && att.mime) return att.mime;
        const ext = String((att && (att.ext || att.fileName)) || '').split('.').pop().toLowerCase();
        if (['png'].includes(ext)) return 'image/png';
        if (['jpg', 'jpeg'].includes(ext)) return 'image/jpeg';
        if (['webp'].includes(ext)) return 'image/webp';
        if (['gif'].includes(ext)) return 'image/gif';
        if (['wav'].includes(ext)) return 'audio/wav';
        if (['ogg'].includes(ext)) return 'audio/ogg';
        if (['mp3'].includes(ext)) return 'audio/mpeg';
        if (['m4a'].includes(ext)) return 'audio/mp4';
        return 'application/octet-stream';
    }

    async function openPreview(att) {
        if (!att || !att.storedName) return A.toast('المرفق غير متاح', 'warning');
        try {
            const isImage = att.kind === 'image' || att.kind === 'video_image' || /^(png|jpg|jpeg|webp|gif|bmp)$/i.test(att.ext || '');
            const url = att._localUrl || await A.blobUrl('/notes/file/' + encodeURIComponent(att.storedName), mimeOfAtt(att));
            const body = isImage
                ? `<div class="note-preview"><img src="${url}" alt="${h(att.fileName || '')}"></div>`
                : `<div class="note-preview"><audio controls autoplay src="${url}" style="width:100%"></audio></div>`;
            const modal = A.rawModal({
                title: isImage ? 'معاينة الصورة' : 'التسجيل الصوتي',
                size: 'lg',
                body: `${body}<div class="small muted mt">${h(att.fileName || '')}</div>`,
                footer: `<button class="btn" data-download>${A.icon('download')} تنزيل</button><button class="btn btn-primary" data-close>إغلاق</button>`
            });
            modal.querySelector('[data-download]').onclick = () => A.downloadGet('/notes/file/' + encodeURIComponent(att.storedName), att.fileName || 'attachment')
                .catch(err => A.toast(errorText(err), 'error'));
            setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 300000);
        } catch (err) { A.toast(errorText(err), 'error'); }
    }

    function openVideoLink(url) {
        const link = String(url || '').trim();
        if (!/^https?:\/\//i.test(link)) return A.toast('رابط الفيديو غير صالح', 'warning');
        window.open(link, '_blank', 'noopener');
    }

    function showTranscript(note) {
        const text = String((note && note.audioTranscript) || '').trim();
        if (!text) return A.toast('لا يوجد تفريغ نصي لهذه الملاحظة', 'warning');
        A.rawModal({
            title: 'التفريغ النصي للتسجيل الصوتي',
            body: `<div class="note-transcript">${h(text).replace(/\n/g, '<br>')}</div>`,
            footer: '<button class="btn btn-primary" data-close>إغلاق</button>'
        });
    }

    function handleEvidence(note, key) {
        if (!note) return;
        if (key === 'image') {
            const image = (note.attachments || []).find(a => a.kind === 'image');
            if (image) return openPreview(image);
            if (note.videoImage) return openPreview(note.videoImage);
            return A.toast('لا توجد صورة مرفقة', 'warning');
        }
        if (key === 'audio') {
            const audio = (note.attachments || []).find(a => a.kind === 'audio');
            if (audio) return openPreview(audio);
            return A.toast('لا يوجد تسجيل صوتي مرفق', 'warning');
        }
        if (key === 'video' || key === 'link') {
            if (note.videoUrl) return openVideoLink(note.videoUrl);
            if (note.videoImage) return openPreview(note.videoImage);
            return A.toast('لا يوجد رابط فيديو', 'warning');
        }
        if (key === 'transcript') return showTranscript(note);
        A.toast('لا يوجد دليل مرفق لهذه الملاحظة', 'warning');
    }

    function bindEvidence(root) {
        if (!root) return;
        root.querySelectorAll('[data-evidence]').forEach(btn => {
            if (btn.dataset.evBound) return;
            btn.dataset.evBound = '1';
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const note = S.byId[btn.dataset.note];
                handleEvidence(note, btn.dataset.evidence);
            });
        });
    }

    function bindTableActions(root, handlers) {
        if (!root) return;
        root.querySelectorAll('[data-action]').forEach(btn => {
            if (btn.dataset.actBound) return;
            btn.dataset.actBound = '1';
            btn.addEventListener('click', e => {
                e.stopPropagation();
                const fn = handlers[btn.dataset.action];
                if (fn) fn(btn.dataset.id);
            });
        });
    }

    // ───────────── تحميل البيانات ─────────────
    async function loadMeta() {
        const res = await A.get('/notes/meta');
        S.meta = res || {};
        S.types = res.types || [];
        S.settings = res.settings || {};
        S.counts = res.counts || {};
        if (S.filters.typeId && !S.types.some(t => t.id === S.filters.typeId)) S.filters.typeId = '';
    }

    async function loadList() {
        const params = new URLSearchParams();
        params.set('scope', S.scope);
        Object.entries(S.filters).forEach(([key, value]) => { if (String(value || '').trim()) params.set(key, String(value).trim()); });
        const res = await A.get('/notes?' + params.toString());
        S.notes = res.data || [];
        S.total = res.total || 0;
        S.counts = res.counts || S.counts;
        S.notes.forEach(n => { S.byId[n.id] = n; });
    }

    async function afterChange() {
        // [تعديل 2026-12-26] إعادة رسم تبويب الملاحظات داخل المستحقات والخصومات بعد أي تغيير
        try { await loadMeta(); } catch (_) {}
        if (currentView && currentView.isConnected && currentView.querySelector && currentView.querySelector('#notesPane')) {
            renderShell(currentView);
        } else {
            await A.route();
        }
    }

    // ───────────── الهيكل العام ─────────────
    const TABS = [
        { id: 'records', label: 'السجل' },
        { id: 'archive', label: 'الأرشيف المقفل' },
        { id: 'alerts', label: 'التنبيهات' },
        { id: 'reports', label: 'التقارير' },
        { id: 'types', label: 'الأنواع والإعدادات' },
        { id: 'log', label: 'سجل العمليات' }
    ];

    function renderShell(view) {
        currentView = view;
        const counts = S.counts || {};
        const canAdd = !!((meta().permissions || {}).add);
        view.innerHTML = `
            <div class="card notes-hero">
                <div class="notes-hero-main">
                    <div class="notes-hero-icon">${A.icon('notes')}</div>
                    <div class="notes-hero-text">
                        <h2>نافذة الملاحظات</h2>
                        <p>توثيق وقائع الموظفين بالأدلة — ملاحظة إيجابية أو سلبية أو مالية. الملاحظة توثيق فقط، ولا تُنشئ خصمًا أو مكافأة أو مخالفة تلقائيًا.</p>
                    </div>
                    <span class="spacer"></span>
                    ${canAdd ? `<button class="btn btn-primary" id="notesAdd">${A.icon('plus')} إضافة ملاحظة جديدة</button>` : ''}
                </div>
                <div class="notes-kpis">
                    <div class="note-kpi"><span>ملاحظات سارية</span><strong>${A.numFmt(counts.active)}</strong></div>
                    <div class="note-kpi"><span>مسودات</span><strong>${A.numFmt(counts.drafts)}</strong></div>
                    <div class="note-kpi warning"><span>تحولت لمخالفة</span><strong>${A.numFmt(counts.converted)}</strong></div>
                    <div class="note-kpi"><span>أرشيف مغلق (ملغاة)</span><strong>${A.numFmt(counts.archive)}</strong></div>
                    <div class="note-kpi danger"><span>تنبيهات تكرار</span><strong>${A.numFmt(counts.repeatAlerts)}</strong></div>
                    <div class="note-kpi"><span>رسائل غير مرسلة</span><strong>${A.numFmt(counts.messagesPending)}</strong></div>
                </div>
            </div>
            <div class="card mt">
                <div class="tabs" id="notesTabs">${TABS.map(t => `<button class="tab ${t.id === S.tab ? 'active' : ''}" data-ntab="${t.id}">${h(t.label)}</button>`).join('')}</div>
                <div class="tab-pane" id="notesPane">${A.loading()}</div>
            </div>`;
        const add = document.getElementById('notesAdd');
        if (add) add.onclick = () => openNoteForm(null, null);
        view.querySelectorAll('[data-ntab]').forEach(btn => btn.addEventListener('click', () => {
            S.tab = btn.dataset.ntab;
            view.querySelectorAll('[data-ntab]').forEach(b => b.classList.toggle('active', b === btn));
            showTab(S.tab);
        }));
        showTab(S.tab);
    }

    // [تعديل 2026-12-27] أُعيد تسمية الدالة القديمة renderTab إلى showTab لمنع تعارض
    // الاسم مع دالة التشغيل كتبويب؛ التعارض كان يبقي كل تبويبات الملاحظات في التحميل.
    async function showTab(tab) {
        const pane = document.getElementById('notesPane');
        if (!pane) return;
        pane.innerHTML = A.loading();
        try {
            if (tab === 'records') await renderRecords(pane, 'active');
            else if (tab === 'archive') await renderRecords(pane, 'archive');
            else if (tab === 'alerts') await renderAlerts(pane);
            else if (tab === 'reports') await renderReports(pane);
            else if (tab === 'types') await renderTypes(pane);
            else if (tab === 'log') await renderLog(pane);
        } catch (err) {
            pane.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(errorText(err))}</div></div>`;
        }
    }

    // ───────────── السجل والأرشيف ─────────────
    async function renderRecords(pane, scope) {
        S.scope = scope;
        await loadList();
        const t = meta().types || S.types;
        const emps = meta().employees || [];
        const branches = meta().branches || [];
        const f = S.filters;
        const banner = scope === 'archive'
            ? `<div class="alert warning">${A.icon('lock')}<div>الأرشيف المغلق يحتوي الملاحظات الملغاة فقط. لا تُحتسب على الموظف، ولا تدخل التقارير السارية أو احتساب التكرار، ولا تظهر له، وتبقى متاحة للمخولين لأغراض الرقابة.</div></div>`
            : '';
        pane.innerHTML = `${banner}
            <div class="toolbar notes-filters">
                <input class="search" id="nf_q" placeholder="بحث برقم الملاحظة، الموظف، الرقم الوظيفي، النوع، التفاصيل..." value="${h(f.q)}">
                <select id="nf_employee"><option value="">كل الموظفين</option>${emps.map(e => `<option value="${h(e.id)}" ${f.employeeId === e.id ? 'selected' : ''}>${h((e.employeeNumber ? e.employeeNumber + ' — ' : '') + e.name)}</option>`).join('')}</select>
                <select id="nf_branch"><option value="">كل الفروع</option>${branches.map(b => `<option value="${h(b.id)}" ${f.branchId === b.id ? 'selected' : ''}>${h(b.name)}</option>`).join('')}</select>
                <select id="nf_type"><option value="">كل الأنواع</option>${t.map(x => `<option value="${h(x.id)}" ${f.typeId === x.id ? 'selected' : ''}>${h(x.name)}${x.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select>
                <select id="nf_status"><option value="">كل الحالات</option>${(meta().statuses || []).map(x => `<option value="${h(x.value)}" ${f.status === x.value ? 'selected' : ''}>${h(x.label)}</option>`).join('')}</select>
                <select id="nf_evidence"><option value="">كل الأدلة</option><option value="with" ${f.evidence === 'with' ? 'selected' : ''}>مع دليل</option><option value="without" ${f.evidence === 'without' ? 'selected' : ''}>بدون دليل</option></select>
                <input type="date" id="nf_from" value="${h(f.from)}" title="من تاريخ">
                <input type="date" id="nf_to" value="${h(f.to)}" title="إلى تاريخ">
                <button class="btn btn-sm" id="nf_search">${A.icon('search')} بحث</button>
                <button class="btn btn-sm" id="nf_clear">مسح الفلاتر</button>
                <span class="grow"></span>
                <button class="btn btn-sm" id="nf_print">${A.icon('print')} طباعة</button>
            </div>
            <div class="small muted" style="margin-bottom:8px">عدد النتائج: <strong>${A.numFmt(S.total)}</strong></div>
            ${A.table({
                columns: [
                    { key: 'noteNumber', label: 'رقم الملاحظة والحالة', render: r => `<div class="note-num-cell"><strong dir="rtl">${h(r.noteNumber || 'مسودة بدون رقم')}</strong>${statusBadge(r)}</div>` },
                    { key: 'noteDate', label: 'التاريخ والوقت', render: r => `${A.date(r.noteDate)}<div class="small muted">${h(r.noteTime || '')}</div>` },
                    { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName || '—')}</strong><div class="small muted">${h(r.employeeNumber || '')}${r.jobTitle ? ' • ' + h(r.jobTitle) : ''}</div>` },
                    { key: 'branchName', label: 'الفرع / الصندوق', render: r => `${h(r.branchName || '—')}<div class="small muted">${h(r.fundName || '')}</div>` },
                    { key: 'typeName', label: 'نوع الملاحظة', render: r => `${h(r.typeName || '—')}<div>${polarityBadge(r)}</div>` },
                    { key: 'amount', label: 'المبلغ', align: 'left', render: r => r.amount !== null && r.amount !== undefined && r.amount !== '' ? A.money(r.amount) : '<span class="muted">—</span>' },
                    { key: 'evidence', label: 'الأدلة', render: r => evidenceHtml(r, true) },
                    { key: 'recorderName', label: 'مسجل الملاحظة', render: r => h(r.recorderName || '—') }
                ],
                rows: S.notes,
                actions: r => [
                    { title: 'عرض التفاصيل', icon: 'eye', action: 'view' },
                    ...(r.can && r.can.editDraft ? [{ title: 'تعديل المسودة', icon: 'edit', action: 'edit' }] : []),
                    ...(r.can && r.can.direct ? [{ title: 'توجيه للموظف', icon: 'bell', action: 'direct' }] : []),
                    ...(r.can && r.can.cancel ? [{ title: 'إلغاء الملاحظة', icon: 'xCircle', action: 'cancel', class: 'btn-danger' }] : [])
                ],
                empty: scope === 'archive' ? 'لا توجد ملاحظات في الأرشيف المغلق' : 'لا توجد ملاحظات مطابقة — أضف أول ملاحظة'
            })}`;
        if (A.enhanceSelects) A.enhanceSelects(pane);
        bindEvidence(pane);

        const apply = async () => {
            const val = id => { const el = document.getElementById(id); return el ? el.value : ''; };
            S.filters = {
                q: val('nf_q').trim(), employeeId: val('nf_employee'), branchId: val('nf_branch'),
                typeId: val('nf_type'), status: val('nf_status'), evidence: val('nf_evidence'),
                from: val('nf_from'), to: val('nf_to')
            };
            pane.innerHTML = A.loading();
            try { await renderRecords(pane, S.scope); } catch (err) { pane.innerHTML = `<div class="alert danger"><div>${h(errorText(err))}</div></div>`; }
        };
        const searchBtn = document.getElementById('nf_search');
        if (searchBtn) searchBtn.onclick = apply;
        const qInput = document.getElementById('nf_q');
        if (qInput) qInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
        ['nf_employee', 'nf_branch', 'nf_type', 'nf_status', 'nf_evidence', 'nf_from', 'nf_to'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', apply);
        });
        const clearBtn = document.getElementById('nf_clear');
        if (clearBtn) clearBtn.onclick = () => {
            S.filters = { q: '', employeeId: '', branchId: '', typeId: '', status: '', from: '', to: '', evidence: '' };
            renderRecords(pane, S.scope);
        };
        const printBtn = document.getElementById('nf_print');
        if (printBtn) printBtn.onclick = () => printNotesList();
        bindTableActions(pane, {
            view: id => openDetail(id),
            edit: id => openNoteForm(S.byId[id]),
            direct: id => { const note = S.byId[id]; if (note) openDirect(note); },
            cancel: id => { const note = S.byId[id]; if (note) openCancel(note); }
        });
    }

    function printNotesList() {
        const rows = S.notes || [];
        if (!rows.length) return A.toast('لا توجد نتائج للطباعة', 'warning');
        A.printTable({
            title: S.scope === 'archive' ? 'كشف الملاحظات — الأرشيف المغلق' : 'كشف الملاحظات',
            subtitle: `عدد السجلات: ${A.numFmt(rows.length)}`,
            landscape: true,
            columns: [
                { label: 'رقم الملاحظة', render: r => h(r.noteNumber || 'مسودة') },
                { label: 'التاريخ', render: r => A.date(r.noteDate) },
                { label: 'الموظف', render: r => h(r.employeeName || '') },
                { label: 'الرقم الوظيفي', render: r => h(r.employeeNumber || '') },
                { label: 'الفرع', render: r => h(r.branchName || '') },
                { label: 'الصندوق', render: r => h(r.fundName || '') },
                { label: 'النوع', render: r => h(r.typeName || '') },
                { label: 'التصنيف', render: r => h(r.polarityLabel || '') },
                { label: 'التفاصيل', render: r => h(r.details || '') },
                { label: 'المبلغ', render: r => r.amount !== null && r.amount !== undefined && r.amount !== '' ? A.money(r.amount, false) : '' },
                { label: 'الأدلة', render: r => h((r.evidenceKeys || []).map(k => (EVIDENCE[k] || {}).label || '').join('، ')) },
                { label: 'الحالة', render: r => h(r.statusLabel || '') },
                { label: 'المسجل', render: r => h(r.recorderName || '') }
            ],
            rows
        });
    }

    // ───────────── نموذج إضافة/تعديل الملاحظة ─────────────
    function openNoteForm(existing, prefill) {
        const isEditDraft = !!(existing && existing.id);
        const base = isEditDraft ? existing : {};
        const init = prefill || {};
        const merged = {
            ...base,
            ...(isEditDraft ? {} : init),
            replacesNoteId: (isEditDraft ? base.replacesNoteId : init.replacesNoteId) || '',
            replacesNoteNumber: (isEditDraft ? base.replacesNoteNumber : init.replacesNoteNumber) || '',
            replacesNoteDate: (isEditDraft ? base.replacesNoteDate : init.replacesNoteDate) || ''
        };
        const attachments = (base.attachments || []).map(a => ({ ...a }));
        let videoImage = base.videoImage ? { ...base.videoImage } : null;
        const localUrls = {};
        let recorder = null;
        let chunks = [];
        let mediaStream = null;

        const employees = meta().employees || [];
        const typeList = S.types || [];
        const allTypes = typeList.filter(t => t.active !== false || (merged.typeId && t.id === merged.typeId));
        const branchOptions = (meta().branches || []).map(b => `<option value="${h(b.name)}"></option>`).join('');
        const currency = (A.state.data.settings || {}).currency || 'ر.ي';

        const modal = A.rawModal({
            title: isEditDraft
                ? `تعديل مسودة الملاحظة${merged.noteNumber ? ' — ' + merged.noteNumber : ''}`
                : (merged.replacesNoteId ? `ملاحظة بديلة عن ${merged.replacesNoteNumber || 'ملاحظة ملغاة'}` : 'إضافة ملاحظة جديدة'),
            size: 'lg',
            dismissable: true,
            body: `<form id="noteForm" class="note-form" autocomplete="off">
                ${merged.replacesNoteId ? `<div class="alert info">${A.icon('exchange')}<div>هذه الملاحظة بديلة عن الملاحظة الملغاة <strong>${h(merged.replacesNoteNumber || '')}</strong> بتاريخ ${h(A.date(merged.replacesNoteDate) || merged.replacesNoteDate || '—')}. سيُربط السجلان تلقائيًا عند الحفظ.</div></div>` : ''}
                <div class="note-form-section">
                    <h4>${A.icon('user')} بيانات الموظف</h4>
                    <div class="form-grid">
                        <div class="field"><label for="nf_employee">الموظف *</label>
                            <select id="nf_employee"><option value="">اختر الموظف...</option>${employees.map(e => `<option value="${h(e.id)}" ${merged.employeeId === e.id ? 'selected' : ''}>${h((e.employeeNumber ? e.employeeNumber + ' — ' : '') + e.name)}</option>`).join('')}</select>
                        </div>
                        <div class="field"><label>الرقم الوظيفي</label><input id="nf_empno" disabled value="${h(merged.employeeNumber || '')}"></div>
                        <div class="field"><label>الفرع</label><input id="nf_branch" disabled value="${h(merged.branchName || '')}"></div>
                        <div class="field"><label>المسمى الوظيفي</label><input id="nf_job" disabled value="${h(merged.jobTitle || '')}"></div>
                        <div class="field"><label for="nf_fund">الصندوق</label><input id="nf_fund" list="nf_fund_list" value="${h(merged.fundName || '')}" placeholder="اسم الصندوق أو الفرع"><datalist id="nf_fund_list">${branchOptions}</datalist><div class="help">يُملأ تلقائيًا باسم الفرع ويمكن تعديله</div></div>
                    </div>
                </div>
                <div class="note-form-section">
                    <h4>${A.icon('file')} بيانات الملاحظة</h4>
                    <div class="form-grid">
                        <div class="field"><label>رقم الملاحظة</label><input disabled value="${merged.noteNumber ? h(merged.noteNumber) : 'يُولّد تلقائيًا عند الحفظ ولا يمكن إدخاله يدويًا'}"></div>
                        <div class="field"><label for="nf_date">تاريخ الملاحظة *</label><input type="date" id="nf_date" value="${h(merged.noteDate || A.today())}"></div>
                        <div class="field"><label for="nf_time">وقت الملاحظة</label><input type="time" id="nf_time" value="${h((merged.noteTime || '').slice(0, 5) || nowTime())}"></div>
                        <div class="field"><label for="nf_type">نوع الملاحظة *</label>
                            <select id="nf_type"><option value="">اختر النوع...</option>${allTypes.map(t => `<option value="${h(t.id)}" ${merged.typeId === t.id ? 'selected' : ''}>${h(t.name)}${t.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select>
                            <div class="help" id="nf_type_desc"></div>
                        </div>
                        <div class="field"><label for="nf_circular">رقم التعميم المرتبط بالواقعة (إن وجد)</label><input id="nf_circular" value="${h(merged.circularNumber || '')}" placeholder="مثال: تعميم-2026-012"></div>
                        <div class="field" id="nf_amount_wrap" style="display:none"><label for="nf_amount">المبلغ (${h(currency)}) <span id="nf_amount_req">*</span></label><input type="number" id="nf_amount" min="0" step="0.01" value="${merged.amount !== null && merged.amount !== undefined ? h(merged.amount) : ''}"><div class="help">يظهر في الملاحظات المالية للعجز أو الزيادة أو الفروقات</div></div>
                    </div>
                </div>
                <div class="note-form-section">
                    <h4>${A.icon('edit')} تفاصيل الواقعة</h4>
                    <div class="field"><textarea id="nf_details" rows="4" placeholder="اكتب وصف الواقعة بدقة مع الأرقام والتواريخ المهمة...">${h(merged.details || '')}</textarea></div>
                </div>
                <div class="note-form-section">
                    <h4>${A.icon('upload')} الأدلة والمرفقات</h4>
                    <div class="note-req-banner" id="nf_evidence_req" style="display:none">${A.icon('alert')} هذا النوع يتطلب دليلًا فعليًا على الخادم: صورة أو تسجيل صوتي أو رابط فيديو. لا يكفي الوصف النصي وحده.</div>
                    <div class="note-upload-grid">
                        <div class="note-upload-box">
                            <strong>📷 صور الملاحظة</strong>
                            <div class="small muted">يمكن رفع أكثر من صورة ومعاينتها قبل وبعد الحفظ</div>
                            <div class="row" style="gap:8px;margin-top:8px">
                                <button type="button" class="btn btn-sm" id="nf_add_image">${A.icon('upload')} إضافة صور</button>
                                <input type="file" id="nf_image_file" accept="image/*" multiple class="hidden">
                            </div>
                            <div class="note-att-list" id="nf_image_list"></div>
                        </div>
                        <div class="note-upload-box">
                            <strong>🎤 التسجيل الصوتي</strong>
                            <div class="small muted">ارفع تسجيلًا صوتيًا أو سجّل من الميكروفون مباشرة، ثم اكتب تفريغه النصي</div>
                            <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
                                <button type="button" class="btn btn-sm" id="nf_add_audio">${A.icon('upload')} رفع تسجيل</button>
                                <button type="button" class="btn btn-sm" id="nf_record">🎤 بدء التسجيل</button>
                                <input type="file" id="nf_audio_file" accept="audio/*" class="hidden">
                                <span class="small muted" id="nf_rec_status"></span>
                            </div>
                            <div class="note-att-list" id="nf_audio_list"></div>
                        </div>
                    </div>
                    <div class="field mt"><label for="nf_transcript">التفريغ النصي للتسجيل الصوتي</label><textarea id="nf_transcript" rows="3" placeholder="اكتب ما ورد في التسجيل الصوتي...">${h(merged.audioTranscript || '')}</textarea></div>
                    <div class="note-video-box">
                        <strong>🎥 دليل الفيديو — لا يُرفع الفيديو إلى السيرفر</strong>
                        <div class="form-grid mt">
                            <div class="field"><label for="nf_video_url">رابط الفيديو</label><input id="nf_video_url" dir="ltr" placeholder="https://..." value="${h(merged.videoUrl || '')}"></div>
                            <div class="field"><label for="nf_video_location">مكان الفيديو الأصلي / المسار المرجعي</label><input id="nf_video_location" value="${h(merged.videoLocation || '')}" placeholder="مثال: جهاز الكاميرا — فرع باجل — تسجيل 26/12"></div>
                            <div class="field full"><label>صورة أو لقطة من الفيديو</label>
                                <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
                                    <button type="button" class="btn btn-sm" id="nf_add_vimage">${A.icon('upload')} إضافة لقطة</button>
                                    <input type="file" id="nf_vimage_file" accept="image/*" class="hidden">
                                    <span class="small muted" id="nf_vimage_name"></span>
                                    <button type="button" class="btn btn-sm hidden" id="nf_vimage_remove">${A.icon('x')} إزالة</button>
                                </div>
                                <div class="note-att-list" id="nf_vimage_list"></div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="note-form-error" id="nf_error" style="display:none"></div>
            </form>`,
            footer: `<button class="btn" id="nf_save_draft">${isEditDraft ? 'حفظ المسودة' : 'حفظ كمسودة'}</button>
                     <button class="btn btn-primary" id="nf_save_final">${A.icon('check')} حفظ الملاحظة</button>
                     <button class="btn" data-close>إلغاء</button>`,
            onOpen: (root, close) => {
                const $ = id => root.querySelector('#' + id);
                const empSel = $('nf_employee');
                const typeSel = $('nf_type');
                const dateInput = $('nf_date');
                const timeInput = $('nf_time');
                const fundInput = $('nf_fund');
                const amountWrap = $('nf_amount_wrap');
                const amountInput = $('nf_amount');
                const amountReq = $('nf_amount_req');
                const reqBanner = $('nf_evidence_req');
                const typeDesc = $('nf_type_desc');
                const errorEl = $('nf_error');
                const imageList = $('nf_image_list');
                const audioList = $('nf_audio_list');
                const vimageList = $('nf_vimage_list');
                const vimageName = $('nf_vimage_name');
                const vimageRemove = $('nf_vimage_remove');
                const recBtn = $('nf_record');
                const recStatus = $('nf_rec_status');

                const showError = message => {
                    errorEl.textContent = message || '';
                    errorEl.style.display = message ? 'block' : 'none';
                };

                const syncEmployee = () => {
                    const emp = employeeById(empSel.value);
                    $('nf_empno').value = emp.employeeNumber || '';
                    $('nf_branch').value = emp.branchName || '';
                    $('nf_job').value = emp.jobTitle || '';
                    if (!fundInput.value.trim() && emp.branchName) fundInput.value = emp.branchName;
                };
                const syncType = () => {
                    const t = typeById(typeSel.value);
                    const needAmount = !!t.requiresAmount;
                    amountWrap.style.display = needAmount ? '' : 'none';
                    amountReq.style.display = needAmount ? '' : 'none';
                    reqBanner.style.display = t.requiresEvidence ? 'flex' : 'none';
                    typeDesc.textContent = t.description || '';
                    if (!t.id) { reqBanner.style.display = 'none'; }
                };
                const attItemHtml = (att, index, kind) => `<div class="note-att-item">
                    <span class="note-att-name">${att.kind === 'audio' ? '🎤' : '📷'} ${h(att.fileName || att.storedName || 'ملف')}</span>
                    <span class="row" style="gap:4px">
                        <button type="button" class="btn btn-sm" data-preview="${kind}:${index}">معاينة</button>
                        <button type="button" class="btn btn-sm btn-danger" data-remove="${kind}:${index}">إزالة</button>
                    </span>
                </div>`;
                const renderLists = () => {
                    const images = attachments.map((a, i) => ({ a, i })).filter(x => x.a.kind !== 'audio');
                    const audios = attachments.map((a, i) => ({ a, i })).filter(x => x.a.kind === 'audio');
                    imageList.innerHTML = images.length ? images.map(x => attItemHtml(x.a, x.i, 'image')).join('') : '<div class="small muted" style="padding:6px 0">لا توجد صور مرفقة</div>';
                    audioList.innerHTML = audios.length ? audios.map(x => attItemHtml(x.a, x.i, 'audio')).join('') : '<div class="small muted" style="padding:6px 0">لا توجد تسجيلات صوتية</div>';
                    vimageList.innerHTML = videoImage ? `<div class="note-att-item"><span class="note-att-name">📷 ${h(videoImage.fileName || videoImage.storedName || 'لقطة الفيديو')}</span><span class="row" style="gap:4px"><button type="button" class="btn btn-sm" data-preview="vimage:0">معاينة</button></span></div>` : '';
                    vimageName.textContent = videoImage ? (videoImage.fileName || 'لقطة مرفقة') : '';
                    vimageRemove.classList.toggle('hidden', !videoImage);
                    root.querySelectorAll('[data-preview]').forEach(btn => {
                        btn.onclick = () => {
                            const [kind, idx] = btn.dataset.preview.split(':');
                            const att = kind === 'vimage' ? videoImage : attachments[parseInt(idx, 10)];
                            if (att) openPreview({ ...att, _localUrl: localUrls[att.storedName] });
                        };
                    });
                    root.querySelectorAll('[data-remove]').forEach(btn => {
                        btn.onclick = () => {
                            const idx = parseInt(btn.dataset.remove.split(':')[1], 10);
                            attachments.splice(idx, 1);
                            renderLists();
                        };
                    });
                };

                const uploadFile = async (file, needKind) => {
                    const uploaded = await A.upload('/notes/upload', file);
                    const data = unwrapUpload(uploaded);
                    if (!data || !data.storedName) throw new Error('تعذر رفع الملف');
                    if (needKind && data.kind !== needKind) throw new Error(needKind === 'image' ? 'الملف المحدد ليس صورة' : 'الملف المحدد ليس تسجيلًا صوتيًا');
                    localUrls[data.storedName] = URL.createObjectURL(file);
                    return data;
                };

                empSel.addEventListener('change', syncEmployee);
                typeSel.addEventListener('change', syncType);
                syncEmployee();
                syncType();

                $('nf_add_image').onclick = () => $('nf_image_file').click();
                $('nf_image_file').onchange = async e => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = '';
                    showError('');
                    for (const file of files) {
                        try {
                            if (file.size > 10 * 1024 * 1024) throw new Error('حجم الصورة يتجاوز 10 ميجابايت');
                            const data = await uploadFile(file, 'image');
                            attachments.push(data);
                            renderLists();
                        } catch (err) { showError(errorText(err)); A.toast(errorText(err), 'error'); }
                    }
                };
                $('nf_add_audio').onclick = () => $('nf_audio_file').click();
                $('nf_audio_file').onchange = async e => {
                    const file = e.target.files && e.target.files[0];
                    e.target.value = '';
                    if (!file) return;
                    showError('');
                    try {
                        if (file.size > 25 * 1024 * 1024) throw new Error('حجم التسجيل يتجاوز 25 ميجابايت');
                        const data = await uploadFile(file, 'audio');
                        attachments.push(data);
                        renderLists();
                    } catch (err) { showError(errorText(err)); A.toast(errorText(err), 'error'); }
                };
                recBtn.onclick = async () => {
                    if (recorder && recorder.state === 'recording') {
                        recorder.stop();
                        return;
                    }
                    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
                        return A.toast('المتصفح لا يدعم التسجيل الصوتي — استخدم زر رفع تسجيل', 'warning');
                    }
                    try {
                        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        recorder = new MediaRecorder(mediaStream);
                        chunks = [];
                        recorder.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
                        recorder.onstop = async () => {
                            try { mediaStream.getTracks().forEach(tr => tr.stop()); } catch (_) {}
                            recBtn.textContent = '🎤 بدء التسجيل';
                            recStatus.textContent = '';
                            const type = (recorder && recorder.mimeType) || 'audio/webm';
                            const blob = new Blob(chunks, { type });
                            if (!blob.size) return;
                            const ext = /mp4/.test(type) ? 'm4a' : (/ogg/.test(type) ? 'ogg' : 'webm');
                            const file = new File([blob], `recording-${Date.now()}.${ext}`, { type });
                            try {
                                const data = await uploadFile(file, 'audio');
                                attachments.push(data);
                                renderLists();
                                A.toast('تم رفع التسجيل الصوتي');
                            } catch (err) { showError(errorText(err)); A.toast(errorText(err), 'error'); }
                        };
                        recorder.start();
                        recBtn.textContent = '⏹ إيقاف التسجيل';
                        recStatus.textContent = 'جارٍ التسجيل...';
                    } catch (err) {
                        recStatus.textContent = '';
                        A.toast('تعذر الوصول إلى الميكروفون — اسمح بالوصول أو استخدم رفع تسجيل', 'error');
                    }
                };
                $('nf_add_vimage').onclick = () => $('nf_vimage_file').click();
                $('nf_vimage_file').onchange = async e => {
                    const file = e.target.files && e.target.files[0];
                    e.target.value = '';
                    if (!file) return;
                    showError('');
                    try {
                        if (file.size > 10 * 1024 * 1024) throw new Error('حجم الصورة يتجاوز 10 ميجابايت');
                        const data = await uploadFile(file, 'image');
                        data.kind = 'video_image';
                        videoImage = data;
                        renderLists();
                    } catch (err) { showError(errorText(err)); A.toast(errorText(err), 'error'); }
                };
                vimageRemove.onclick = () => { videoImage = null; renderLists(); };
                renderLists();

                const cleanMeta = a => ({
                    id: a.id, storedName: a.storedName, fileName: a.fileName, ext: a.ext,
                    kind: a.kind, mime: a.mime, size: a.size, uploadedAt: a.uploadedAt, uploadedBy: a.uploadedBy
                });
                const payload = () => ({
                    employeeId: empSel.value, typeId: typeSel.value,
                    noteDate: dateInput.value, noteTime: timeInput.value,
                    fundName: fundInput.value.trim(),
                    circularNumber: $('nf_circular').value.trim(),
                    amount: amountInput.value === '' ? null : Number(amountInput.value),
                    details: $('nf_details').value.trim(),
                    attachments: attachments.map(cleanMeta),
                    videoImage: videoImage ? cleanMeta(videoImage) : null,
                    audioTranscript: $('nf_transcript').value.trim(),
                    videoUrl: $('nf_video_url').value.trim(),
                    videoLocation: $('nf_video_location').value.trim(),
                    replacesNoteId: merged.replacesNoteId || ''
                });
                const stopRecording = () => {
                    try { if (recorder && recorder.state === 'recording') recorder.stop(); } catch (_) {}
                    try { if (mediaStream) mediaStream.getTracks().forEach(tr => tr.stop()); } catch (_) {}
                };
                const save = async finalize => {
                    showError('');
                    const body = payload();
                    if (!body.employeeId) return showError('اختر الموظف');
                    if (!body.typeId) return showError('اختر نوع الملاحظة');
                    if (finalize && body.details.length < 3) return showError('اكتب تفاصيل الواقعة');
                    const finalBtn = $('nf_save_final');
                    const draftBtn = $('nf_save_draft');
                    finalBtn.disabled = true;
                    draftBtn.disabled = true;
                    try {
                        let res;
                        if (isEditDraft) {
                            if (finalize) res = await A.post(`/notes/${encodeURIComponent(existing.id)}/finalize`, body);
                            else res = await A.put(`/notes/${encodeURIComponent(existing.id)}`, body);
                        } else {
                            res = await A.post('/notes', { ...body, draft: !finalize });
                        }
                        stopRecording();
                        close();
                        A.toast((res && res.message) || (finalize ? 'تم حفظ الملاحظة' : 'تم حفظ المسودة'));
                        await afterChange();
                    } catch (err) {
                        showError(errorText(err));
                    } finally {
                        finalBtn.disabled = false;
                        draftBtn.disabled = false;
                    }
                };
                $('nf_save_draft').onclick = () => save(false);
                $('nf_save_final').onclick = () => save(true);
                $('noteForm').addEventListener('submit', e => { e.preventDefault(); save(true); });
            }
        });
        return modal;
    }

    // ───────────── عرض تفاصيل الملاحظة ─────────────
    async function openDetail(id, given) {
        if (!id) return;
        let note = given || null;
        if (!note || A.can('notes', 'view')) {
            try {
                const res = await A.get('/notes/' + encodeURIComponent(id));
                note = (res && res.data) || note;
            } catch (err) {
                if (!note) return A.toast(errorText(err), 'error');
            }
        }
        if (!note) return;
        S.byId[note.id] = note;
        if (!A.can('notes', 'view') || !note.can) return openShared(note);
        openAuthorizedDetail(note);
    }

    function mediaInfoHtml(note) {
        const atts = note.attachments || [];
        const blocks = [];
        atts.forEach(att => {
            blocks.push(`<div class="note-media-item ${att.kind === 'audio' ? 'audio' : 'image'}">
                <div class="note-media-head"><span>${att.kind === 'audio' ? '🎤' : '📷'} ${h(att.fileName || att.storedName || '')}</span>
                <button type="button" class="btn btn-sm" data-open-att="${h(att.storedName)}" data-att-kind="${h(att.kind || '')}">${A.icon('eye')} ${att.kind === 'audio' ? 'تشغيل' : 'معاينة'}</button></div>
                ${att.kind === 'audio' ? '<audio controls preload="none" data-audio-src="' + h(att.storedName) + '" style="width:100%;margin-top:6px"></audio>' : ''}
            </div>`);
        });
        if (note.videoImage) {
            blocks.push(`<div class="note-media-item image">
                <div class="note-media-head"><span>🎬 لقطة من الفيديو: ${h(note.videoImage.fileName || '')}</span>
                <button type="button" class="btn btn-sm" data-open-att="${h(note.videoImage.storedName)}" data-att-kind="image">${A.icon('eye')} معاينة</button></div>
            </div>`);
        }
        if (note.videoUrl || note.videoLocation) {
            blocks.push(`<div class="note-media-item video">
                <div class="note-media-head"><span>🎥 فيديو</span>
                ${note.videoUrl ? `<button type="button" class="btn btn-sm" data-open-video="${h(note.videoUrl)}">${A.icon('eye')} فتح رابط الفيديو</button>` : ''}</div>
                ${note.videoUrl ? `<div class="small muted" dir="ltr" style="margin-top:4px;word-break:break-all">${h(note.videoUrl)}</div>` : ''}
                ${note.videoLocation ? `<div class="small" style="margin-top:4px">مكان الفيديو الأصلي: ${h(note.videoLocation)}</div>` : ''}
            </div>`);
        }
        if (note.audioTranscript) {
            blocks.push(`<div class="note-media-item transcript">
                <div class="note-media-head"><span>📝 التفريغ النصي</span></div>
                <div class="note-transcript">${h(note.audioTranscript).replace(/\n/g, '<br>')}</div>
            </div>`);
        }
        return blocks.length ? blocks.join('') : `<div class="small muted">لا توجد مرفقات أو أدلة مسجلة لهذه الملاحظة.</div>`;
    }

    function showDeliveryResult(note, res) {
        const delivery = (res && res.delivery) || {};
        const gateway = (res && res.gateway) || {};
        const modal = A.rawModal({
            title: 'نتيجة توجيه الملاحظة',
            body: `<div class="alert warning">${A.icon('alert')}<div>${h((res && res.message) || '')}</div></div>
                <div class="note-info-grid">
                    <div><span>رقم الملاحظة</span><strong>${h(note.noteNumber || '')}</strong></div>
                    <div><span>الموظف</span><strong>${h(note.employeeName || '')}</strong></div>
                    <div><span>اسم المرسل</span><strong>${h(delivery.sender || gateway.sender || 'TShahathiEx')}</strong></div>
                    <div><span>حالة الرسالة</span><strong>${h(delivery.statusLabel || MESSAGE_STATUS.not_configured)}</strong></div>
                    <div><span>المستلم</span><strong>${h(delivery.recipientName || note.employeeName || '')}</strong></div>
                    <div><span>الهاتف</span><strong dir="ltr">${h(delivery.recipientPhone || 'غير مسجل')}</strong></div>
                    <div><span>حالة البوابة</span><strong>${h(gateway.label || 'غير متصلة')}</strong></div>
                </div>
                <div class="small muted mt">الرسالة محفوظة في قائمة انتظار الرسائل بحالة «لم تُرسل». لا يُعلن نجاح الإرسال إلا بعد تأكيد بوابة الرسائل في مرحلة لاحقة.</div>`,
            footer: '<button class="btn btn-primary" data-close>تم</button>',
            onOpen: (root, close) => {
                const btn = root.querySelector('[data-close]');
                if (btn) btn.addEventListener('click', () => { close(); afterChange(); });
            }
        });
        return modal;
    }

    function openAuthorizedDetail(note) {
        const logRows = note.log || [];
        const can = note.can || {};
        const actions = [];
        if (can.editDraft) actions.push(`<button class="btn" id="ndEdit">${A.icon('edit')} تعديل المسودة</button>`);
        if (can.review) actions.push(`<button class="btn" id="ndReview">${A.icon('checkCircle')} مراجعة</button>`);
        if (can.save) actions.push(`<button class="btn" id="ndSave">${A.icon('lock')} حفظ (محفوظة)</button>`);
        if (can.convert) actions.push(`<button class="btn" id="ndConvert">${A.icon('alert')} تحويل لمخالفة</button>`);
        if (can.direct) actions.push(`<button class="btn" id="ndDirect">${A.icon('bell')} ${note.directedToEmployee ? 'إعادة توجيه للموظف' : 'توجيه للموظف'}</button>`);
        actions.push(`<button class="btn" id="ndPrint">${A.icon('print')} طباعة</button>`);
        if (can.cancel) actions.push(`<button class="btn btn-danger" id="ndCancel">${A.icon('xCircle')} إلغاء الملاحظة</button>`);

        const cancelledAlert = note.status === 'cancelled'
            ? `<div class="alert danger">${A.icon('lock')}<div><strong>ملاحظة ملغاة — محفوظة في الأرشيف المغلق.</strong><br>السبب: ${h(note.cancelReasonLabel || '')}${note.cancelReasonText ? ' — ' + h(note.cancelReasonText) : ''}<br>ألغاها: ${h(note.cancelledByName || '—')} • ${note.cancelledAt ? A.dateTime(note.cancelledAt) : '—'}. لا تُحتسب على الموظف ولا تظهر له ولا تدخل في التقارير السارية أو احتساب التكرار.</div></div>`
            : '';
        const linked = [];
        if (note.replacesNoteNumber) linked.push(`هذه الملاحظة بديلة عن الملاحظة الملغاة <strong>${h(note.replacesNoteNumber)}</strong> بتاريخ ${h(A.date(note.replacesNoteDate) || note.replacesNoteDate || '—')}.`);
        if (note.replacedByNoteNumber) linked.push(`استُبدلت هذه الملاحظة بالملاحظة <strong>${h(note.replacedByNoteNumber)}</strong>${note.replacedByAt ? ' بتاريخ ' + A.dateTime(note.replacedByAt) : ''}.`);
        const rep = note.repetition
            ? `<div class="alert warning">${A.icon('alert')}<div><strong>تنبيه تكرار:</strong> تكررت ملاحظات من النوع «${h(note.repetition.typeName)}» على الموظف ${h(note.repetition.employeeName)} <strong>${A.numFmt(note.repetition.count)} مرات</strong> (حد التنبيه ${A.numFmt(note.repetition.threshold)}).<br>الأرقام: ${h((note.repetition.noteNumbers || []).join('، '))}<br>التواريخ: ${h((note.repetition.dates || []).join('، '))}</div></div>`
            : '';

        const modal = A.rawModal({
            title: `الملاحظة ${note.noteNumber || 'مسودة'}`,
            size: 'lg',
            body: `<div class="note-detail">
                <div class="note-detail-head">
                    <div class="note-detail-number">${h(note.noteNumber || 'مسودة بدون رقم')}</div>
                    <div class="row" style="gap:6px;flex-wrap:wrap">${statusBadge(note)} ${polarityBadge(note)}<span class="badge">${h(note.typeName || '')}</span>${note.typeActive === false ? '<span class="badge">نوع موقوف</span>' : ''}</div>
                    <div class="small muted" style="margin-top:6px">مسجل الملاحظة: ${h(note.recorderName || '—')}${note.createdAt ? ' • ' + A.dateTime(note.createdAt) : ''}</div>
                </div>
                ${cancelledAlert}
                ${linked.length ? `<div class="alert info">${A.icon('exchange')}<div>${linked.join('<br>')}</div></div>` : ''}
                ${rep}
                <div class="note-info-grid">
                    <div><span>الموظف</span><strong>${h(note.employeeName || '—')}</strong></div>
                    <div><span>الرقم الوظيفي</span><strong>${h(note.employeeNumber || '—')}</strong></div>
                    <div><span>الفرع</span><strong>${h(note.branchName || '—')}</strong></div>
                    <div><span>الصندوق</span><strong>${h(note.fundName || '—')}</strong></div>
                    <div><span>المسمى الوظيفي</span><strong>${h(note.jobTitle || '—')}</strong></div>
                    <div><span>التاريخ والوقت</span><strong>${A.date(note.noteDate)} ${h(note.noteTime || '')}</strong></div>
                    <div><span>نوع الملاحظة</span><strong>${h(note.typeName || '—')}</strong></div>
                    <div><span>رقم التعميم المرتبط</span><strong>${h(note.circularNumber || '—')}</strong></div>
                    <div><span>المبلغ</span><strong>${note.amount !== null && note.amount !== undefined && note.amount !== '' ? A.money(note.amount) : '—'}</strong></div>
                    <div><span>الحالة</span><strong>${h(note.statusLabel || '')}</strong></div>
                    ${note.violationNumber ? `<div><span>رقم المخالفة المرتبطة</span><strong>${h(note.violationNumber)}${note.violationLink ? ` <a href="${h(note.violationLink)}">عرض المخالفة</a>` : ''}</strong></div>` : ''}
                    ${note.directedToEmployee ? `<div><span>موجهة للموظف</span><strong>نعم — ${note.directedAt ? A.dateTime(note.directedAt) : ''} بواسطة ${h(note.directedByName || '')}</strong></div>` : ''}
                </div>
                <div class="note-section"><h4>تفاصيل الواقعة</h4><div class="note-details-text">${h(note.details || '').replace(/\n/g, '<br>')}</div></div>
                <div class="note-section"><h4>الأدلة والمرفقات</h4>${evidenceHtml(note, true)}${mediaInfoHtml(note)}</div>
                <div class="note-section"><h4>سجل العمليات والتغييرات</h4>
                    ${logRows.length ? `<div class="table-wrap"><table class="data note-log-table"><thead><tr><th>الوقت</th><th>الإجراء</th><th>المستخدم</th><th>التفاصيل</th></tr></thead><tbody>${logRows.map(l => `<tr><td>${l.at ? A.dateTime(l.at) : ''}</td><td>${h(l.actionLabel || l.action || '')}</td><td>${h(l.byName || '')}</td><td>${h(l.details || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">لا توجد عمليات مسجلة</div>'}
                </div>
            </div>`,
            footer: `${actions.join('')}<span class="grow"></span><button class="btn" data-close>إغلاق</button>`,
            onOpen: (root, close) => {
                bindEvidence(root);
                root.querySelectorAll('[data-open-att]').forEach(btn => btn.onclick = () => {
                    const att = [...(note.attachments || []), ...(note.videoImage ? [note.videoImage] : [])].find(a => a && a.storedName === btn.dataset.openAtt);
                    if (att) openPreview({ ...att, kind: att.kind || btn.dataset.attKind });
                    else {
                        openPreview({ storedName: btn.dataset.openAtt, kind: btn.dataset.attKind === 'audio' ? 'audio' : 'image', fileName: '' });
                    }
                });
                root.querySelectorAll('[data-audio-src]').forEach(el => {
                    el.onplay = async () => {
                        if (el.dataset.loaded) return;
                        try {
                            const url = await A.blobUrl('/notes/file/' + encodeURIComponent(el.dataset.audioSrc), 'audio/webm');
                            el.src = url;
                            el.dataset.loaded = '1';
                            el.play().catch(() => {});
                        } catch (err) { A.toast(errorText(err), 'error'); }
                    };
                });
                root.querySelectorAll('[data-open-video]').forEach(btn => btn.onclick = () => openVideoLink(btn.dataset.openVideo));
                const after = async message => { close(); if (message) A.toast(message); await afterChange(); };
                const editBtn = root.querySelector('#ndEdit');
                if (editBtn) editBtn.onclick = () => { close(); openNoteForm(note); };
                const printBtn = root.querySelector('#ndPrint');
                if (printBtn) printBtn.onclick = () => printNote(note);
                const reviewBtn = root.querySelector('#ndReview');
                if (reviewBtn) reviewBtn.onclick = async () => {
                    if (!(await A.confirm({ title: 'مراجعة الملاحظة', message: `تغيير حالة الملاحظة <strong>${h(note.noteNumber)}</strong> إلى «تمت مراجعتها»؟`, confirmLabel: 'مراجعة' }))) return;
                    try { const res = await A.post(`/notes/${encodeURIComponent(note.id)}/status`, { status: 'reviewed' }); await after(res.message); }
                    catch (err) { A.toast(errorText(err), 'error'); }
                };
                const saveBtn = root.querySelector('#ndSave');
                if (saveBtn) saveBtn.onclick = async () => {
                    if (!(await A.confirm({ title: 'حفظ الملاحظة', message: `تغيير حالة الملاحظة <strong>${h(note.noteNumber)}</strong> إلى «محفوظة»؟ السجل المحفوظ لا يُعدل بصمت.`, confirmLabel: 'حفظ' }))) return;
                    try { const res = await A.post(`/notes/${encodeURIComponent(note.id)}/status`, { status: 'saved' }); await after(res.message); }
                    catch (err) { A.toast(errorText(err), 'error'); }
                };
                const convertBtn = root.querySelector('#ndConvert');
                if (convertBtn) convertBtn.onclick = () => {
                    close();
                    A.formModal({
                        title: `تحويل الملاحظة ${note.noteNumber} إلى مخالفة`,
                        fields: [
                            { key: 'violationNumber', label: 'رقم المخالفة المرتبطة *', required: true, full: true, help: 'تُربط الملاحظة برقم المخالفة؛ نافذة المخالفات خارج نطاق هذه المهمة ويُحفظ المرجع للربط المستقبلي.' }
                        ],
                        submitLabel: 'تحويل لمخالفة',
                        onSubmit: async values => {
                            const res = await A.post(`/notes/${encodeURIComponent(note.id)}/status`, { status: 'converted', violationNumber: values.violationNumber });
                            A.closeModal();
                            A.toast(res.message);
                            await afterChange();
                        }
                    });
                };
                const directBtn = root.querySelector('#ndDirect');
                if (directBtn) directBtn.onclick = async () => {
                    const ok = await A.confirm({
                        title: 'توجيه الملاحظة للموظف',
                        message: `ستصبح الملاحظة <strong>${h(note.noteNumber)}</strong> مرئية للموظف ${h(note.employeeName || '')} فقط، وتُسجل له رسالة SMS باسم المرسل TShahathiEx. ملاحظة: بوابة SMS والوتس قيد التطوير وغير متصلة الآن، فستُحفظ الرسالة كغير مرسلة.`,
                        confirmLabel: 'توجيه'
                    });
                    if (!ok) return;
                    try {
                        const res = await A.post(`/notes/${encodeURIComponent(note.id)}/direct`, {});
                        close();
                        if (res.data) S.byId[note.id] = res.data;
                        showDeliveryResult(note, res);
                    } catch (err) { A.toast(errorText(err), 'error'); }
                };
                const cancelBtn = root.querySelector('#ndCancel');
                if (cancelBtn) cancelBtn.onclick = () => { close(); openCancel(note); };
            }
        });
        return modal;
    }

    function printNote(note) {
        const row = (label, value) => value !== '' && value !== null && value !== undefined
            ? `<tr><th style="width:190px">${h(label)}</th><td>${h(String(value)).replace(/\n/g, '<br>')}</td></tr>` : '';
        const atts = (note.attachments || []).map(a => `${a.kind === 'audio' ? 'تسجيل صوتي' : 'صورة'}: ${a.fileName || a.storedName}`).join(' — ');
        const ev = (note.evidenceKeys || []).map(k => (EVIDENCE[k] || {}).label || '').join('، ');
        const html = `<table class="data note-print-table"><tbody>
            ${row('رقم الملاحظة', note.noteNumber || 'مسودة')}
            ${row('الحالة', note.statusLabel)}
            ${row('نوع الملاحظة / التصنيف', `${note.typeName || ''}${note.polarityLabel ? ' — ' + note.polarityLabel : ''}`)}
            ${row('الموظف', `${note.employeeName || ''} (${note.employeeNumber || ''})`)}
            ${row('الفرع / الصندوق', `${note.branchName || ''} / ${note.fundName || ''}`)}
            ${row('المسمى الوظيفي', note.jobTitle || '')}
            ${row('التاريخ والوقت', `${A.date(note.noteDate)} ${note.noteTime || ''}`)}
            ${row('المبلغ', note.amount !== null && note.amount !== undefined && note.amount !== '' ? A.money(note.amount) : '')}
            ${row('رقم التعميم المرتبط', note.circularNumber || '')}
            ${row('تفاصيل الواقعة', note.details || '')}
            ${row('مؤشرات الأدلة', ev || 'بدون دليل')}
            ${row('المرفقات', atts)}
            ${row('رابط الفيديو', note.videoUrl || '')}
            ${row('مكان الفيديو الأصلي', note.videoLocation || '')}
            ${row('التفريغ النصي', note.audioTranscript || '')}
            ${row('مسجل الملاحظة', note.recorderName || '')}
            ${row('رقم المخالفة', note.violationNumber || '')}
        </tbody></table>`;
        A.print({
            title: `الملاحظة ${note.noteNumber || 'مسودة'}`,
            subtitle: note.typeName || '',
            filters: [{ label: 'الموظف', value: note.employeeName || '' }, { label: 'الحالة', value: note.statusLabel || '' }],
            html
        });
    }

    function openShared(note) {
        if (!note) return;
        S.byId[note.id] = S.byId[note.id] || note;
        const modal = A.rawModal({
            title: `ملاحظة موجهة إليك — ${note.noteNumber || ''}`,
            size: 'lg',
            body: `<div class="note-detail">
                <div class="note-detail-head">
                    <div class="note-detail-number">${h(note.noteNumber || '')}</div>
                    <div class="row" style="gap:6px;flex-wrap:wrap">${statusBadge(note)} ${polarityBadge(note)}<span class="badge">${h(note.typeName || '')}</span></div>
                    <div class="small muted" style="margin-top:6px">موجهة إليك بواسطة: ${h(note.directedByName || '')}${note.directedAt ? ' • ' + A.dateTime(note.directedAt) : ''}</div>
                </div>
                <div class="note-info-grid">
                    <div><span>الموظف</span><strong>${h(note.employeeName || '')}</strong></div>
                    <div><span>الرقم الوظيفي</span><strong>${h(note.employeeNumber || '')}</strong></div>
                    <div><span>الفرع</span><strong>${h(note.branchName || '')}</strong></div>
                    <div><span>المسمى الوظيفي</span><strong>${h(note.jobTitle || '')}</strong></div>
                    <div><span>التاريخ والوقت</span><strong>${A.date(note.noteDate)} ${h(note.noteTime || '')}</strong></div>
                    <div><span>نوع الملاحظة</span><strong>${h(note.typeName || '')}</strong></div>
                    <div><span>رقم التعميم المرتبط</span><strong>${h(note.circularNumber || '—')}</strong></div>
                    <div><span>المبلغ</span><strong>${note.amount !== null && note.amount !== undefined && note.amount !== '' ? A.money(note.amount) : '—'}</strong></div>
                    <div><span>مسجل الملاحظة</span><strong>${h(note.recorderName || '—')}</strong></div>
                </div>
                <div class="note-section"><h4>تفاصيل الواقعة</h4><div class="note-details-text">${h(note.details || '').replace(/\n/g, '<br>')}</div></div>
                <div class="note-section"><h4>الأدلة والمرفقات</h4>${evidenceHtml(note, true)}${mediaInfoHtml(note)}</div>
            </div>`,
            footer: `<button class="btn" id="nsPrint">${A.icon('print')} طباعة</button><span class="grow"></span><button class="btn btn-primary" data-close>إغلاق</button>`,
            onOpen: root => {
                bindEvidence(root);
                root.querySelectorAll('[data-open-att]').forEach(btn => btn.onclick = () => {
                    const att = [...(note.attachments || []), ...(note.videoImage ? [note.videoImage] : [])].find(a => a && a.storedName === btn.dataset.openAtt);
                    openPreview(att || { storedName: btn.dataset.openAtt, kind: btn.dataset.attKind === 'audio' ? 'audio' : 'image', fileName: '' });
                });
                root.querySelectorAll('[data-audio-src]').forEach(el => {
                    el.onplay = async () => {
                        if (el.dataset.loaded) return;
                        try {
                            el.src = await A.blobUrl('/notes/file/' + encodeURIComponent(el.dataset.audioSrc), 'audio/webm');
                            el.dataset.loaded = '1';
                            el.play().catch(() => {});
                        } catch (err) { A.toast(errorText(err), 'error'); }
                    };
                });
                root.querySelectorAll('[data-open-video]').forEach(btn => btn.onclick = () => openVideoLink(btn.dataset.openVideo));
                const printBtn = root.querySelector('#nsPrint');
                if (printBtn) printBtn.onclick = () => printNote(note);
            }
        });
        return modal;
    }

    // ───────────── الإلغاء وإنشاء بديل ─────────────
    function openCancel(note, onCancel) {
        if (!note) return;
        const reasons = meta().cancelReasons || [];
        const modal = A.rawModal({
            title: `إلغاء الملاحظة ${note.noteNumber || 'المسودة'}`,
            body: `<div class="alert warning">${A.icon('alert')}<div>إلغاء الملاحظة لا يحذفها نهائيًا: تُنقل إلى الأرشيف المغلق، ولا تُحتسب على الموظف، ولا تدخل التقارير السارية أو احتساب التكرار، ولا تظهر له. يبقى السجل متاحًا للمخولين لأغراض الرقابة.</div></div>
                <div class="field"><label for="nc_reason">سبب الإلغاء *</label><select id="nc_reason"><option value="">اختر السبب...</option>${reasons.map(r => `<option value="${h(r.code)}">${h(r.label)}</option>`).join('')}</select></div>
                <div class="field"><label for="nc_text">تفاصيل سبب الإلغاء</label><textarea id="nc_text" rows="3" placeholder="اكتب توضيحًا للسبب (إلزامي في «خطأ إدخال آخر» و«قرار إداري»)"></textarea></div>
                <div class="field checkbox"><input type="checkbox" id="nc_replace" checked><label for="nc_replace">إنشاء ملاحظة جديدة بديلة مرتبطة بهذه الملاحظة برقمها وتاريخها</label></div>
                <div class="note-form-error" id="nc_error" style="display:none"></div>`,
            footer: `<button class="btn btn-danger" id="nc_confirm">${A.icon('xCircle')} تأكيد الإلغاء</button><button class="btn" data-close>رجوع</button>`,
            onOpen: (root, close) => {
                const errorEl = root.querySelector('#nc_error');
                root.querySelector('#nc_confirm').onclick = async () => {
                    const reasonCode = root.querySelector('#nc_reason').value;
                    const reasonText = root.querySelector('#nc_text').value.trim();
                    const makeReplacement = root.querySelector('#nc_replace').checked;
                    if (!reasonCode) { errorEl.textContent = 'سبب الإلغاء مطلوب'; errorEl.style.display = 'block'; return; }
                    errorEl.style.display = 'none';
                    const btn = root.querySelector('#nc_confirm');
                    btn.disabled = true;
                    try {
                        const res = await A.post(`/notes/${encodeURIComponent(note.id)}/cancel`, { reasonCode, reasonText });
                        close();
                        A.toast((res && res.message) || 'تم إلغاء الملاحظة');
                        if (makeReplacement) {
                            const prefill = {
                                employeeId: note.employeeId, typeId: note.typeId,
                                noteDate: note.noteDate || A.today(), noteTime: note.noteTime || nowTime(),
                                fundName: note.fundName || '', circularNumber: note.circularNumber || '',
                                amount: note.amount, details: note.details || '',
                                replacesNoteId: note.id, replacesNoteNumber: note.noteNumber || 'مسودة',
                                replacesNoteDate: note.noteDate || ''
                            };
                            if (onCancel) await onCancel(prefill); else openNoteForm(null, prefill);
                        } else {
                            await afterChange();
                        }
                    } catch (err) {
                        btn.disabled = false;
                        errorEl.textContent = errorText(err);
                        errorEl.style.display = 'block';
                    }
                };
            }
        });
        return modal;
    }

    function openDirect(note) {
        if (!note) return;
        A.confirm({
            title: 'توجيه الملاحظة للموظف',
            message: `ستصبح الملاحظة <strong>${h(note.noteNumber || '')}</strong> مرئية للموظف ${h(note.employeeName || '')} فقط، وتُسجل له رسالة SMS باسم المرسل TShahathiEx. ملاحظة: بوابة SMS والوتس قيد التطوير وغير متصلة الآن، فستُحفظ الرسالة كغير مرسلة.`,
            confirmLabel: 'توجيه'
        }).then(async ok => {
            if (!ok) return;
            try {
                const res = await A.post(`/notes/${encodeURIComponent(note.id)}/direct`, {});
                if (res.data) S.byId[note.id] = res.data;
                showDeliveryResult(note, res);
            } catch (err) { A.toast(errorText(err), 'error'); }
        });
    }

    // ───────────── التنبيهات ─────────────
    async function renderAlerts(pane) {
        const res = await A.get('/notes/alerts');
        const d = res.data || {};
        const repeat = d.repeat || [];
        const quality = d.quality || [];
        const messages = d.messages || [];
        const gw = d.gateway || {};
        pane.innerHTML = `
            <div class="alert warning">${A.icon('bell')}<div><strong>بوابة الرسائل:</strong> ${h(gw.label || 'SMS والوتس قيد التطوير — غير متصلة')} — اسم المرسل المعتمد: <strong>${h(gw.sender || 'TShahathiEx')}</strong>. تُسجل الرسائل ولا تُرسل الآن، ولا يُعلن نجاح أي إرسال قبل تأكيد البوابة.</div></div>
            <div class="card mt">
                <div class="card-head"><h3>تنبيهات تكرار الملاحظات</h3><span class="spacer"></span><span class="badge warning">حد التنبيه: ${A.numFmt(d.repeatThreshold || 3)} مرات${d.repeatWindowDays ? ' — خلال ' + A.numFmt(d.repeatWindowDays) + ' يومًا' : ' — كل الفترات'}</span></div>
                <div class="card-pad">${A.table({
                    columns: [
                        { key: 'employeeName', label: 'الموظف', render: g => `<strong>${h(g.employeeName)}</strong><div class="small muted">${h(g.employeeNumber || '')} • ${h(g.branchName || '')}</div>` },
                        { key: 'typeName', label: 'نوع الملاحظة', render: g => `${h(g.typeName)}<div>${polarityBadge(g)}</div>` },
                        { key: 'count', label: 'عدد التكرار', align: 'left', render: g => `<strong>${A.numFmt(g.count)}</strong>` },
                        { key: 'threshold', label: 'حد التنبيه', align: 'left', render: g => A.numFmt(g.threshold) },
                        { key: 'noteNumbers', label: 'أرقام الملاحظات', render: g => h((g.noteNumbers || []).join('، ')) },
                        { key: 'dates', label: 'تواريخ التسجيل', render: g => h((g.dates || []).join('، ')) }
                    ],
                    rows: repeat,
                    actions: g => [{ title: 'عرض ملاحظات الموظف', icon: 'eye', action: 'filterRepeat' }],
                    empty: 'لا توجد ملاحظات مكررة بلغت حد التنبيه'
                })}</div>
            </div>
            <div class="card mt">
                <div class="card-head"><h3>تنبيهات جودة إدخال الملاحظات</h3><span class="spacer"></span><span class="badge">حد التنبيه: ${A.numFmt(d.qualityThreshold || 3)} أخطاء ونسبة ${A.numFmt(d.qualityRateThreshold || 30)}%</span></div>
                <div class="card-pad">${A.table({
                    columns: [
                        { key: 'userName', label: 'المستخدم', render: r => `<strong>${h(r.userName)}</strong>${r.isAlert ? ' <span class="badge danger">تنبيه</span>' : ''}` },
                        { key: 'monthLabel', label: 'الشهر' },
                        { key: 'totalNotes', label: 'إجمالي الإدخالات', align: 'left' },
                        { key: 'inputErrors', label: 'أخطاء الإدخال', align: 'left', render: r => `<strong>${A.numFmt(r.inputErrors)}</strong>` },
                        { key: 'commonErrorType', label: 'نوع الخطأ الأكثر تكرارًا', render: r => h(r.commonErrorType || '—') },
                        { key: 'errorRate', label: 'نسبة الأخطاء', align: 'left', render: r => A.numFmt(r.errorRate, 1) + '%' },
                        { key: 'lastCancelledAt', label: 'آخر إلغاء', render: r => r.lastCancelledAt ? A.dateTime(r.lastCancelledAt) : '—' }
                    ],
                    rows: quality,
                    empty: 'لا توجد أخطاء إدخال هذا الشهر'
                })}</div>
            </div>
            <div class="card mt">
                <div class="card-head"><h3>سجل الرسائل (قائمة الانتظار)</h3><span class="spacer"></span><span class="small muted">لم تُرسل أي رسالة — البوابة غير متصلة</span></div>
                <div class="card-pad">${A.table({
                    columns: [
                        { key: 'createdAt', label: 'التاريخ', render: m => A.dateTime(m.createdAt) },
                        { key: 'purpose', label: 'الغرض', render: m => h(PURPOSES[m.purpose] || m.purpose || '') },
                        { key: 'recipientName', label: 'المستلم', render: m => `${h(m.recipientName || '—')}<div class="small muted" dir="ltr">${h(m.recipientPhone || 'لا يوجد هاتف')}</div>` },
                        { key: 'noteNumber', label: 'رقم الملاحظة', render: m => h(m.noteNumber || '—') },
                        { key: 'sender', label: 'المرسل', render: m => h(m.sender || 'TShahathiEx') },
                        { key: 'status', label: 'حالة الإرسال', render: m => `<span class="badge warning">${h(m.statusLabel || MESSAGE_STATUS[m.status] || m.status || '')}</span>` },
                        { key: 'attempts', label: 'المحاولات', align: 'left' }
                    ],
                    rows: messages,
                    actions: m => (A.can('notes', 'edit') ? [{ title: 'إعادة محاولة الإرسال', icon: 'refresh', action: 'retryMsg' }] : []),
                    empty: 'لا توجد رسائل مسجلة'
                })}</div>
            </div>`;
        bindTableActions(pane, {
            filterRepeat: id => {
                const g = repeat.find(x => x.key === id || x.employeeId === id);
                if (!g) return;
                S.filters = { q: '', employeeId: g.employeeId, branchId: '', typeId: g.typeId, status: '', from: '', to: '', evidence: '' };
                S.tab = 'records';
                renderShell(currentView);
            },
            retryMsg: async id => {
                try {
                    const res = await A.post(`/notes/messages/${encodeURIComponent(id)}/retry`, {});
                    A.toast((res && res.message) || 'لم تُرسل الرسالة — البوابة غير متصلة', 'warning');
                    await renderAlerts(pane);
                } catch (err) { A.toast(errorText(err), 'error'); }
            }
        });
    }

    // ───────────── التقارير ─────────────
    function reportFilterFields(report) {
        const filters = report.filters || [];
        const f = S.reportFilters || {};
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const parts = [];
        const has = key => filters.includes(key);
        if (has('date')) parts.push(`<div class="field"><label>اليوم</label><input type="date" id="nr_date" value="${h(f.date || A.today())}"></div>`);
        if (has('year')) parts.push(`<div class="field"><label>السنة</label><input type="number" id="nr_year" min="2000" max="2100" value="${h(f.year || year)}"></div>`);
        if (has('month')) parts.push(`<div class="field"><label>الشهر</label><select id="nr_month" data-nosearch="1">${Array.from({ length: 12 }, (_, i) => i + 1).map(m => `<option value="${m}" ${Number(f.month || month) === m ? 'selected' : ''}>${A.monthName(m)}</option>`).join('')}</select></div>`);
        if (has('employee')) parts.push(`<div class="field"><label>الموظف</label><select id="nr_employee"><option value="">اختر الموظف...</option>${(meta().employees || []).map(e => `<option value="${h(e.id)}" ${f.employeeId === e.id ? 'selected' : ''}>${h((e.employeeNumber ? e.employeeNumber + ' — ' : '') + e.name)}</option>`).join('')}</select></div>`);
        if (has('branch')) parts.push(`<div class="field"><label>الفرع</label><select id="nr_branch"><option value="">اختر الفرع...</option>${(meta().branches || []).map(b => `<option value="${h(b.id)}" ${f.branchId === b.id ? 'selected' : ''}>${h(b.name)}</option>`).join('')}</select></div>`);
        if (has('fund')) parts.push(`<div class="field"><label>الصندوق</label><input id="nr_fund" value="${h(f.fund || '')}" placeholder="اسم الصندوق أو الفرع"></div>`);
        if (has('type')) parts.push(`<div class="field"><label>نوع الملاحظة</label><select id="nr_type"><option value="">كل الأنواع</option>${S.types.map(t => `<option value="${h(t.id)}" ${f.typeId === t.id ? 'selected' : ''}>${h(t.name)}</option>`).join('')}</select></div>`);
        if (has('status')) parts.push(`<div class="field"><label>الحالة</label><select id="nr_status" data-nosearch="1"><option value="all" ${(!f.status || f.status === 'all') ? 'selected' : ''}>المحفوظة والملغاة معًا</option><option value="saved" ${f.status === 'saved' ? 'selected' : ''}>المحفوظة فقط (نشط)</option><option value="cancelled" ${f.status === 'cancelled' ? 'selected' : ''}>الملغاة فقط (الأرشيف المقفل)</option></select></div>`);
        if (has('from')) parts.push(`<div class="field"><label>من تاريخ</label><input type="date" id="nr_from" value="${h(f.from || '')}"></div>`);
        if (has('to')) parts.push(`<div class="field"><label>إلى تاريخ</label><input type="date" id="nr_to" value="${h(f.to || '')}"></div>`);
        return parts.join('') || '<div class="small muted">هذا التقرير لا يحتاج فلاتر إضافية</div>';
    }

    function collectReportFilters() {
        const val = id => { const el = document.getElementById(id); return el ? el.value : undefined; };
        const out = {};
        const set = (key, value) => { if (value !== undefined) out[key] = String(value || '').trim(); };
        set('date', val('nr_date'));
        set('year', val('nr_year'));
        set('month', val('nr_month'));
        set('employeeId', val('nr_employee'));
        set('branchId', val('nr_branch'));
        set('fund', val('nr_fund'));
        set('typeId', val('nr_type'));
        set('status', val('nr_status'));
        set('from', val('nr_from'));
        set('to', val('nr_to'));
        return out;
    }

    function renderReportResult() {
        const box = document.getElementById('noteReportResult');
        if (!box) return;
        const result = S.reportResult;
        if (!result) { box.innerHTML = ''; return; }
        const rows = result.rows || [];
        const columns = (result.columns || []).map(c => ({
            key: c.key, label: c.label, align: c.align || '',
            render: r => c.key === 'details'
                ? `<span title="${h(r[c.key] || '')}">${h(String(r[c.key] || '').slice(0, 80))}${String(r[c.key] || '').length > 80 ? '…' : ''}</span>`
                : (c.key === 'amount' && r[c.key] !== '' && r[c.key] !== null && r[c.key] !== undefined ? A.money(r[c.key]) : h(r[c.key] === null || r[c.key] === undefined ? '' : String(r[c.key])))
        }));
        box.innerHTML = `<div class="toolbar" style="border-bottom:0;padding:0 0 10px">
                <strong>${h(result.name || '')}</strong>
                <span class="badge info">عدد السجلات: ${A.numFmt(result.count || 0)}</span>
                <span class="grow"></span>
                <button class="btn btn-sm" id="nr_print">${A.icon('print')} طباعة</button>
                <button class="btn btn-sm" id="nr_export">${A.icon('download')} تصدير Excel</button>
            </div>
            ${A.table({ columns, rows, empty: 'لا توجد بيانات مطابقة لهذا التقرير' })}`;
        const printBtn = document.getElementById('nr_print');
        if (printBtn) printBtn.onclick = () => {
            if (!rows.length) return A.toast('لا توجد بيانات للطباعة', 'warning');
            A.printTable({
                title: result.name, subtitle: `عدد السجلات: ${A.numFmt(rows.length)}`, landscape: true,
                columns: (result.columns || []).map(c => ({
                    label: c.label,
                    render: r => {
                        const v = r[c.key];
                        if (c.key === 'amount' && v !== '' && v !== null && v !== undefined) return A.money(v, false);
                        return h(v === null || v === undefined ? '' : String(v));
                    }
                })),
                rows
            });
        };
        const exportBtn = document.getElementById('nr_export');
        if (exportBtn) exportBtn.onclick = async () => {
            try {
                await A.downloadPost('/notes/reports/export', { report: S.reportId, filters: S.reportFilters || {}, format: 'xlsx' }, `notes-${S.reportId}-${A.today()}.xlsx`);
            } catch (err) { A.toast(errorText(err), 'error'); }
        };
    }

    async function runNotesReport() {
        const box = document.getElementById('noteReportResult');
        if (box) box.innerHTML = A.loading();
        try {
            S.reportFilters = collectReportFilters();
            const res = await A.post('/notes/reports/run', { report: S.reportId, filters: S.reportFilters });
            S.reportResult = res.data || null;
            renderReportResult();
        } catch (err) {
            if (box) box.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(errorText(err))}</div></div>`;
        }
    }

    function renderReports(pane) {
        const reports = meta().reports || [];
        if (!S.reportId || !reports.some(r => r.id === S.reportId)) S.reportId = (reports[0] || {}).id || 'daily_notes';
        const current = reports.find(r => r.id === S.reportId) || {};
        pane.innerHTML = `<div class="note-report-head">
                <div class="form-grid">
                    <div class="field full"><label for="nr_report">التقرير</label><select id="nr_report">${reports.map(r => `<option value="${h(r.id)}" ${r.id === S.reportId ? 'selected' : ''}>${h(r.name)}</option>`).join('')}</select><div class="help" id="nr_desc">${h(current.description || '')}</div></div>
                </div>
                <div class="form-grid" id="nr_filters">${reportFilterFields(current)}</div>
                <div class="row" style="gap:8px;flex-wrap:wrap">
                    <button class="btn btn-primary" id="nr_run">${A.icon('search')} تشغيل التقرير</button>
                    <span class="small muted">التقارير تعرض الملاحظات السارية فقط، ما عدا تقرير الأرشيف المغلق وتقرير جودة الإدخال.</span>
                </div>
            </div>
            <div id="noteReportResult" class="mt"></div>`;
        if (A.enhanceSelects) A.enhanceSelects(pane);
        const reportSel = document.getElementById('nr_report');
        reportSel.onchange = () => {
            S.reportId = reportSel.value;
            S.reportFilters = {};
            S.reportResult = null;
            renderReports(pane);
        };
        document.getElementById('nr_run').onclick = () => runNotesReport();
        runNotesReport();
    }

    // ───────────── الأنواع والإعدادات ─────────────
    function typeModal(type) {
        const editing = !!type;
        A.formModal({
            title: editing ? `تعديل نوع الملاحظة — ${type.name}` : 'نوع ملاحظة جديد',
            size: 'lg',
            fields: [
                { key: 'name', label: 'اسم النوع', required: true, full: true },
                { key: 'polarity', label: 'التصنيف', type: 'select', required: true, options: (meta().polarities || []).map(p => ({ value: p.value, label: p.label })) },
                { key: 'order', label: 'ترتيب الظهور', type: 'number', min: 1 },
                { key: 'description', label: 'الوصف / الوقائع المشمولة', type: 'textarea', full: true, rows: 2 },
                { key: 'requiresEvidence', label: 'الدليل إلزامي لهذا النوع (لا يُحفظ بدون صورة أو صوت أو رابط فيديو)', type: 'checkbox', full: true },
                { key: 'requiresAmount', label: 'يتطلب إدخال مبلغ (للملاحظات المالية: عجز، زيادة، فروقات)', type: 'checkbox', full: true },
                { key: 'active', label: 'النوع نشط ومتاح للسجلات الجديدة', type: 'checkbox', full: true }
            ],
            values: editing ? { ...type } : { name: '', polarity: 'neutral', description: '', requiresEvidence: false, requiresAmount: false, active: true, order: (S.types.reduce((m, t) => Math.max(m, Number(t.order) || 0), 0) + 1) },
            submitLabel: editing ? 'حفظ التعديلات' : 'إضافة النوع',
            onSubmit: async values => {
                const payload = {
                    name: values.name, polarity: values.polarity, description: values.description || '',
                    requiresEvidence: !!values.requiresEvidence, requiresAmount: !!values.requiresAmount,
                    active: values.active !== false, order: values.order || undefined
                };
                if (editing) await A.put('/notes/types/' + encodeURIComponent(type.id), payload);
                else await A.post('/notes/types', payload);
                A.closeModal();
                A.toast(editing ? 'تم حفظ نوع الملاحظة' : 'تمت إضافة نوع الملاحظة');
                await loadMeta();
                const pane = document.getElementById('notesPane');
                if (pane) await renderTypes(pane);
            }
        });
    }

    async function renderTypes(pane) {
        await loadMeta();
        const perms = meta().permissions || {};
        const canManage = !!perms.manageTypes;
        const types = S.types || [];
        const settings = S.settings || {};
        pane.innerHTML = `
            <div class="note-gateway card-pad">
                <div><strong>بوابة الرسائل (SMS / واتس):</strong> ${h(GATEWAY_TEXT())}</div>
                <div class="small muted" style="margin-top:4px">اسم المرسل المعتمد: <strong>TShahathiEx</strong> — تُسجل الرسائل في قائمة الانتظار ولا يُعلن إرسالها حتى تتصل البوابة في مرحلة لاحقة.</div>
            </div>
            <div class="card mt">
                <div class="card-head"><h3>أنواع الملاحظات (${A.numFmt(types.length)} نوعًا)</h3><span class="spacer"></span>${canManage ? `<button class="btn btn-primary btn-sm" id="ntAdd">${A.icon('plus')} نوع ملاحظة جديد</button>` : ''}</div>
                <div class="card-pad">
                    <div class="alert info" style="margin-bottom:12px">${A.icon('shield')}<div>لا يُحذف أي نوع مستخدم: يمكنك إيقاف استخدامه للسجلات الجديدة مع الاحتفاظ بالسجلات القديمة. حدّد لكل نوع هل الدليل إلزامي وهل يتطلب مبلغًا، وتصنيفه (إيجابي / سلبي / مالي / عام).</div></div>
                    ${A.table({
                        columns: [
                            { key: 'order', label: 'الترتيب', align: 'left', render: t => A.numFmt(t.order || 0) },
                            { key: 'name', label: 'النوع', render: t => `<strong>${h(t.name)}</strong>${t.default ? ' <span class="badge">افتراضي</span>' : ''}${t.active === false ? ' <span class="badge">موقوف</span>' : ''}<div class="small muted">${h(t.description || '')}</div>` },
                            { key: 'polarity', label: 'التصنيف', render: t => `<span class="badge ${POLARITY_TONE[t.polarity] || ''}">${h(t.polarityLabel || '')}</span>` },
                            { key: 'requiresEvidence', label: 'الدليل إلزامي', render: t => t.requiresEvidence ? '<span class="badge danger">إلزامي</span>' : '<span class="badge">اختياري</span>' },
                            { key: 'requiresAmount', label: 'يتطلب مبلغًا', render: t => t.requiresAmount ? '<span class="badge warning">نعم</span>' : '<span class="muted">—</span>' },
                            { key: 'active', label: 'الحالة', render: t => t.active === false ? '<span class="badge">موقوف</span>' : '<span class="badge success">نشط</span>' }
                        ],
                        rows: types,
                        actions: t => canManage ? [
                            { title: 'تعديل النوع', icon: 'edit', action: 'editType' },
                            { title: t.active === false ? 'تفعيل الاستخدام' : 'إيقاف الاستخدام للسجلات الجديدة', icon: t.active === false ? 'checkCircle' : 'lock', action: 'toggleType' }
                        ] : [],
                        empty: 'لا توجد أنواع ملاحظات'
                    })}
                </div>
            </div>
            <div class="card mt">
                <div class="card-head"><h3>إعدادات الملاحظات والتكرار وجودة الإدخال</h3></div>
                <div class="card-pad">
                    <div class="form-grid">
                        <div class="field"><label for="nset_rep_threshold">حد التكرار لتنبيه الإدارة (عدد المرات) *</label><input type="number" id="nset_rep_threshold" min="1" max="100" value="${h(settings.repetitionThreshold || 3)}"><div class="help">عند وصول ملاحظات نفس النوع على نفس الموظف إلى هذا العدد يصدر التنبيه. المستبعد: الملاحظات الملغاة والمسودات.</div></div>
                        <div class="field"><label for="nset_rep_window">نافذة احتساب التكرار (بالأيام)</label><input type="number" id="nset_rep_window" min="0" max="3650" value="${h(settings.repetitionWindowDays || 0)}"><div class="help">0 = احتساب كل الفترات (الافتراضي). قيمة أكبر تحصر التكرار في آخر عدد من الأيام قبل آخر ملاحظة.</div></div>
                        <div class="field"><label for="nset_err_threshold">حد أخطاء الإدخال لتنبيه جودة الإدخال *</label><input type="number" id="nset_err_threshold" min="1" max="100" value="${h(settings.qualityErrorThreshold || 3)}"></div>
                        <div class="field"><label for="nset_err_rate">نسبة الأخطاء من إجمالي الإدخالات (%) *</label><input type="number" id="nset_err_rate" min="1" max="100" value="${h(settings.qualityErrorRate || 30)}"><div class="help">يصدر تنبيه جودة الإدخال عند تجاوز الحدين معًا خلال الشهر.</div></div>
                    </div>
                    <div class="row" style="gap:8px;flex-wrap:wrap">
                        ${canManage ? `<button class="btn btn-primary" id="nsetSave">${A.icon('check')} حفظ الإعدادات</button>` : '<span class="small muted">لا تملك صلاحية تعديل الإعدادات</span>'}
                        <span class="small muted">تُدار قائمة الأنواع التي تتطلب دليلًا من عمود «الدليل إلزامي» في جدول الأنواع أعلاه.</span>
                    </div>
                </div>
            </div>`;
        bindTableActions(pane, {
            editType: id => { const t = S.types.find(x => x.id === id); if (t) typeModal(t); },
            toggleType: async id => {
                const t = S.types.find(x => x.id === id);
                if (!t) return;
                const next = t.active === false;
                if (!next) {
                    const ok = await A.confirm({
                        title: 'إيقاف نوع الملاحظة',
                        message: `سيتوقف استخدام النوع «${h(t.name)}» للسجلات الجديدة، وتبقى جميع السجلات القديمة محفوظة بنوعها. متابعة؟`,
                        confirmLabel: 'إيقاف الاستخدام'
                    });
                    if (!ok) return;
                }
                try {
                    await A.put('/notes/types/' + encodeURIComponent(id), { active: next });
                    A.toast(next ? 'تم تفعيل النوع' : 'تم إيقاف النوع للسجلات الجديدة');
                    await loadMeta();
                    await renderTypes(pane);
                } catch (err) { A.toast(errorText(err), 'error'); }
            }
        });
        const addBtn = document.getElementById('ntAdd');
        if (addBtn) addBtn.onclick = () => typeModal(null);
        const saveBtn = document.getElementById('nsetSave');
        if (saveBtn) saveBtn.onclick = async () => {
            try {
                const payload = {
                    repetitionThreshold: document.getElementById('nset_rep_threshold').value,
                    repetitionWindowDays: document.getElementById('nset_rep_window').value,
                    qualityErrorThreshold: document.getElementById('nset_err_threshold').value,
                    qualityErrorRate: document.getElementById('nset_err_rate').value
                };
                const res = await A.put('/notes/settings', payload);
                A.toast((res && res.message) || 'تم حفظ الإعدادات');
                await loadMeta();
                if (currentView && document.getElementById('notesPane')) renderShell(currentView);
            } catch (err) { A.toast(errorText(err), 'error'); }
        };
    }

    function GATEWAY_TEXT() {
        return ((meta().gateway || {}).label) || 'قيد التطوير — غير متصلة';
    }

    // ───────────── سجل العمليات ─────────────
    async function renderLog(pane) {
        const qs = new URLSearchParams();
        qs.set('limit', '300');
        if (S.logQuery) qs.set('q', S.logQuery);
        const res = await A.get('/notes/log?' + qs.toString());
        const rows = res.data || [];
        pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0">
                <input class="search" id="nl_q" placeholder="بحث في سجل العمليات..." value="${h(S.logQuery)}">
                <button class="btn btn-sm" id="nl_search">${A.icon('search')} بحث</button>
                <span class="grow"></span>
                <span class="small muted">إجمالي العمليات: ${A.numFmt(res.total || rows.length)} — السجل غير قابل للتعديل من المستخدمين</span>
            </div>
            ${A.table({
                columns: [
                    { key: 'at', label: 'الوقت', render: l => l.at ? A.dateTime(l.at) : '' },
                    { key: 'noteNumber', label: 'رقم الملاحظة', render: l => l.noteId ? `<button type="button" class="btn btn-sm" data-log-note="${h(l.noteId)}">${h(l.noteNumber || 'عرض')}</button>` : `<span class="muted">—</span>` },
                    { key: 'actionLabel', label: 'الإجراء', render: l => h(l.actionLabel || l.action || '') },
                    { key: 'byName', label: 'المستخدم', render: l => h(l.byName || '') },
                    { key: 'details', label: 'التفاصيل', render: l => h(l.details || '') }
                ],
                rows,
                empty: 'لا توجد عمليات مسجلة'
            })}`;
        document.getElementById('nl_search').onclick = () => {
            S.logQuery = document.getElementById('nl_q').value.trim();
            renderLog(pane);
        };
        document.getElementById('nl_q').addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); S.logQuery = e.target.value.trim(); renderLog(pane); }
        });
        pane.querySelectorAll('[data-log-note]').forEach(btn => btn.onclick = () => openDetail(btn.dataset.logNote));
    }

    // ───────────── تشغيل الوحدة ─────────────
    // [تعطيل 2026-12-26] وحدة الملاحظات لم تعد مسارًا مستقلًا
    // A.registerModule('notes', {
    //     render: async view => {
    //         currentView = view;
    //         view.innerHTML = A.loading();
    //         try {
    //             await loadMeta();
    //             await loadList();
    //             renderShell(view);
    //         } catch (err) {
    //             view.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(errorText(err))}</div></div>`;
    //         }
    //     }
    // });

    // [تعديل 2026-12-27] تشغيل الملاحظات كتبويب داخل مديول المستحقات والخصومات
    async function renderTabHost(host) {
        currentView = host;
        host.innerHTML = A.loading();
        try {
            await loadMeta();
            await loadList();
            renderShell(host);
        } catch (err) {
            host.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(errorText(err))}</div></div>`;
        }
    }

    // واجهات مساعدة للخدمة الذاتية وملف الموظف
    A.notes = {
        renderTab: renderTabHost,
        openShared,
        openFromProfile: async (id, rows) => {
            if (A.can('notes', 'view')) return openDetail(id);
            const found = (rows || []).find(n => n.id === id);
            if (found) return openShared(found);
            A.toast('الملاحظة غير متاحة', 'error');
        }
    };
})();
