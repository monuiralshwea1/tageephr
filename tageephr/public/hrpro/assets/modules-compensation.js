'use strict';

/* ═══════════════════════════════════════════════════════════════
   [إضافة 2026-12-26] تبويبات «المستحقات والخصومات» الجديدة:
   - الحوافز والمكافآت (مطوّرة وفق الوثيقة: أنواع، اعتماد، سري)
   - المخالفات (درجات، ربط بملاحظة/تعميم/لائحة، توقيع ورفض، إنذار نهائي)
   - المتغيرات المالية (خصم/إضافة مرتبط برقم، اعتماد، انعكاس على الراتب)
   - التعميمات (إداري/مالي بترقيم مستقل، تتبع قراءة/توقيع، إلغاء واستبدال)
   لا تُنشئ هذه الملف نافذة مستقلة؛ تُستدعى من تبويبات مديول compensation.
   ═══════════════════════════════════════════════════════════════ */

(function () {
    const A = window.App;
    const h = A.h;

    const S = {};

    const KIND_CFG = {
        violations: { label: 'المخالفات', module: 'violations', addLabel: 'إضافة مخالفة', typesLabel: 'درجات المخالفة',
            intro: 'العقاب الرسمي المرتبط بملاحظة وتعيميم ومادة لائحة. لا تُحذف؛ الإلغاء ينقلها للأرشيف المغلق.' },
        variables: { label: 'المتغيرات المالية', module: 'variables', addLabel: 'إضافة متغير مالي', typesLabel: 'أنواع المتغيرات المالية',
            intro: 'الخصومات والإضافات التي تؤثر على الراتب. كل متغير يجب أن يرتبط برقم مخالفة أو رقم ملاحظة.' },
        circulars: { label: 'التعميمات', module: 'circulars', addLabel: 'إصدار تعميم', typesLabel: 'أنواع التعميمات',
            intro: 'الأوامر الرسمية للموظفين (إداري/مالي). تُكتب داخل النظام، وتُتابع قراءتها وتوقيعها، وتُلغى وتستبدل دون حذف.' },
        incentives: { label: 'الحوافز والمكافآت', module: 'compensation', addLabel: 'حافز / مكافأة', typesLabel: 'أنواع الحوافز',
            intro: 'الحوافز والمكافآت المعتمدة تُضاف تلقائيًا إلى كشف الراتب في شهرها. الحافز الخاص السري لا يراه إلا المخولون.' }
    };

    const stateOf = kind => {
        if (!S[kind]) S[kind] = { meta: null, rows: [], counts: {}, filters: { q: '', status: '', typeId: '', employeeId: '', direction: '', from: '', to: '', salaryMonth: '', salaryYear: '', month: '', year: '' }, scope: 'active', pane: null };
        return S[kind];
    };
    const formatMoney = v => A.money(v);
    const statusTone = { pending_signature: 'warning', active: 'success', signed_archived: 'info', refused_signature: 'danger', cancelled: '',
        pending: 'warning', approved: 'success', calculated: 'purple', rejected: 'danger', archived: 'info' };
    const badge = r => `<span class="badge ${statusTone[r.status] || ''}">${h(r.statusLabel || r.status || '')}</span>`;
    const typeById = (kind, id) => ((stateOf(kind).meta || {}).types || []).find(t => t.id === id) || {};
    const empOptions = (kind, selected) => ((stateOf(kind).meta || {}).employees || [])
        .map(e => `<option value="${h(e.id)}" ${selected === e.id ? 'selected' : ''}>${h((e.employeeNumber ? e.employeeNumber + ' — ' : '') + e.name)}</option>`).join('');
    const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: A.monthName(i + 1) }));
    const errorText = err => (err && err.message) || 'تعذر تنفيذ العملية';
    const unwrapUpload = res => { const inner = res && res.message !== undefined ? res.message : res; return (inner && inner.data) || inner || {}; };
    const evidenceLabels = { pdf: '📄 ورقة PDF', image: '📷 صورة', audio: '🎤 صوت', transcript: '📝 تفريغ', video: '🎥 فيديو', link: '🔗 رابط', none: '🚫 بدون دليل' };
    const evHtml = r => `<div class="note-ev-list">${(r.evidenceKeys || ['none']).map(k => `<span class="note-ev ${k === 'pdf' ? 'transcript' : k === 'link' ? 'audio' : k}">${h(evidenceLabels[k] || k)}</span>`).join('')}</div>`;

    // ───────────── تحميل البيانات ─────────────
    async function loadMeta(kind, force) {
        const st = stateOf(kind);
        if (st.meta && !force) return st.meta;
        const res = await A.get('/control/meta?kind=' + encodeURIComponent(kind));
        st.meta = res || {};
        st.counts = res.counts || {};
        return st.meta;
    }

    async function loadList(kind) {
        const st = stateOf(kind);
        const params = new URLSearchParams();
        params.set('kind', kind);
        params.set('scope', st.scope || 'active');
        Object.entries(st.filters || {}).forEach(([key, value]) => { if (String(value || '').trim()) params.set(key, String(value).trim()); });
        const res = await A.get('/control/list?' + params.toString());
        st.rows = res.data || [];
        st.counts = res.counts || st.counts || {};
        return st;
    }

    async function refreshKind(kind) {
        const st = stateOf(kind);
        try { await loadMeta(kind, true); } catch (_) {}
        if (st.pane && st.pane.isConnected) await renderWindow(kind, st.pane);
        else await A.route();
    }

    // ───────────── نافذة العرض الرئيسية ─────────────
    async function renderWindow(kind, pane) {
        const cfg = KIND_CFG[kind];
        const st = stateOf(kind);
        st.pane = pane;
        pane.innerHTML = A.loading();
        try {
            await loadMeta(kind, true);
            await loadList(kind);
        } catch (err) {
            pane.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(errorText(err))}</div></div>`;
            return;
        }
        const meta = st.meta || {};
        const can = meta.permissions || {};

        const kpis = kind === 'violations' ? [
            ['سارية', st.counts.active], ['بانتظار التوقيع', st.counts.pending_signature],
            ['موقعة ومؤرشفة', st.counts.signed], ['رفض التوقيع', st.counts.refused],
            ['إنذار قارب على الانتهاء', st.counts.warningSoon, 'warning'], ['إنذار منتهٍ — يستحق فصل', st.counts.warningExpired, 'danger']
        ] : kind === 'variables' ? [
            ['بانتظار الاعتماد', st.counts.pending, 'warning'], ['معتمدة', st.counts.approved],
            ['انحسبت في الراتب', st.counts.calculated], ['ملغاة', st.counts.cancelled],
            ['إجمالي الإضافات المعتمدة', formatMoney(st.counts.additionsTotal)], ['إجمالي الخصومات المعتمدة', formatMoney(st.counts.deductionsTotal), 'danger']
        ] : kind === 'circulars' ? [
            ['سارية الآن', st.counts.activeNow], ['بانتظار التوقيع', st.counts.pending_signature, 'warning'],
            ['مؤرشفة', st.counts.archived], ['ملغاة (أرشيف)', st.counts.cancelled],
            ['إقرارات القراءة', st.counts.acks], ['الإجمالي', st.counts.total]
        ] : [
            ['بانتظار الاعتماد', st.counts.pending, 'warning'], ['معتمدة', st.counts.approved],
            ['مرفوضة', st.counts.rejected], ['ملغاة', st.counts.cancelled],
            ['إجمالي المعتمد', formatMoney(st.counts.approvedTotal)],
            ['إجمالي الحافز السري', meta.confidentialTotal === null || meta.confidentialTotal === undefined ? '—' : formatMoney(meta.confidentialTotal)]
        ];

        const alertHtml = (kind === 'violations' && (meta.alerts || []).length)
            ? `<div class="alert ${meta.alerts.some(a => a.level === 'danger') ? 'danger' : 'warning'}">${A.icon('alert')}<div>${meta.alerts.map(a => `<div><strong>${h(a.number || '')}</strong> — ${h(a.employeeName || '')}: ${h(a.message)} <span class="small muted">(${h(a.warningEndDate || '')})</span></div>`).join('')}</div></div>`
            : '';
        const queueWarn = !['violations', 'variables'].includes(kind)
            ? ''
            : `<div class="alert warning" style="margin-bottom:10px">${A.icon('bell')}<div><strong>بوابة SMS والوتس:</strong> قيد التطوير وغير متصلة حاليًا — تُسجل الرسائل كغير مرسلة باسم المرسل <strong>TShahathiEx</strong> ولا يُعلن نجاح الإرسال.</div></div>`;

        const f = st.filters;
        const typeOptions = (meta.types || []).filter(t => t.active !== false || f.typeId === t.id)
            .map(t => `<option value="${h(t.id)}" ${f.typeId === t.id ? 'selected' : ''}>${h(t.name)}${t.active === false ? ' (موقوف)' : ''}</option>`).join('');
        const statusOptions = (meta.statuses || []).map(s => `<option value="${h(s.value)}" ${f.status === s.value ? 'selected' : ''}>${h(s.label)}</option>`).join('');
        const extraFilter = kind === 'variables'
            ? `<select id="cf_dir"><option value="">كل الاتجاهات</option><option value="addition" ${f.direction === 'addition' ? 'selected' : ''}>إضافة</option><option value="deduction" ${f.direction === 'deduction' ? 'selected' : ''}>خصم</option></select>`
            : '';
        const scopeOptions = `<option value="active" ${st.scope === 'active' ? 'selected' : ''}>السجلات النشطة</option><option value="archive" ${st.scope === 'archive' ? 'selected' : ''}>الأرشيف المغلق (ملغاة/مؤرشفة)</option>`;

        pane.innerHTML = `<div class="card notes-hero">
                <div class="notes-hero-main">
                    <div class="notes-hero-icon">${A.icon(kind === 'incentives' ? 'money' : kind === 'variables' ? 'wallet' : kind === 'circulars' ? 'file' : 'alert')}</div>
                    <div class="notes-hero-text"><h2>${h(cfg.label)}</h2><p>${h(cfg.intro)}</p></div>
                    <span class="spacer"></span>
                    ${can.add ? `<button class="btn btn-primary" id="cwAdd">${A.icon('plus')} ${h(cfg.addLabel)}</button>` : ''}
                    ${can.manageTypes ? `<button class="btn" id="cwTypes">${A.icon('settings')} ${h(cfg.typesLabel)}</button>` : ''}
                </div>
                <div class="notes-kpis">${kpis.map(k => `<div class="note-kpi ${k[2] || ''}"><span>${h(k[0])}</span><strong>${typeof k[1] === 'number' || typeof k[1] === 'string' ? (typeof k[1] === 'number' ? A.numFmt(k[1]) : k[1]) : h(k[1] || 0)}</strong></div>`).join('')}</div>
            </div>
            <div class="card mt">
                ${alertHtml}${queueWarn}
                <div class="toolbar notes-filters" style="padding:0 0 12px;border:0">
                    <input class="search" id="cf_q" placeholder="بحث بالرقم، الموظف، النوع، التفاصيل..." value="${h(f.q)}">
                    <select id="cf_scope2">${scopeOptions}</select>
                    <select id="cf_status"><option value="">كل الحالات</option>${statusOptions}</select>
                    <select id="cf_type"><option value="">كل الأنواع</option>${typeOptions}</select>
                    ${extraFilter}
                    <select id="cf_employee"><option value="">كل الموظفين</option>${(meta.employees || []).map(e => `<option value="${h(e.id)}" ${f.employeeId === e.id ? 'selected' : ''}>${h((e.employeeNumber ? e.employeeNumber + ' — ' : '') + e.name)}</option>`).join('')}</select>
                    ${kind === 'variables' ? `<select id="cf_smonth"><option value="">كل الأشهر</option>${MONTHS.map(m => `<option value="${m.value}" ${f.salaryMonth === m.value ? 'selected' : ''}>${h(m.label)}</option>`).join('')}</select><input type="number" id="cf_syear" placeholder="السنة" value="${h(f.salaryYear)}" style="width:90px">` : ''}
                    ${kind === 'incentives' ? `<select id="cf_month"><option value="">كل الأشهر</option>${MONTHS.map(m => `<option value="${m.value}" ${f.month === m.value ? 'selected' : ''}>${h(m.label)}</option>`).join('')}</select><input type="number" id="cf_year" placeholder="السنة" value="${h(f.year)}" style="width:90px">` : ''}
                    <input type="date" id="cf_from" value="${h(f.from)}" title="من تاريخ">
                    <input type="date" id="cf_to" value="${h(f.to)}" title="إلى تاريخ">
                    <button class="btn btn-sm" id="cwSearch">${A.icon('search')} بحث</button>
                    <button class="btn btn-sm" id="cwClear">مسح الفلاتر</button>
                    <span class="grow"></span>
                    <span class="small muted">النتائج: <strong>${A.numFmt(st.rows.length)}</strong></span>
                </div>
                <div id="cwTable">${tableHtml(kind, st.rows)}</div>
            </div>`;

        if (A.enhanceSelects) A.enhanceSelects(pane);
        const addBtn = pane.querySelector('#cwAdd');
        if (addBtn) addBtn.onclick = () => openForm(kind, null);
        const typesBtn = pane.querySelector('#cwTypes');
        if (typesBtn) typesBtn.onclick = () => openTypes(kind);

        const apply = async () => {
            const val = id => { const el = pane.querySelector('#' + id); return el ? el.value : ''; };
            st.scope = val('cf_scope2') || 'active';
            st.filters = {
                q: val('cf_q').trim(), status: val('cf_status'), typeId: val('cf_type'),
                employeeId: val('cf_employee'), direction: val('cf_dir'),
                from: val('cf_from'), to: val('cf_to'),
                salaryMonth: val('cf_smonth'), salaryYear: val('cf_syear'),
                month: val('cf_month'), year: val('cf_year')
            };
            try {
                await loadList(kind);
                pane.querySelector('#cwTable').innerHTML = tableHtml(kind, st.rows);
                bindTable(kind, pane);
                const counter = pane.querySelector('.toolbar .small.muted strong');
                if (counter) counter.textContent = A.numFmt(st.rows.length);
            } catch (err) { A.toast(errorText(err), 'error'); }
        };
        pane.querySelector('#cwSearch').onclick = apply;
        pane.querySelector('#cf_q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
        ['cf_scope2', 'cf_status', 'cf_type', 'cf_employee', 'cf_dir', 'cf_from', 'cf_to', 'cf_smonth', 'cf_syear', 'cf_month', 'cf_year'].forEach(id => {
            const el = pane.querySelector('#' + id);
            if (el) el.addEventListener('change', apply);
        });
        pane.querySelector('#cwClear').onclick = () => {
            st.scope = 'active';
            st.filters = { q: '', status: '', typeId: '', employeeId: '', direction: '', from: '', to: '', salaryMonth: '', salaryYear: '', month: '', year: '' };
            renderWindow(kind, pane);
        };
        bindTable(kind, pane);
    }

    function tableHtml(kind, rows) {
        if (kind === 'violations') {
            return A.table({
                columns: [
                    { key: 'number', label: 'الرقم والحالة', render: r => `<div class="note-num-cell"><strong>${h(r.number || '')}</strong>${badge(r)}</div>` },
                    { key: 'violationDate', label: 'التاريخ والوقت', render: r => `${A.date(r.violationDate)}<div class="small muted">${h(r.violationTime || '')}</div>` },
                    { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName || '—')}</strong><div class="small muted">${h(r.employeeNumber || '')}${r.branchName ? ' • ' + h(r.branchName) : ''}</div>` },
                    { key: 'degreeName', label: 'الدرجة', render: r => `${h(r.degreeName || '—')}${r.warningAlert === 'expired' ? ' <span class="badge danger">انتهى الإنذار</span>' : r.warningAlert === 'soon' ? ` <span class="badge warning">متبقٍ ${A.numFmt(r.warningDaysLeft)} يوم</span>` : ''}` },
                    { key: 'links', label: 'الربط', render: r => `<span class="small">ملاحظة: ${h(r.noteNumber || '—')}<br>تعميم: ${h(r.circularNumber || '—')}<br>مادة: ${h(r.articleRef || '—')}</span>` },
                    { key: 'description', label: 'الوصف', render: r => h(String(r.description || '').slice(0, 80)) + (String(r.description || '').length > 80 ? '…' : '') },
                    { key: 'signatureLabel', label: 'التوقيع', render: r => h(r.signatureLabel || '') },
                    { key: 'evidence', label: 'الأدلة', render: r => evHtml(r) }
                ],
                rows,
                actions: r => [
                    { title: 'عرض التفاصيل', icon: 'eye', action: 'view' },
                    ...(r.can && r.can.edit ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                    ...(r.can && r.can.activate ? [{ title: 'اعتماد سارية', icon: 'check', action: 'activate' }] : []),
                    ...(r.can && r.can.createVariable ? [{ title: 'إنشاء خصم مالي', icon: 'money', action: 'createVar' }] : []),
                    ...(r.can && r.can.cancel ? [{ title: 'إلغاء', icon: 'xCircle', action: 'cancel', class: 'btn-danger' }] : [])
                ],
                empty: 'لا توجد مخالفات مطابقة'
            });
        }
        if (kind === 'variables') {
            return A.table({
                columns: [
                    { key: 'number', label: 'الرقم والحالة', render: r => `<div class="note-num-cell"><strong>${h(r.number || '')}</strong>${badge(r)}</div>` },
                    { key: 'variableDate', label: 'التاريخ', render: r => A.date(r.variableDate) },
                    { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName || '—')}</strong><div class="small muted">${h(r.employeeNumber || '')} • ${h(r.branchName || '')}</div>` },
                    { key: 'typeName', label: 'النوع والاتجاه', render: r => `${h(r.typeName || '—')} <span class="badge ${r.direction === 'addition' ? 'success' : 'danger'}">${h(r.directionLabel || '')}</span>` },
                    { key: 'amount', label: 'المبلغ', align: 'left', render: r => `<strong>${formatMoney(r.amount)}</strong> ${h(r.currency || '')}` },
                    { key: 'salaryMonth', label: 'شهر الراتب', render: r => `${A.monthName(A.num(r.salaryMonth))} ${h(String(r.salaryYear || ''))}` },
                    { key: 'link', label: 'المرجع', render: r => `<span class="small">مخالفة: ${h(r.violationNumber || '—')}<br>ملاحظة: ${h(r.noteNumber || '—')}</span>` },
                    { key: 'approvedByName', label: 'اعتمده', render: r => h(r.approvedByName || '—') }
                ],
                rows,
                actions: r => [
                    { title: 'عرض التفاصيل', icon: 'eye', action: 'view' },
                    ...(r.can && r.can.edit ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                    ...(r.can && r.can.approve ? [{ title: 'اعتماد', icon: 'check', action: 'approve' }] : []),
                    ...(r.can && r.can.cancel ? [{ title: 'إلغاء', icon: 'xCircle', action: 'cancel', class: 'btn-danger' }] : [])
                ],
                empty: 'لا توجد متغيرات مالية مطابقة'
            });
        }
        if (kind === 'circulars') {
            return A.table({
                columns: [
                    { key: 'number', label: 'الرقم والحالة', render: r => `<div class="note-num-cell"><strong>${h(r.number || '')}</strong>${badge(r)}</div>` },
                    { key: 'title', label: 'العنوان', render: r => `<strong>${h(r.title || '')}</strong><div class="small muted">${h(String(r.body || '').slice(0, 70))}${String(r.body || '').length > 70 ? '…' : ''}</div>` },
                    { key: 'typeName', label: 'النوع', render: r => h(r.typeName || '') },
                    { key: 'issueDate', label: 'الإصدار والسريان', render: r => `${A.date(r.issueDate)}<div class="small muted">${A.date(r.startDate)}${r.endDate ? ' ← ' + A.date(r.endDate) : ''}</div>` },
                    { key: 'audienceLabel', label: 'الموجه إليه', render: r => h(r.audienceLabel || '') + (r.audienceBranchName ? `<div class="small muted">${h(r.audienceBranchName)}</div>` : '') + (r.audienceFundName ? `<div class="small muted">${h(r.audienceFundName)}</div>` : '') + (r.audienceEmployeeName ? `<div class="small muted">${h(r.audienceEmployeeName)}</div>` : '') },
                    { key: 'ackCount', label: 'الإقرارات / المستهدفون', align: 'left', render: r => `${A.numFmt(r.ackCount || 0)} / ${A.numFmt(r.targetCount || 0)}` },
                    { key: 'issuedByName', label: 'أصدره', render: r => h(r.issuedByName || '—') },
                    { key: 'evidence', label: 'الأدلة', render: r => evHtml(r) }
                ],
                rows,
                actions: r => [
                    { title: 'عرض التفاصيل', icon: 'eye', action: 'view' },
                    ...(r.can && r.can.edit ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                    ...(r.can && r.can.activate ? [{ title: 'اعتماد ساري', icon: 'check', action: 'activate' }] : []),
                    ...(r.can && r.can.archive ? [{ title: 'أرشفة', icon: 'lock', action: 'archive' }] : []),
                    ...(r.can && r.can.cancel ? [{ title: 'إلغاء', icon: 'xCircle', action: 'cancel', class: 'btn-danger' }] : [])
                ],
                empty: 'لا توجد تعميمات مطابقة'
            });
        }
        return A.table({
            columns: [
                { key: 'number', label: 'الرقم والحالة', render: r => `<div class="note-num-cell"><strong>${h(r.number || '—')}</strong>${badge(r)}${r.confidential ? ' <span class="badge purple">سري</span>' : ''}</div>` },
                { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName || '—')}</strong><div class="small muted">${h(r.employeeNumber || '')} • ${h(r.branchName || '')}</div>` },
                { key: 'typeName', label: 'النوع', render: r => h(r.typeName || r.type || '—') },
                { key: 'amount', label: 'المبلغ', align: 'left', render: r => `<strong>${formatMoney(r.amount)}</strong>` },
                { key: 'month', label: 'شهر الاستحقاق', render: r => `${A.monthName(A.num(r.month))} ${h(String(r.year || ''))}` },
                { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                { key: 'approvedByName', label: 'اعتمده', render: r => h(r.approvedByName || '—') },
                { key: 'evidence', label: 'الأدلة', render: r => evHtml(r) }
            ],
            rows,
            actions: r => [
                { title: 'عرض التفاصيل', icon: 'eye', action: 'view' },
                ...(r.can && r.can.edit ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                ...(r.can && r.can.approve ? [{ title: 'اعتماد', icon: 'check', action: 'approve' }] : []),
                ...(r.can && r.can.reject ? [{ title: 'رفض', icon: 'xCircle', action: 'reject', class: 'btn-danger' }] : []),
                ...(r.can && r.can.cancel ? [{ title: 'إلغاء', icon: 'xCircle', action: 'cancel', class: 'btn-danger' }] : [])
            ],
            empty: 'لا توجد حوافز مطابقة'
        });
    }

    function bindTable(kind, pane) {
        const st = stateOf(kind);
        const findRow = id => (st.rows || []).find(r => r.id === id);
        A.bindActions({
            view: id => openDetail(kind, id),
            edit: id => { const r = findRow(id); if (r) openForm(kind, r); },
            approve: async id => {
                const r = findRow(id);
                if (!r) return;
                if (!(await A.confirm({ title: 'اعتماد', message: `اعتماد <strong>${h(r.number || r.typeName || '')}</strong>؟`, confirmLabel: 'اعتماد' }))) return;
                try { const res = await A.post(`/control/${kind}/${encodeURIComponent(id)}/approve`, {}); A.toast((res && res.message) || 'تم الاعتماد'); refreshKind(kind); }
                catch (err) { A.toast(errorText(err), 'error'); }
            },
            reject: id => { const r = findRow(id); if (r) openReject(kind, r); },
            activate: async id => {
                const r = findRow(id);
                if (!r) return;
                const label = kind === 'violations' ? 'اعتماد المخالفة سارية' : 'اعتماد التعميم ساريًا';
                if (!(await A.confirm({ title: 'اعتماد', message: `${label}؟`, confirmLabel: 'اعتماد' }))) return;
                try { const res = await A.post(`/control/${kind}/${encodeURIComponent(id)}/activate`, {}); A.toast((res && res.message) || 'تم'); refreshKind(kind); }
                catch (err) { A.toast(errorText(err), 'error'); }
            },
            archive: async id => {
                if (!(await A.confirm({ title: 'أرشفة', message: 'نقل التعميم إلى الأرشيف؟ لا يمكن تعديله بعد ذلك.', confirmLabel: 'أرشفة' }))) return;
                try { const res = await A.post(`/control/${kind}/${encodeURIComponent(id)}/archive`, {}); A.toast((res && res.message) || 'تمت الأرشفة'); refreshKind(kind); }
                catch (err) { A.toast(errorText(err), 'error'); }
            },
            cancel: id => { const r = findRow(id); if (r) openCancel(kind, r); },
            createVar: id => { const r = findRow(id); if (r) openCreateVariable(kind, r); }
        });
    }

    // ───────────── نموذج الإضافة/التعديل ─────────────
    function attachItemHtml(a, idx) {
        return `<div class="note-att-item"><span class="note-att-name">${a.kind === 'pdf' ? '📄' : a.kind === 'audio' ? '🎤' : '📷'} ${h(a.fileName || a.storedName || '')}</span><span class="row" style="gap:4px"><button type="button" class="btn btn-sm" data-att-preview="${idx}">معاينة</button><button type="button" class="btn btn-sm btn-danger" data-att-remove="${idx}">إزالة</button></span></div>`;
    }

    function evidenceFormHtml(rec) {
        return `<div class="note-form-section">
            <h4>${A.icon('upload')} الأدلة والمرفقات (اختياري)</h4>
            <div class="note-upload-grid">
                <div class="note-upload-box">
                    <strong>📄 PDF / 📷 صور / 🎤 تسجيل صوتي</strong>
                    <div class="small muted">ورقة موقعة بعد المسح الضوئي PDF، صور، أو تسجيل صوتي. الفيديو لا يُرفع ويُسجل برابط.</div>
                    <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn btn-sm" id="ce_add_file">${A.icon('upload')} إضافة ملفات</button><input type="file" id="ce_file" accept="image/*,audio/*,.pdf,application/pdf" multiple class="hidden"></div>
                    <div class="note-att-list" id="ce_list"></div>
                </div>
                <div class="note-upload-box">
                    <strong>🎥 الفيديو (رابط + لقطة + مكان)</strong>
                    <div class="field"><label>رابط الفيديو</label><input id="ce_video_url" dir="ltr" placeholder="https://..." value="${h((rec || {}).videoUrl || '')}"></div>
                    <div class="field"><label>مكان الفيديو الأصلي</label><input id="ce_video_loc" value="${h((rec || {}).videoLocation || '')}"></div>
                    <div class="row" style="gap:8px"><button type="button" class="btn btn-sm" id="ce_add_vimg">${A.icon('upload')} صورة/لقطة من الفيديو</button><input type="file" id="ce_vimg" accept="image/*" class="hidden"><span class="small muted" id="ce_vimg_name">${rec && rec.videoImage ? h(rec.videoImage.fileName || '') : ''}</span><button type="button" class="btn btn-sm btn-danger hidden" id="ce_vimg_rm">إزالة</button></div>
                </div>
            </div>
            <div class="field mt"><label>📝 التفريغ النصي للتسجيل الصوتي</label><textarea id="ce_transcript" rows="2">${h((rec || {}).audioTranscript || '')}</textarea></div>
        </div>`;
    }

    function bindEvidenceForm(root, kind, rec) {
        const attachments = ((rec || {}).attachments || []).map(a => ({ ...a }));
        let videoImage = rec && rec.videoImage ? { ...rec.videoImage } : null;
        const localUrls = {};
        const list = root.querySelector('#ce_list');
        const vimgName = root.querySelector('#ce_vimg_name');
        const vimgRm = root.querySelector('#ce_vimg_rm');
        const syncFiles = () => {
            list.innerHTML = attachments.length ? attachments.map((a, i) => attachItemHtml(a, i)).join('') : '<div class="small muted" style="padding:6px 0">لا توجد ملفات مرفقة</div>';
            list.querySelectorAll('[data-att-remove]').forEach(btn => btn.onclick = () => { attachments.splice(parseInt(btn.dataset.attRemove, 10), 1); syncFiles(); });
            list.querySelectorAll('[data-att-preview]').forEach(btn => btn.onclick = () => previewAtt(attachments[parseInt(btn.dataset.attPreview, 10)], localUrls));
            vimgName.textContent = videoImage ? (videoImage.fileName || 'لقطة الفيديو') : '';
            vimgRm.classList.toggle('hidden', !videoImage);
        };
        const upload = async (file) => {
            const res = await A.upload('/control/upload', file, { kind });
            const data = unwrapUpload(res);
            if (!data || !data.storedName) throw new Error('تعذر رفع الملف');
            return data;
        };
        root.querySelector('#ce_add_file').onclick = () => root.querySelector('#ce_file').click();
        root.querySelector('#ce_file').onchange = async e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            for (const file of files) {
                try {
                    const data = await upload(file);
                    if (data.kind === 'pdf') data.kind = 'pdf';
                    attachments.push(data);
                    localUrls[data.storedName] = URL.createObjectURL(file);
                    syncFiles();
                } catch (err) { A.toast(errorText(err), 'error'); }
            }
        };
        root.querySelector('#ce_add_vimg').onclick = () => root.querySelector('#ce_vimg').click();
        root.querySelector('#ce_vimg').onchange = async e => {
            const file = e.target.files && e.target.files[0];
            e.target.value = '';
            if (!file) return;
            try {
                const data = await upload(file);
                data.kind = 'video_image';
                videoImage = data;
                localUrls[data.storedName] = URL.createObjectURL(file);
                syncFiles();
            } catch (err) { A.toast(errorText(err), 'error'); }
        };
        vimgRm.onclick = () => { videoImage = null; syncFiles(); };
        syncFiles();
        return {
            payload: () => ({
                attachments: attachments.map(a => ({ id: a.id, storedName: a.storedName, fileName: a.fileName, ext: a.ext, kind: a.kind, mime: a.mime, size: a.size, uploadedAt: a.uploadedAt, uploadedBy: a.uploadedBy })),
                videoImage: videoImage ? { ...videoImage } : null,
                videoUrl: root.querySelector('#ce_video_url').value.trim(),
                videoLocation: root.querySelector('#ce_video_loc').value.trim(),
                audioTranscript: root.querySelector('#ce_transcript').value.trim()
            })
        };
    }

    async function previewAtt(att, localUrls) {
        if (!att || !att.storedName) return;
        try {
            const url = (localUrls && localUrls[att.storedName]) || await A.blobUrl('/control/file/' + encodeURIComponent(att.storedName), att.mime || '');
            if (att.kind === 'image' || att.kind === 'video_image') {
                A.rawModal({ title: 'معاينة الصورة', size: 'lg', body: `<div class="note-preview"><img src="${url}" alt=""></div><div class="small muted mt">${h(att.fileName || '')}</div>`, footer: '<button class="btn btn-primary" data-close>إغلاق</button>' });
            } else if (att.kind === 'audio') {
                A.rawModal({ title: 'التسجيل الصوتي', body: `<audio controls autoplay src="${url}" style="width:100%"></audio><div class="small muted mt">${h(att.fileName || '')}</div>`, footer: '<button class="btn btn-primary" data-close>إغلاق</button>' });
            } else {
                window.open(url, '_blank', 'noopener');
            }
        } catch (err) { A.toast(errorText(err), 'error'); }
    }

    function openForm(kind, existing) {
        const st = stateOf(kind);
        const meta = st.meta || {};
        const rec = existing || {};
        const isEdit = !!existing;
        const types = (meta.types || []).filter(t => t.active !== false || rec.typeId === t.id || rec.degreeId === t.id)
            .filter(t => !(kind === 'incentives' && t.confidential && !(meta.canSecret || false) && rec.typeId !== t.id));
        const curYear = new Date().getFullYear();
        const curMonth = new Date().getMonth() + 1;
        let body = '';
        if (kind === 'violations') {
            const degrees = (meta.types || []).filter(t => t.active !== false || rec.degreeId === t.id);
            body = `<div class="note-form-section"><h4>${A.icon('user')} بيانات المخالفة</h4><div class="form-grid">
                <div class="field"><label>الموظف *</label><select id="f_employee"><option value="">اختر الموظف...</option>${empOptions(kind, rec.employeeId)}</select></div>
                <div class="field"><label>تاريخ المخالفة *</label><input type="date" id="f_date" value="${h(rec.violationDate || A.today())}"></div>
                <div class="field"><label>الوقت</label><input type="time" id="f_time" value="${h((rec.violationTime || '').slice(0, 5) || nowTime())}"></div>
                <div class="field"><label>درجة المخالفة *</label><select id="f_degree"><option value="">اختر الدرجة...</option>${degrees.map(t => `<option value="${h(t.id)}" ${rec.degreeId === t.id ? 'selected' : ''} data-ded="${t.deduction ? '1' : ''}" data-sus="${t.suspension ? '1' : ''}" data-warn="${t.warning ? '1' : ''}">${h(t.name)}${t.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select></div>
                <div class="field"><label>رقم الملاحظة المرتبطة</label><select id="f_note"><option value="">— بدون —</option>${(meta.notes || []).map(n => `<option value="${h(n.number)}" ${rec.noteNumber === n.number ? 'selected' : ''}>${h(n.label)}</option>`).join('')}${rec.noteNumber && !(meta.notes || []).some(n => n.number === rec.noteNumber) ? `<option value="${h(rec.noteNumber)}" selected>${h(rec.noteNumber)}</option>` : ''}</select></div>
                <div class="field"><label>رقم التعميم المرتبط</label><select id="f_circular"><option value="">— بدون —</option>${(meta.circulars || []).map(c => `<option value="${h(c.number)}" ${rec.circularNumber === c.number ? 'selected' : ''}>${h(c.label)}</option>`).join('')}${rec.circularNumber && !(meta.circulars || []).some(c => c.number === rec.circularNumber) ? `<option value="${h(rec.circularNumber)}" selected>${h(rec.circularNumber)}</option>` : ''}</select></div>
                <div class="field"><label>مادة اللائحة</label><input id="f_article" placeholder="مثال: مادة 5 — لائحة الصندوق" value="${h(rec.articleRef || '')}"></div>
                <div class="field"><label>العقوبة بالضبط *</label><input id="f_penalty" value="${h(rec.penalty || '')}" placeholder="تحديد العقوبة المطبقة"></div>
                <div class="field" id="f_ded_wrap" style="display:none"><label>قيمة الخصم المالي</label><input type="number" min="0" step="0.01" id="f_deduction" value="${rec.deductionAmount !== null && rec.deductionAmount !== undefined ? h(rec.deductionAmount) : ''}"></div>
                <div class="field" id="f_sus_wrap" style="display:none"><label>مدة الإيقاف (أيام)</label><input type="number" min="0" id="f_susdays" value="${h(rec.suspensionDays || '')}"></div>
                <div class="field" id="f_warn_months_wrap" style="display:none"><label>مدة الإنذار النهائي</label><select id="f_warnmonths"><option value="">—</option><option value="3" ${A.num(rec.warningMonths) === 3 ? 'selected' : ''}>3 شهور</option><option value="6" ${A.num(rec.warningMonths) === 6 ? 'selected' : ''}>6 شهور</option></select></div>
                <div class="field" id="f_warn_start_wrap" style="display:none"><label>بداية الإنذار</label><input type="date" id="f_warnstart" value="${h(rec.warningStartDate || '')}"></div>
                <div class="field" id="f_warn_end_wrap" style="display:none"><label>نهاية الإنذار</label><input type="date" id="f_warnend" value="${h(rec.warningEndDate || '')}"></div>
            </div></div>
            <div class="note-form-section"><h4>${A.icon('edit')} وصف المخالفة</h4><div class="field"><textarea id="f_description" rows="4">${h(rec.description || '')}</textarea></div></div>`;
        } else if (kind === 'variables') {
            const vtypes = (meta.types || []).filter(t => t.active !== false || rec.typeId === t.id);
            body = `<div class="note-form-section"><h4>${A.icon('money')} بيانات المتغير المالي</h4><div class="form-grid">
                <div class="field"><label>الموظف *</label><select id="f_employee"><option value="">اختر الموظف...</option>${empOptions(kind, rec.employeeId)}</select></div>
                <div class="field"><label>نوع المتغير *</label><select id="f_type"><option value="">اختر النوع...</option>${vtypes.map(t => `<option value="${h(t.id)}" ${rec.typeId === t.id ? 'selected' : ''} data-direction="${h(t.direction || '')}" data-advance="${t.isAdvance ? '1' : ''}" data-link="${h(t.linkKind || 'either')}" data-flip="${t.allowDirectionFlip ? '1' : ''}">${h(t.name)}${t.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select><div class="help" id="f_type_help"></div></div>
                <div class="field"><label>التاريخ *</label><input type="date" id="f_date" value="${h(rec.variableDate || A.today())}"></div>
                <div class="field"><label>شهر الراتب *</label><select id="f_smonth">${MONTHS.map(m => `<option value="${m.value}" ${String(rec.salaryMonth || curMonth) === m.value ? 'selected' : ''}>${h(m.label)}</option>`).join('')}</select></div>
                <div class="field"><label>سنة الراتب *</label><input type="number" id="f_syear" value="${h(rec.salaryYear || curYear)}"></div>
                <div class="field"><label>المبلغ *</label><input type="number" min="0" step="0.01" id="f_amount" value="${rec.amount !== null && rec.amount !== undefined ? h(rec.amount) : ''}"></div>
                <div class="field"><label>العملة</label><select id="f_currency">${(meta.currencies || ['ر.ي', 'ر.س', '$']).map(c => `<option value="${h(c)}" ${((rec.currency || meta.settings.currency) === c) ? 'selected' : ''}>${h(c)}</option>`).join('')}</select></div>
                <div class="field" id="f_dir_wrap" style="display:none"><label>الاتجاه</label><select id="f_direction"><option value="deduction" ${rec.direction === 'deduction' ? 'selected' : ''}>خصم</option><option value="addition" ${rec.direction === 'addition' ? 'selected' : ''}>إضافة</option></select></div>
                <div class="field" id="f_adv_wrap" style="display:none"><label>القسط الشهري للسلفة *</label><input type="number" min="0" step="0.01" id="f_monthly" value="${rec.monthlyPayment !== null && rec.monthlyPayment !== undefined ? h(rec.monthlyPayment) : ''}"><div class="help">يُخصم القسط شهريًا من الراتب حتى انتهاء الرصيد</div></div>
                <div class="field"><label>رقم المخالفة المرتبط</label><select id="f_violation"><option value="">— بدون —</option>${(meta.violations || []).map(v => `<option value="${h(v.number)}" ${rec.violationNumber === v.number ? 'selected' : ''}>${h(v.label)}</option>`).join('')}${rec.violationNumber && !(meta.violations || []).some(v => v.number === rec.violationNumber) ? `<option value="${h(rec.violationNumber)}" selected>${h(rec.violationNumber)}</option>` : ''}</select></div>
                <div class="field"><label>رقم الملاحظة المرتبط</label><select id="f_note"><option value="">— بدون —</option>${(meta.notes || []).map(n => `<option value="${h(n.number)}" ${rec.noteNumber === n.number ? 'selected' : ''}>${h(n.label)}</option>`).join('')}${rec.noteNumber && !(meta.notes || []).some(n => n.number === rec.noteNumber) ? `<option value="${h(rec.noteNumber)}" selected>${h(rec.noteNumber)}</option>` : ''}</select></div>
            </div><div class="alert info">${A.icon('alert')}<div>لا يُحفظ أي متغير دون ربطه برقم مخالفة أو رقم ملاحظة. بعد الاعتماد ينعكس المتغير على كشف الراتب لشهر الاستحقاق.</div></div></div>
            <div class="note-form-section"><h4>${A.icon('edit')} سبب المتغير</h4><div class="field"><textarea id="f_reason" rows="3">${h(rec.reason || '')}</textarea></div></div>`;
        } else if (kind === 'circulars') {
            const ctypes = (meta.types || []).filter(t => t.active !== false || rec.typeId === t.id);
            body = `<div class="note-form-section"><h4>${A.icon('file')} بيانات التعميم</h4><div class="form-grid">
                <div class="field"><label>نوع التعميم *</label><select id="f_type"><option value="">اختر النوع...</option>${ctypes.map(t => `<option value="${h(t.id)}" ${rec.typeId === t.id ? 'selected' : ''}>${h(t.name)}${t.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select></div>
                <div class="field"><label>تاريخ الإصدار *</label><input type="date" id="f_issuedate" value="${h(rec.issueDate || A.today())}"></div>
                <div class="field"><label>بداية السريان</label><input type="date" id="f_start" value="${h(rec.startDate || rec.issueDate || A.today())}"></div>
                <div class="field"><label>تاريخ الانتهاء (إن له مدة)</label><input type="date" id="f_end" value="${h(rec.endDate || '')}"></div>
                <div class="field full"><label>عنوان التعميم *</label><input id="f_title" value="${h(rec.title || '')}"></div>
            </div></div>
            <div class="note-form-section"><h4>${A.icon('edit')} نص التعميم (يُكتب داخل النظام) *</h4><div class="field"><textarea id="f_body" rows="7">${h(rec.body || '')}</textarea></div></div>
            <div class="note-form-section"><h4>${A.icon('users')} جهة التوجيه والتوقيع</h4><div class="form-grid">
                <div class="field"><label>موجه إلى *</label><select id="f_audience">${(meta.audiences || []).map(a => `<option value="${h(a.value)}" ${(rec.audienceType || 'all_branches') === a.value ? 'selected' : ''}>${h(a.label)}</option>`).join('')}</select></div>
                <div class="field" id="f_branch_wrap" style="display:none"><label>الفرع</label><select id="f_branch"><option value="">اختر الفرع...</option>${(meta.branches || []).map(b => `<option value="${h(b.id)}" ${rec.audienceBranchId === b.id ? 'selected' : ''}>${h(b.name)}</option>`).join('')}</select></div>
                <div class="field" id="f_fund_wrap" style="display:none"><label>الصندوق</label><input id="f_fund" list="f_fund_list" value="${h(rec.audienceFundName || '')}"><datalist id="f_fund_list">${(meta.branches || []).map(b => `<option value="${h(b.name)}"></option>`).join('')}</datalist></div>
                <div class="field" id="f_emp_wrap" style="display:none"><label>الموظف</label><select id="f_aud_emp"><option value="">اختر الموظف...</option>${empOptions(kind, rec.audienceEmployeeId)}</select></div>
                <div class="field"><label>يحتاج توقيع الموظف</label><label class="switch"><input type="checkbox" id="f_reqsign" ${rec.requiresSignature ? 'checked' : ''}> نعم</label></div>
                <div class="field"><label>التعميم الذي يُلغيه (اختياري)</label><select id="f_cancels"><option value="">— لا يلغي تعميمًا —</option>${(meta.circulars || []).filter(c => c.number !== rec.number).map(c => `<option value="${h(c.number)}" ${rec.cancelsCircularNumber === c.number ? 'selected' : ''}>${h(c.label)}</option>`).join('')}</select><div class="help">عند إصدار التعميم الجديد يُلغى التعميم القديم ويبقى في الأرشيف المغلق ويرتبط بالرقم والتاريخ</div></div>
                <div class="field"><label>أصدره</label><input disabled value="${h(rec.issuedByName || (meta.currentUser || {}).name || '')}"></div>
            </div></div>`;
        } else {
            const itypes = (meta.types || []).filter(t => t.active !== false || rec.typeId === t.id)
                .filter(t => !t.confidential || rec.typeId === t.id || meta.canSecret);
            body = `<div class="note-form-section"><h4>${A.icon('money')} بيانات الحافز / المكافأة</h4><div class="form-grid">
                <div class="field"><label>نوع الحافز *</label><select id="f_type"><option value="">اختر النوع...</option>${itypes.map(t => `<option value="${h(t.id)}" ${rec.typeId === t.id ? 'selected' : ''} data-conf="${t.confidential ? '1' : ''}">${h(t.name)}${t.confidential ? ' (سري)' : ''}${t.active === false ? ' (موقوف)' : ''}</option>`).join('')}</select></div>
                <div class="field"><label>الموظف *</label><select id="f_employee"><option value="">اختر الموظف...</option>${empOptions(kind, rec.employeeId)}</select></div>
                <div class="field"><label>المبلغ *</label><input type="number" min="0" step="0.01" id="f_amount" value="${rec.amount !== null && rec.amount !== undefined ? h(rec.amount) : ''}"></div>
                <div class="field"><label>التاريخ *</label><input type="date" id="f_date" value="${h(rec.date || A.today())}"></div>
                <div class="field"><label>شهر الاستحقاق *</label><select id="f_month">${MONTHS.map(m => `<option value="${m.value}" ${String(rec.month || curMonth) === m.value ? 'selected' : ''}>${h(m.label)}</option>`).join('')}</select></div>
                <div class="field"><label>السنة *</label><input type="number" id="f_year" value="${h(rec.year || curYear)}"></div>
                <div class="field full"><label>السبب / الوصف</label><textarea id="f_reason" rows="2">${h(rec.reason || '')}</textarea></div>
                <div class="field" id="f_secret_wrap" style="display:none"><label>جهة التوجيه (للحافز السري)</label><input id="f_directive_by" value="${h(rec.directiveBy || '')}" placeholder="اسم من وجّه بالحافز"></div>
                <div class="field" id="f_secret_wrap2" style="display:none"><label>نص التوجيه</label><input id="f_directive_text" value="${h(rec.directiveText || '')}" placeholder="لمن وكم وبأي سبب"></div>
                <div class="field"><label>رقم الملاحظة المرتبط (اختياري)</label><select id="f_note"><option value="">— بدون —</option>${(meta.notes || []).map(n => `<option value="${h(n.number)}" ${rec.noteNumber === n.number ? 'selected' : ''}>${h(n.label)}</option>`).join('')}</select></div>
            </div><div class="alert warning" id="f_secret_note" style="display:none">${A.icon('lock')}<div>هذا حافز خاص سري: لا يراه ولا يعتمده إلا المخولون بذلك، ولا تظهر تفاصيله للموظف أو المحاسب (يصل الموظف مبلغه فقط).</div></div></div>`;
        }

        const modal = A.rawModal({
            title: isEdit ? `تعديل ${KIND_CFG[kind].label} ${rec.number ? '— ' + rec.number : ''}` : KIND_CFG[kind].addLabel,
            size: 'lg', dismissable: true,
            body: `<form id="cwForm" class="note-form" autocomplete="off">${body}${evidenceFormHtml(rec)}<div class="note-form-error" id="cwError" style="display:none"></div></form>`,
            footer: `<button class="btn btn-primary" id="cwSave">${A.icon('check')} حفظ</button><button class="btn" data-close>إلغاء</button>`,
            onOpen: (root, close) => {
                const $ = id => root.querySelector('#' + id);
                const ev = bindEvidenceForm(root, kind, rec);
                if (kind === 'violations') {
                    const sync = () => {
                        const opt = $('f_degree').selectedOptions[0];
                        const ded = !!(opt && opt.dataset.ded), sus = !!(opt && opt.dataset.sus), warn = !!(opt && opt.dataset.warn);
                        $('f_ded_wrap').style.display = ded ? '' : 'none';
                        $('f_sus_wrap').style.display = sus ? '' : 'none';
                        ['f_warn_months_wrap', 'f_warn_start_wrap', 'f_warn_end_wrap'].forEach(x => $(x).style.display = warn ? '' : 'none');
                    };
                    $('f_degree').addEventListener('change', sync); sync();
                } else if (kind === 'variables') {
                    const sync = () => {
                        const opt = $('f_type').selectedOptions[0];
                        const adv = !!(opt && opt.dataset.advance), flip = !!(opt && opt.dataset.flip);
                        $('f_adv_wrap').style.display = adv ? '' : 'none';
                        $('f_dir_wrap').style.display = flip ? '' : 'none';
                        $('f_type_help').textContent = opt && opt.value ? `الاتجاه: ${opt.dataset.direction === 'addition' ? 'إضافة للراتب' : 'خصم من الراتب'} — الربط: ${({ violation: 'رقم مخالفة', note: 'رقم ملاحظة', either: 'مخالفة أو ملاحظة' })[opt.dataset.link] || ''}` : '';
                    };
                    $('f_type').addEventListener('change', sync); sync();
                } else if (kind === 'circulars') {
                    const sync = () => {
                        const val = $('f_audience').value;
                        $('f_branch_wrap').style.display = val === 'branch' ? '' : 'none';
                        $('f_fund_wrap').style.display = val === 'fund' ? '' : 'none';
                        $('f_emp_wrap').style.display = val === 'employee' ? '' : 'none';
                    };
                    $('f_audience').addEventListener('change', sync); sync();
                } else {
                    const sync = () => {
                        const opt = $('f_type').selectedOptions[0];
                        const conf = !!(opt && opt.dataset.conf);
                        $('f_secret_wrap').style.display = conf ? '' : 'none';
                        $('f_secret_wrap2').style.display = conf ? '' : 'none';
                        $('f_secret_note').style.display = conf ? '' : 'none';
                    };
                    $('f_type').addEventListener('change', sync); sync();
                }
                $('cwSave').onclick = async () => {
                    const err = $('cwError');
                    err.style.display = 'none';
                    const val = id => { const el = $(id); return el ? el.value : ''; };
                    const chk = id => !!(($(id) || {}).checked);
                    const payload = ev.payload();
                    if (kind === 'violations') {
                        Object.assign(payload, {
                            employeeId: val('f_employee'), violationDate: val('f_date'), violationTime: val('f_time'),
                            degreeId: val('f_degree'), noteNumber: val('f_note'), circularNumber: val('f_circular'),
                            articleRef: val('f_article'), penalty: val('f_penalty'), description: val('f_description'),
                            deductionAmount: val('f_deduction'), suspensionDays: val('f_susdays'),
                            warningMonths: val('f_warnmonths'), warningStartDate: val('f_warnstart'), warningEndDate: val('f_warnend')
                        });
                    } else if (kind === 'variables') {
                        Object.assign(payload, {
                            employeeId: val('f_employee'), typeId: val('f_type'), variableDate: val('f_date'),
                            salaryMonth: val('f_smonth'), salaryYear: val('f_syear'), amount: val('f_amount'),
                            currency: val('f_currency'), direction: val('f_direction') || undefined,
                            monthlyPayment: val('f_monthly'), violationNumber: val('f_violation'),
                            noteNumber: val('f_note'), reason: val('f_reason')
                        });
                    } else if (kind === 'circulars') {
                        Object.assign(payload, {
                            typeId: val('f_type'), issueDate: val('f_issuedate'), startDate: val('f_start'), endDate: val('f_end'),
                            title: val('f_title'), body: val('f_body'), audienceType: val('f_audience'),
                            audienceBranchId: val('f_branch'), audienceFundName: val('f_fund'), audienceEmployeeId: val('f_aud_emp'),
                            requiresSignature: chk('f_reqsign'), cancelsCircularNumber: val('f_cancels')
                        });
                    } else {
                        Object.assign(payload, {
                            typeId: val('f_type'), employeeId: val('f_employee'), amount: val('f_amount'),
                            date: val('f_date'), month: val('f_month'), year: val('f_year'), reason: val('f_reason'),
                            directiveBy: val('f_directive_by'), directiveText: val('f_directive_text'), noteNumber: val('f_note')
                        });
                    }
                    const btn = $('cwSave');
                    btn.disabled = true;
                    try {
                        if (isEdit) await A.put(`/control/${kind}/${encodeURIComponent(rec.id)}`, payload);
                        else await A.post(`/control/${kind}`, payload);
                        close();
                        A.toast('تم حفظ السجل');
                        refreshKind(kind);
                    } catch (e) {
                        btn.disabled = false;
                        err.textContent = errorText(e); err.style.display = 'block';
                    }
                };
            }
        });
        return modal;
    }

    // ───────────── التفاصيل والإجراءات ─────────────
    async function openDetail(kind, id) {
        let rec;
        try {
            const res = await A.get(`/control/${kind}/${encodeURIComponent(id)}`);
            rec = res.data;
        } catch (err) { A.toast(errorText(err), 'error'); return; }
        const can = rec.can || {};
        const actions = [];
        if (can.edit) actions.push(`<button class="btn" id="cdEdit">${A.icon('edit')} تعديل</button>`);
        if (kind === 'violations') {
            if (can.sign) actions.push(`<button class="btn" id="cdSign">${A.icon('check')} تسجيل التوقيع والأرشفة</button>`);
            if (can.refuse) actions.push(`<button class="btn" id="cdRefuse">${A.icon('xCircle')} رفض التوقيع</button>`);
            if (can.activate) actions.push(`<button class="btn btn-primary" id="cdActivate">${A.icon('check')} اعتماد سارية</button>`);
            if (can.createVariable) actions.push(`<button class="btn" id="cdCreateVar">${A.icon('money')} إنشاء خصم مالي</button>`);
        } else if (kind === 'variables' && can.approve) actions.push(`<button class="btn btn-primary" id="cdApprove">${A.icon('check')} اعتماد المتغير</button>`);
        else if (kind === 'circulars') {
            if (can.activate) actions.push(`<button class="btn btn-primary" id="cdActivate">${A.icon('check')} اعتماد ساري</button>`);
            if (can.archive) actions.push(`<button class="btn" id="cdArchive">${A.icon('lock')} أرشفة</button>`);
        } else if (kind === 'incentives') {
            if (can.approve) actions.push(`<button class="btn btn-primary" id="cdApprove">${A.icon('check')} اعتماد</button>`);
            if (can.reject) actions.push(`<button class="btn" id="cdReject">${A.icon('xCircle')} رفض</button>`);
        }
        if (can.cancel) actions.push(`<button class="btn btn-danger" id="cdCancel">${A.icon('xCircle')} إلغاء مع سبب</button>`);

        const info = [];
        if (kind === 'violations') {
            info.push(['رقم المخالفة', rec.number], ['الحالة', rec.statusLabel], ['الموظف', `${rec.employeeName || ''} (${rec.employeeNumber || ''})`],
                ['الفرع / الصندوق', rec.branchName || '—'], ['التاريخ والوقت', `${A.date(rec.violationDate)} ${rec.violationTime || ''}`],
                ['الدرجة', rec.degreeName], ['العقوبة بالضبط', rec.penalty], ['رقم الملاحظة', rec.noteNumber || '—'],
                ['رقم التعميم', rec.circularNumber || '—'], ['مادة اللائحة', rec.articleRef || '—'],
                ['قيمة الخصم', rec.deductionAmount !== null && rec.deductionAmount !== undefined ? formatMoney(rec.deductionAmount) : '—'],
                ['مدة الإيقاف', rec.suspensionDays ? `${rec.suspensionDays} يوم` : '—'],
                ['الإنذار النهائي', rec.warningMonths ? `${rec.warningMonths} شهور (${A.date(rec.warningStartDate)} ← ${A.date(rec.warningEndDate)})` : '—'],
                ['توقيع الموظف', rec.signatureLabel || '—'], ['رفض التوقيع', rec.refusalNote ? `${rec.refusalNote}${rec.refusalWitness ? ' — شاهد: ' + rec.refusalWitness : ''}` : '—'],
                ['المخالفات السابقة', String(rec.previousCount || 0)], ['كتبها', rec.createdByName || '—'], ['اعتمدها', rec.approvedByName || '—'],
                ['رقم المتغير المالي', rec.variableNumber || '—']);
        } else if (kind === 'variables') {
            info.push(['رقم المتغير', rec.number], ['الحالة', rec.statusLabel], ['الموظف', `${rec.employeeName || ''} (${rec.employeeNumber || ''})`],
                ['الفرع', rec.branchName || '—'], ['التاريخ', A.date(rec.variableDate)], ['نوع المتغير', rec.typeName],
                ['الاتجاه', rec.directionLabel], ['المبلغ', `${formatMoney(rec.amount)} ${rec.currency || ''}`],
                ['شهر الراتب', `${A.monthName(A.num(rec.salaryMonth))} ${rec.salaryYear || ''}`],
                ['رقم المخالفة', rec.violationNumber || '—'], ['رقم الملاحظة', rec.noteNumber || '—'],
                ['سبب المتغير', rec.reason], ['سلفة', rec.isAdvance ? `قسط شهري ${formatMoney(rec.monthlyPayment)} — المتبقي ${formatMoney(rec.remainingAmount)}` : 'لا'],
                ['كتبه', rec.createdByName || '—'], ['اعتمده', rec.approvedByName || '—'], ['انحسب في الراتب', rec.calculatedAt ? A.dateTime(rec.calculatedAt) : '—']);
        } else if (kind === 'circulars') {
            info.push(['رقم التعميم', rec.number], ['الحالة', rec.statusLabel], ['النوع', rec.typeName], ['العنوان', rec.title],
                ['تاريخ الإصدار', A.date(rec.issueDate)], ['السريان', `${A.date(rec.startDate)}${rec.endDate ? ' ← ' + A.date(rec.endDate) : ''}`],
                ['أصدره', rec.issuedByName || '—'], ['الموجه إليه', rec.audienceLabel + (rec.audienceBranchName ? ' — ' + rec.audienceBranchName : '') + (rec.audienceFundName ? ' — ' + rec.audienceFundName : '') + (rec.audienceEmployeeName ? ' — ' + rec.audienceEmployeeName : '')],
                ['يحتاج توقيع', rec.requiresSignature ? 'نعم' : 'لا'], ['يلغي التعميم', rec.cancelsCircularNumber || '—'],
                ['ملغى بسبب', rec.cancelReason || '—'], ['ألغاه', rec.cancelledByName || '—'], ['الإقرارات', `${rec.ackCount || 0} / ${rec.targetCount || 0}`]);
        } else {
            info.push(['رقم الحافز', rec.number || '—'], ['الحالة', rec.statusLabel], ['الموظف', `${rec.employeeName || ''} (${rec.employeeNumber || ''})`],
                ['النوع', rec.typeName || rec.type || '—'], ['سري', rec.confidential ? 'نعم' : 'لا'], ['المبلغ', formatMoney(rec.amount)],
                ['شهر الاستحقاق', `${A.monthName(A.num(rec.month))} ${rec.year || ''}`], ['التاريخ', A.date(rec.date)],
                ['السبب', rec.reason || rec.notes || '—'], ['جهة التوجيه', rec.directiveBy || '—'], ['نص التوجيه', rec.directiveText || '—'],
                ['كتبه', rec.createdByName || '—'], ['اعتمده', rec.approvedByName || '—'], ['رفض بسبب', rec.rejectReason || '—'],
                ['انحسب في الراتب', rec.paidInPayslip ? 'نعم' : 'لا']);
        }
        const infoHtml = `<div class="note-info-grid">${info.map(x => `<div><span>${h(x[0])}</span><strong>${h(x[1] === null || x[1] === undefined || x[1] === '' ? '—' : String(x[1]))}</strong></div>`).join('')}</div>`;
        const descTitle = kind === 'circulars' ? 'نص التعميم' : kind === 'violations' ? 'وصف المخالفة' : kind === 'variables' ? 'سبب المتغير' : 'الوصف والسبب';
        const desc = kind === 'circulars' ? rec.body : kind === 'violations' ? rec.description : kind === 'variables' ? rec.reason : (rec.reason || rec.notes || '');
        const attHtml = ((rec.attachments || []).length || rec.videoImage || rec.videoUrl || rec.audioTranscript)
            ? `<div class="note-section"><h4>الأدلة والمرفقات</h4><div class="note-att-list">${(rec.attachments || []).map((a, i) => attachItemHtml(a, i)).join('')}${rec.videoImage ? `<div class="note-att-item"><span>🎥 لقطة الفيديو: ${h(rec.videoImage.fileName || '')}</span><button class="btn btn-sm" id="cdVimg">معاينة</button></div>` : ''}</div>${rec.videoUrl ? `<div class="small mt">رابط الفيديو: <a href="${h(rec.videoUrl)}" target="_blank" rel="noopener">${h(rec.videoUrl)}</a></div>` : ''}${rec.videoLocation ? `<div class="small">مكان الفيديو: ${h(rec.videoLocation)}</div>` : ''}${rec.audioTranscript ? `<div class="note-transcript mt">${h(rec.audioTranscript).replace(/\n/g, '<br>')}</div>` : ''}</div>`
            : '';
        const extraHtml = kind === 'violations' && (rec.previous || []).length
            ? `<div class="note-section"><h4>المخالفات السابقة على نفس الموظف</h4><div class="small">${rec.previous.map(p => `${h(p.number)} — ${A.date(p.date)} — ${h(p.degreeName)}`).join('<br>')}</div></div>` : '';
        const targetsHtml = kind === 'circulars' && rec.targets
            ? `<div class="note-section"><h4>كشف التوقيع والقراءة (${rec.ackCount || 0} / ${rec.targetCount || 0})</h4>${A.table({ columns: [
                { key: 'employeeName', label: 'الموظف', render: t => `${h(t.employeeName)}<div class="small muted">${h(t.employeeNumber || '')} • ${h(t.branchName || '')}</div>` },
                { key: 'acked', label: 'قرأت وفهمت / التوقيع', render: t => t.signed ? `<span class="badge success">موقّع</span>` : t.acked ? `<span class="badge info">قرأ وفهم</span>` : `<span class="badge warning">لم يُقرأ</span>` },
                { key: 'ackAt', label: 'التاريخ', render: t => t.ackAt ? A.dateTime(t.ackAt) : '—' }
            ], rows: rec.targets, empty: 'لا يوجد موظفون مستهدفون' })}</div>` : '';
        const logHtml = `<div class="note-section"><h4>سجل العمليات</h4>${(rec.log || []).length ? `<div class="table-wrap"><table class="data note-log-table"><thead><tr><th>الوقت</th><th>الإجراء</th><th>المستخدم</th><th>التفاصيل</th></tr></thead><tbody>${rec.log.map(l => `<tr><td>${l.at ? A.dateTime(l.at) : ''}</td><td>${h(l.actionLabel || l.action || '')}</td><td>${h(l.byName || '')}</td><td>${h(l.details || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">لا توجد عمليات</div>'}</div>`;
        const modal = A.rawModal({
            title: `${KIND_CFG[kind].label} — ${rec.number || rec.title || ''}`,
            size: 'lg',
            body: `<div class="note-detail"><div class="note-detail-head"><div class="note-detail-number">${h(rec.number || rec.title || '')}</div><div class="row" style="gap:6px;flex-wrap:wrap">${badge(rec)}${rec.confidential ? '<span class="badge purple">سري</span>' : ''}</div></div>
                ${infoHtml}
                <div class="note-section"><h4>${descTitle}</h4><div class="note-details-text">${h(desc || '').replace(/\n/g, '<br>')}</div></div>
                ${attHtml}${extraHtml}${targetsHtml}${logHtml}</div>`,
            footer: `${actions.join('')}<span class="grow"></span><button class="btn" data-close>إغلاق</button>`,
            onOpen: (root, close) => {
                root.querySelectorAll('[data-att-preview]').forEach(btn => btn.onclick = () => previewAtt((rec.attachments || [])[parseInt(btn.dataset.attPreview, 10)], {}));
                const vimg = root.querySelector('#cdVimg');
                if (vimg && rec.videoImage) vimg.onclick = () => previewAtt(rec.videoImage, {});
                const act = async (action, extra, okMsg, confirmMsg) => {
                    if (confirmMsg && !(await A.confirm({ title: 'تأكيد', message: confirmMsg, confirmLabel: 'تأكيد' }))) return;
                    try {
                        const res = await A.post(`/control/${kind}/${encodeURIComponent(rec.id)}/${action}`, extra || {});
                        close();
                        A.toast((res && res.message) || okMsg || 'تم');
                        refreshKind(kind);
                    } catch (err) { A.toast(errorText(err), 'error'); }
                };
                const bind = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.onclick = fn; };
                bind('cdEdit', () => { close(); openForm(kind, rec); });
                bind('cdSign', () => act('sign', {}, 'تم تسجيل التوقيع والأرشفة', 'تسجيل توقيع الموظف وأرشفة المخالفة؟'));
                bind('cdRefuse', () => { close(); openRefuse(kind, rec); });
                bind('cdActivate', () => act('activate', {}, 'تم الاعتماد', 'اعتماد السجل ليصبح ساريًا؟'));
                bind('cdArchive', () => act('archive', {}, 'تمت الأرشفة', 'أرشفة التعميم؟ لا يمكن تعديله بعد ذلك.'));
                bind('cdApprove', () => act('approve', {}, 'تم الاعتماد'));
                bind('cdReject', () => { close(); openReject(kind, rec); });
                bind('cdCreateVar', () => { close(); openCreateVariable(kind, rec); });
                bind('cdCancel', () => { close(); openCancel(kind, rec); });
            }
        });
        return modal;
    }

    function openCancel(kind, rec) {
        const reasons = (stateOf(kind).meta || {}).cancelReasons || [];
        const modal = A.rawModal({
            title: `إلغاء ${KIND_CFG[kind].label} ${rec.number || ''}`,
            body: `<div class="alert warning">${A.icon('alert')}<div>الإلغاء لا يحذف السجل؛ ينقله إلى الأرشيف المغلق مع سبب ومن ألغاه وتاريخه، ويمكن إنشاء سجل جديد بديل مرتبط به.</div></div>
                <div class="field"><label>سبب الإلغاء *</label><select id="cc_reason"><option value="">اختر السبب...</option>${reasons.map(r => `<option value="${h(r.code)}">${h(r.label)}</option>`).join('')}</select></div>
                <div class="field"><label>تفاصيل السبب</label><textarea id="cc_text" rows="3"></textarea></div>
                <div class="note-form-error" id="cc_error" style="display:none"></div>`,
            footer: `<button class="btn btn-danger" id="cc_ok">${A.icon('xCircle')} تأكيد الإلغاء</button><button class="btn" data-close>رجوع</button>`,
            onOpen: (root, close) => {
                root.querySelector('#cc_ok').onclick = async () => {
                    const reasonCode = root.querySelector('#cc_reason').value;
                    const reasonText = root.querySelector('#cc_text').value.trim();
                    const err = root.querySelector('#cc_error');
                    if (!reasonCode) { err.textContent = 'اختر سبب الإلغاء'; err.style.display = 'block'; return; }
                    if ((reasonCode === 'other' || reasonCode === 'admin_decision') && reasonText.length < 3) { err.textContent = 'اكتب تفاصيل السبب'; err.style.display = 'block'; return; }
                    try {
                        const res = await A.post(`/control/${kind}/${encodeURIComponent(rec.id)}/cancel`, { reasonCode, reasonText });
                        close(); A.toast((res && res.message) || 'تم الإلغاء'); refreshKind(kind);
                    } catch (e) { err.textContent = errorText(e); err.style.display = 'block'; }
                };
            }
        });
        return modal;
    }

    function openReject(kind, rec) {
        const modal = A.rawModal({
            title: `رفض ${KIND_CFG[kind].label} ${rec.number || ''}`,
            body: `<div class="field"><label>سبب الرفض *</label><textarea id="cr_reason" rows="3"></textarea></div><div class="note-form-error" id="cr_error" style="display:none"></div>`,
            footer: `<button class="btn btn-danger" id="cr_ok">تأكيد الرفض</button><button class="btn" data-close>رجوع</button>`,
            onOpen: (root, close) => {
                root.querySelector('#cr_ok').onclick = async () => {
                    const reason = root.querySelector('#cr_reason').value.trim();
                    const err = root.querySelector('#cr_error');
                    if (reason.length < 3) { err.textContent = 'اكتب سبب الرفض'; err.style.display = 'block'; return; }
                    try { const res = await A.post(`/control/${kind}/${encodeURIComponent(rec.id)}/reject`, { reason }); close(); A.toast((res && res.message) || 'تم الرفض'); refreshKind(kind); }
                    catch (e) { err.textContent = errorText(e); err.style.display = 'block'; }
                };
            }
        });
        return modal;
    }

    function openRefuse(kind, rec) {
        const modal = A.rawModal({
            title: `رفض توقيع المخالفة ${rec.number || ''}`,
            body: `<div class="field"><label>الشاهد</label><input id="cfr_witness" placeholder="اسم الشاهد عند رفض التوقيع"></div>
                <div class="field"><label>ملاحظة الرفض</label><textarea id="cfr_note" rows="3"></textarea></div>
                <div class="alert warning">${A.icon('bell')}<div>تُسجل واقعة رفض التوقيع بالتاريخ والوقت، وتُسجل رسالة SMS للموظف باسم TShahathiEx (البوابة غير متصلة — تُسجل غير مرسلة).</div></div>`,
            footer: `<button class="btn btn-danger" id="cfr_ok">تسجيل رفض التوقيع</button><button class="btn" data-close>رجوع</button>`,
            onOpen: (root, close) => {
                root.querySelector('#cfr_ok').onclick = async () => {
                    try {
                        const res = await A.post(`/control/${kind}/${encodeURIComponent(rec.id)}/refuse`, { witness: root.querySelector('#cfr_witness').value.trim(), note: root.querySelector('#cfr_note').value.trim() });
                        close(); A.toast((res && res.message) || 'تم تسجيل الرفض'); refreshKind(kind);
                    } catch (e) { A.toast(errorText(e), 'error'); }
                };
            }
        });
        return modal;
    }

    function openCreateVariable(kind, rec) {
        const now = new Date();
        const modal = A.rawModal({
            title: `إنشاء خصم مالي للمخالفة ${rec.number || ''}`,
            body: `<div class="alert info">${A.icon('money')}<div>يُنشأ متغير مالي «خصم مخالفة» مرتبط برقم المخالفة <strong>${h(rec.number || '')}</strong> بحالة بانتظار الاعتماد.</div></div>
                <div class="form-grid">
                    <div class="field"><label>المبلغ *</label><input type="number" min="0" step="0.01" id="cv_amount" value="${rec.deductionAmount !== null && rec.deductionAmount !== undefined ? h(rec.deductionAmount) : ''}"></div>
                    <div class="field"><label>شهر الراتب</label><select id="cv_month">${MONTHS.map(m => `<option value="${m.value}" ${String(now.getMonth() + 1) === m.value ? 'selected' : ''}>${h(m.label)}</option>`).join('')}</select></div>
                    <div class="field"><label>السنة</label><input type="number" id="cv_year" value="${now.getFullYear()}"></div>
                </div><div class="note-form-error" id="cv_err" style="display:none"></div>`,
            footer: `<button class="btn btn-primary" id="cv_ok">إنشاء المتغير</button><button class="btn" data-close>رجوع</button>`,
            onOpen: (root, close) => {
                root.querySelector('#cv_ok').onclick = async () => {
                    const err = root.querySelector('#cv_err');
                    try {
                        const res = await A.post(`/control/${kind}/${encodeURIComponent(rec.id)}/create_variable`, {
                            amount: root.querySelector('#cv_amount').value,
                            salaryMonth: root.querySelector('#cv_month').value,
                            salaryYear: root.querySelector('#cv_year').value
                        });
                        close(); A.toast((res && res.message) || 'تم إنشاء المتغير'); refreshKind(kind);
                    } catch (e) { err.textContent = errorText(e); err.style.display = 'block'; }
                };
            }
        });
        return modal;
    }

    // ───────────── إدارة الأنواع/الدرجات ─────────────
    function openTypes(kind) {
        const st = stateOf(kind);
        const meta = st.meta || {};
        const typeField = (rec, prefix) => {
            rec = rec || {};
            let extra = '';
            if (kind === 'violations') extra = `<div class="field"><label>طبيعة الدرجة</label><div class="row" style="gap:12px;flex-wrap:wrap"><label class="check"><input type="checkbox" id="${prefix}_ded" ${rec.deduction ? 'checked' : ''}> تتطلب خصمًا ماليًا</label><label class="check"><input type="checkbox" id="${prefix}_sus" ${rec.suspension ? 'checked' : ''}> إيقاف عن العمل</label><label class="check"><input type="checkbox" id="${prefix}_warn" ${rec.warning ? 'checked' : ''}> إنذار نهائي</label></div></div>`;
            else if (kind === 'variables') extra = `<div class="field"><label>الاتجاه</label><select id="${prefix}_direction"><option value="deduction" ${rec.direction !== 'addition' ? 'selected' : ''}>خصم</option><option value="addition" ${rec.direction === 'addition' ? 'selected' : ''}>إضافة</option></select></div>
                <div class="field"><label>نوع الربط المطلوب</label><select id="${prefix}_link"><option value="either" ${(rec.linkKind || 'either') === 'either' ? 'selected' : ''}>مخالفة أو ملاحظة</option><option value="violation" ${rec.linkKind === 'violation' ? 'selected' : ''}>رقم مخالفة</option><option value="note" ${rec.linkKind === 'note' ? 'selected' : ''}>رقم ملاحظة</option></select></div>
                <div class="field"><label>خيارات</label><div class="row" style="gap:12px;flex-wrap:wrap"><label class="check"><input type="checkbox" id="${prefix}_advance" ${rec.isAdvance ? 'checked' : ''}> سلفة بأقساط</label><label class="check"><input type="checkbox" id="${prefix}_flip" ${rec.allowDirectionFlip ? 'checked' : ''}> يسمح بتغيير الاتجاه</label></div></div>`;
            else if (kind === 'circulars') extra = `<div class="field"><label>بادئة الترقيم *</label><input id="${prefix}_prefix" value="${h(rec.prefix || '')}" placeholder="مثال: تعميم إداري"></div>`;
            else extra = `<div class="field"><label>السرية</label><label class="check"><input type="checkbox" id="${prefix}_conf" ${rec.confidential ? 'checked' : ''}> حافز خاص سري (لا يراه إلا المخولون)</label></div>`;
            return `<div class="field"><label>الاسم *</label><input id="${prefix}_name" value="${h(rec.name || '')}"></div>
                <div class="field"><label>مفعّل للاستخدام</label><label class="switch"><input type="checkbox" id="${prefix}_active" ${rec.active !== false ? 'checked' : ''}> نعم</label><div class="help">الحذف غير متاح — أوقف النوع للإبقاء على السجلات القديمة</div></div>${extra}`;
        };
        const renderBody = () => `<div class="alert info">${A.icon('settings')}<div>أضف أنواعًا/درجات جديدة أو عدّل أسماءها وفعّلها أو أوقفها. لا يمكن حذف أي نوع مستخدم؛ يُوقف فقط.</div></div>
            ${A.table({ columns: [
                { key: 'name', label: 'الاسم' },
                { key: 'order', label: 'الترتيب', align: 'left' },
                { key: 'active', label: 'الحالة', render: t => t.active !== false ? '<span class="badge success">مفعّل</span>' : '<span class="badge">موقوف</span>' }
            ], rows: meta.types || [], actions: t => [{ title: 'تعديل', icon: 'edit', action: 'typeEdit' }], empty: 'لا توجد أنواع' })}
            <div class="card mt"><div class="card-head"><h3 id="typeFormTitle">إضافة نوع/درجة جديد</h3></div><div class="card-pad"><input type="hidden" id="type_id"><div class="form-grid" id="typeFields">${typeField({}, 'tp')}</div><div class="note-form-error" id="typeErr" style="display:none"></div><div class="row mt" style="gap:8px"><button class="btn btn-primary" id="typeSave">${A.icon('check')} حفظ النوع</button><button class="btn" id="typeReset">جديد</button></div></div></div>`;
        const modal = A.rawModal({
            title: `${KIND_CFG[kind].typesLabel} — ${KIND_CFG[kind].label}`,
            size: 'lg', dismissable: true,
            body: `<div id="typesBody">${renderBody()}</div>`,
            footer: '<button class="btn" data-close>إغلاق</button>',
            onOpen: root => {
                const bind = () => {
                    const body = root.querySelector('#typesBody');
                    const $ = id => root.querySelector('#' + id);
                    const fill = rec => {
                        $('type_id').value = rec.id || '';
                        $('typeFormTitle').textContent = rec.id ? `تعديل: ${rec.name}` : 'إضافة نوع/درجة جديد';
                        $('typeFields').innerHTML = typeField(rec, 'tp');
                        if (kind === 'violations') {
                            $('tp_ded').checked = !!rec.deduction; $('tp_sus').checked = !!rec.suspension; $('tp_warn').checked = !!rec.warning;
                        }
                    };
                    A.bindActions({ typeEdit: id => { const rec = (meta.types || []).find(t => t.id === id); if (rec) { fill(rec); root.querySelector('#typeFormTitle').scrollIntoView({ behavior: 'smooth' }); } } });
                    $('typeReset').onclick = () => fill({});
                    $('typeSave').onclick = async () => {
                        const err = $('typeErr');
                        err.style.display = 'none';
                        const payload = { name: $('tp_name').value.trim(), active: $('tp_active').checked };
                        if (kind === 'violations') Object.assign(payload, { deduction: $('tp_ded').checked, suspension: $('tp_sus').checked, warning: $('tp_warn').checked });
                        else if (kind === 'variables') Object.assign(payload, { direction: $('tp_direction').value, linkKind: $('tp_link').value, isAdvance: $('tp_advance').checked, allowDirectionFlip: $('tp_flip').checked });
                        else if (kind === 'circulars') payload.prefix = $('tp_prefix').value.trim();
                        else payload.confidential = $('tp_conf').checked;
                        const id = $('type_id').value;
                        try {
                            if (id) await A.put(`/control/${kind}/types/${encodeURIComponent(id)}`, payload);
                            else await A.post(`/control/${kind}/types`, payload);
                            await loadMeta(kind, true);
                            const fresh = stateOf(kind).meta || {};
                            meta.types = fresh.types || [];
                            body.innerHTML = renderBody();
                            bind();
                            fill({});
                            A.toast('تم حفظ النوع');
                            refreshKind(kind);
                        } catch (e) { err.textContent = errorText(e); err.style.display = 'block'; }
                    };
                };
                bind();
            }
        });
        return modal;
    }

    // واجهة مساعدة لمديول compensation
    A.comp = { renderWindow };
})();
