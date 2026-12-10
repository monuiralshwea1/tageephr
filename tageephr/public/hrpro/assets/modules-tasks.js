'use strict';

/* ═══════════════════════════════════════════════════════════════
   وحدة الأعمال اليومية
   ترميز الأعمال اليومية، إسنادها للموظفين، تنفيذها اليومي،
   المهام الإضافية، متابعة الالتزام، التقارير والأرشيف
   ═══════════════════════════════════════════════════════════════ */

(function () {
    const A = window.App;
    const h = A.h;

    A.registerRoutes([
        { path: 'tasks', module: 'tasks', label: 'الأعمال اليومية', subtitle: 'ترميز الأعمال اليومية وإسنادها وتنفيذها ومتابعتها وتقاريرها', icon: 'check', group: 'الموارد البشرية', permission: 'tasks' }
    ]);

    const STATUS = {
        new: { label: 'جديدة', badge: 'info', color: '#2563eb' },
        in_progress: { label: 'قيد التنفيذ', badge: 'warning', color: '#d97706' },
        on_hold: { label: 'معلّقة', badge: 'purple', color: '#7c3aed' },
        completed: { label: 'مكتملة', badge: 'success', color: '#16a34a' },
        cancelled: { label: 'ملغاة', badge: 'danger', color: '#dc2626' }
    };
    const PRIORITY = { low: 'منخفضة', normal: 'عادية', high: 'عالية', urgent: 'عاجلة' };
    const PRIORITY_BADGE = { low: '', normal: 'info', high: 'warning', urgent: 'danger' };
    const REQUEST_TYPES = { advance: 'سلفة', complaint: 'شكوى', other: 'طلب عام', leave: 'إجازة' };
    const REQUEST_STATUS = { pending: 'معلّق', approved: 'معتمد', rejected: 'مرفوض' };
    const REQUEST_STATUS_BADGE = { pending: 'warning', approved: 'success', rejected: 'danger' };
    const CATEGORIES = ['إدارية', 'تشغيلية', 'مالية', 'موارد بشرية', 'تدريب وتطوير', 'مشروع', 'أخرى'];

    const tabsBar = (tabs, active) => `<div class="tabs">${tabs.map(t => `<button class="tab ${t.id === active ? 'active' : ''}" data-tab="${t.id}">${h(t.label)}</button>`).join('')}</div>`;
    const empty = message => `<div class="empty">${A.icon('file')}<div>${h(message || 'لا توجد بيانات')}</div></div>`;

    function bindTabs(view, active, onChange) {
        view.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => onChange(btn.dataset.tab)));
        onChange(active);
    }

    const statusOf = t => STATUS[t.status] || STATUS.new;
    const daysLeft = task => {
        if (!task.dueDate) return null;
        const due = new Date(String(task.dueDate).slice(0, 10) + 'T00:00:00');
        const now = new Date(A.today() + 'T00:00:00');
        return Math.round((due - now) / 86400000);
    };
    const isOverdue = task => !['completed', 'cancelled'].includes(task.status) && daysLeft(task) !== null && daysLeft(task) < 0;

    function progressBar(value, color) {
        const p = Math.max(0, Math.min(100, A.num(value)));
        return `<div class="task-progress"><div class="tp-track"><div class="tp-fill" style="width:${p}%;background:${color || 'var(--brand)'}"></div></div><span>${A.numFmt(p)}%</span></div>`;
    }

    // ───────────── نموذج المهمة ─────────────
    function taskForm(task) {
        const today = A.today();
        const values = {
            status: 'new', priority: 'normal', progress: 0, startDate: today,
            dueDate: today, ...(task || {})
        };
        A.formModal({
            title: task ? `تعديل المهمة — ${task.title}` : 'إسناد مهمة جديدة',
            size: 'lg',
            fields: [
                { type: 'section', label: 'بيانات المهمة', icon: 'check' },
                { key: 'title', label: 'عنوان المهمة', required: true, full: true },
                { key: 'description', label: 'وصف المهمة والمطلوب تنفيذه', type: 'textarea', full: true, rows: 3 },
                { key: 'employeeId', label: 'الموظف المسؤول', type: 'select', options: A.options.employees(), required: true },
                { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), placeholder: 'فرع الموظف' },
                { key: 'category', label: 'التصنيف', type: 'select', options: CATEGORIES.map(c => ({ value: c, label: c })), default: 'إدارية' },
                { key: 'priority', label: 'الأولوية', type: 'select', options: Object.keys(PRIORITY).map(k => ({ value: k, label: PRIORITY[k] })), default: 'normal' },
                { type: 'section', label: 'الفترة الزمنية والتنفيذ', icon: 'clock' },
                { key: 'startDate', label: 'تاريخ البدء', type: 'date', default: today },
                { key: 'dueDate', label: 'تاريخ الاستحقاق', type: 'date', required: true, default: today },
                { key: 'dueTime', label: 'وقت الاستحقاق', type: 'time', default: '17:00' },
                { key: 'estimatedHours', label: 'الساعات التقديرية', type: 'number', step: '0.5', min: 0 },
                { key: 'status', label: 'حالة المهمة', type: 'select', options: Object.keys(STATUS).map(k => ({ value: k, label: STATUS[k].label })), default: 'new' },
                { key: 'progress', label: 'نسبة الإنجاز الحالية (%)', type: 'number', min: 0, max: 100, step: 5, default: 0 },
                { key: 'notes', label: 'ملاحظات / معايير الإنجاز', type: 'textarea', full: true, rows: 2 }
            ],
            values,
            submitLabel: task ? 'حفظ التعديلات' : 'إسناد المهمة',
            onSubmit: async data => {
                const employee = A.employeeById(data.employeeId) || {};
                const payload = {
                    ...data,
                    employeeName: employee.name || '',
                    branchId: data.branchId || employee.branchId || '',
                    departmentId: employee.departmentId || '',
                    progress: Math.max(0, Math.min(100, A.num(data.progress))),
                    estimatedHours: A.num(data.estimatedHours)
                };
                if (payload.progress >= 100) payload.status = 'completed';
                if (task) await A.put('/collections/tasks/' + task.id, payload);
                else await A.post('/collections/tasks', payload);
                A.closeModal();
                A.toast(task ? 'تم حفظ المهمة' : 'تم إسناد المهمة وإشعار الموظف');
                await A.refresh();
            }
        });
    }

    // ───────────── متابعة الإنجاز (متاحة للموظف المسؤول أيضًا) ─────────────
    A.taskProgressModal = (task, onDone) => {
        const modal = A.rawModal({
            title: `متابعة المهمة — ${task.title}`,
            size: 'lg',
            body: `<div class="grid grid-2" style="gap:12px">
                    <div class="stat-line"><span>الموظف المسؤول</span><strong>${h(A.employeeName(task.employeeId) || '—')}</strong></div>
                    <div class="stat-line"><span>الاستحقاق</span><strong>${A.date(task.dueDate)} ${h(task.dueTime || '')}</strong></div>
                    <div class="stat-line"><span>الأولوية</span><strong>${h(PRIORITY[task.priority] || '—')}</strong></div>
                    <div class="stat-line"><span>الحالة الحالية</span><strong>${h(statusOf(task).label)}</strong></div>
                </div>
                ${task.description ? `<div class="alert mt">${A.icon('file')}<div>${h(task.description)}</div></div>` : ''}
                <div class="form-grid mt">
                    <div class="field"><label>نسبة الإنجاز (%)</label><input type="range" id="tpRange" min="0" max="100" step="5" value="${A.num(task.progress)}" style="padding:0"></div>
                    <div class="field"><label>النسبة المحددة</label><input type="number" id="tpValue" min="0" max="100" step="1" value="${A.num(task.progress)}"></div>
                    <div class="field"><label>الحالة</label><select id="tpStatus">${Object.keys(STATUS).map(k => `<option value="${k}" ${task.status === k ? 'selected' : ''}>${h(STATUS[k].label)}</option>`).join('')}</select></div>
                    <div class="field"><label>ملاحظة التحديث</label><input id="tpNote" placeholder="ما الذي أُنجز؟"></div>
                </div>
                <div class="section-title mt">سجل التحديثات</div>
                <div id="tpTimeline" class="small muted">جارٍ تحميل السجل...</div>`,
            footer: `<button class="btn btn-primary" id="tpSave">${A.icon('check')} حفظ التحديث</button><button class="btn" data-close>إغلاق</button>`
        });
        const range = modal.querySelector('#tpRange');
        const value = modal.querySelector('#tpValue');
        const timeline = modal.querySelector('#tpTimeline');
        range.oninput = () => { value.value = range.value; };
        value.oninput = () => { range.value = value.value; };
        const renderTimeline = comments => {
            if (!comments.length) { timeline.innerHTML = '<div class="muted">لا توجد تحديثات مسجلة بعد</div>'; return; }
            timeline.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px">${comments.slice().reverse().map(c => `
                <div class="stat-line" style="display:block">
                    <div><strong>${h(c.authorName || '')}</strong> — ${A.numFmt(c.progress)}% (${h((STATUS[c.status] || {}).label || c.status || '')})</div>
                    ${c.note ? `<div class="small">${h(c.note)}</div>` : ''}
                    <div class="small muted">${A.dateTime(c.createdAt)}</div>
                </div>`).join('')}</div>`;
        };
        A.get('/tasks/' + task.id + '/timeline')
            .then(res => renderTimeline((res.data || {}).comments || []))
            .catch(err => { timeline.textContent = err.message; });
        modal.querySelector('#tpSave').onclick = async () => {
            try {
                const progress = A.num(value.value);
                const status = modal.querySelector('#tpStatus').value;
                await A.post(`/tasks/${task.id}/progress`, { progress, status, note: modal.querySelector('#tpNote').value });
                modal.close();
                A.toast('تم تحديث نسبة الإنجاز');
                if (onDone) onDone(); else await A.refresh();
            } catch (err) { A.toast(err.message, 'error'); }
        };
    };

    // ───────────── طلبات الخدمة الذاتية ─────────────
    A.selfRequestModal = (type, employee, onDone) => {
        const labels = { advance: 'طلب سلفة', complaint: 'تقديم شكوى / ملاحظة', other: 'طلب عام' };
        const fields = [
            { key: 'subject', label: 'الموضوع', required: true, full: true, default: labels[type] || 'طلب' },
            { key: 'details', label: 'التفاصيل', type: 'textarea', full: true, rows: 4, required: type !== 'advance' }
        ];
        if (type === 'advance') {
            fields.push(
                { key: 'amount', label: 'المبلغ المطلوب', type: 'number', step: '0.01', required: true },
                { key: 'monthlyDeduction', label: 'القسط الشهري المقترح', type: 'number', step: '0.01', help: 'اتركه فارغًا ليحدده المحاسب' }
            );
        }
        fields.push({ key: 'priority', label: 'الأهمية', type: 'select', options: Object.keys(PRIORITY).map(k => ({ value: k, label: PRIORITY[k] })), default: 'normal' });
        A.formModal({
            title: labels[type] || 'طلب',
            size: 'lg',
            fields,
            onSubmit: async data => {
                const res = await A.post('/self/requests', { ...data, type });
                A.closeModal();
                A.toast(res.message);
                if (onDone) onDone(); else await A.refresh();
            }
        });
    };

    function requestReviewModal(request, onDone) {
        const modal = A.rawModal({
            title: `مراجعة الطلب — ${REQUEST_TYPES[request.type] || request.type}`,
            size: 'lg',
            body: `<div class="grid grid-2" style="gap:12px">
                    <div class="stat-line"><span>الموظف</span><strong>${h(request.employeeName || '')}</strong></div>
                    <div class="stat-line"><span>التاريخ</span><strong>${A.dateTime(request.createdAt)}</strong></div>
                    <div class="stat-line"><span>الموضوع</span><strong>${h(request.subject || '')}</strong></div>
                    <div class="stat-line"><span>الحالة</span><strong>${h(REQUEST_STATUS[request.status] || request.status)}</strong></div>
                    ${request.amount ? `<div class="stat-line"><span>المبلغ المطلوب</span><strong>${A.money(request.amount)}</strong></div>` : ''}
                    ${request.monthlyDeduction ? `<div class="stat-line"><span>القسط المقترح</span><strong>${A.money(request.monthlyDeduction)}</strong></div>` : ''}
                </div>
                <div class="alert mt">${A.icon('file')}<div>${h(request.details || 'لا توجد تفاصيل')}</div></div>
                ${request.reviewNote ? `<div class="alert mt">${A.icon('checkCircle')}<div>${h(request.reviewNote)}</div></div>` : ''}
                <div class="field mt"><label>ملاحظة المراجعة (تظهر للموظف)</label><input id="reqNote" value="${h(request.reviewNote || '')}"></div>`,
            footer: `<button class="btn btn-primary" id="reqApprove">${A.icon('check')} اعتماد</button><button class="btn btn-danger" id="reqReject">${A.icon('x')} رفض</button><button class="btn" data-close>إغلاق</button>`
        });
        const review = async status => {
            try {
                const note = modal.querySelector('#reqNote').value;
                const res = await A.put(`/self/requests/${request.id}/review`, { status, note });
                modal.close();
                A.toast(res.message);
                if (onDone) onDone(); else await A.refresh();
            } catch (err) { A.toast(err.message, 'error'); }
        };
        modal.querySelector('#reqApprove').onclick = () => review('approved');
        modal.querySelector('#reqReject').onclick = () => review('rejected');
    }

    // ───────────── الأعمال اليومية للموظف ─────────────
    const DW_STATUS = {
        assigned: { label: 'مسند — لم يُنفّذ', badge: 'info', color: '#2563eb' },
        accepted: { label: 'مستلم ومقبول', badge: 'info', color: '#0891b2' },
        in_progress: { label: 'قيد التنفيذ', badge: 'warning', color: '#d97706' },
        completed: { label: 'تمت — بانتظار المراجعة', badge: 'purple', color: '#7c3aed' },
        not_done: { label: 'لم تتم', badge: 'danger', color: '#dc2626' },
        approved: { label: 'معتمد', badge: 'success', color: '#16a34a' },
        rejected: { label: 'مرفوض', badge: 'danger', color: '#dc2626' },
        cancelled: { label: 'ملغى', badge: '', color: '#64748b' }
    };
    const DW_SOURCE = {
        assignment: { label: 'مهمة يومية', badge: 'info' },
        additional: { label: 'مهمة إضافية', badge: 'warning' }
    };
    const DW_OPEN = ['assigned', 'accepted', 'in_progress'];
    const DW_WEEKDAYS = [['0', 'الاثنين'], ['1', 'الثلاثاء'], ['2', 'الأربعاء'], ['3', 'الخميس'], ['4', 'الجمعة'], ['5', 'السبت'], ['6', 'الأحد']];
    const dwLabel = work => DW_STATUS[work.status] || DW_STATUS.assigned;
    const dwSource = work => DW_SOURCE[work.source] || DW_SOURCE.assignment;
    const dwOverdue = work => DW_OPEN.includes(work.status) && work.dueDate && dayDiff(work.dueDate) < 0;
    const dwMe = () => (A.state.user || {}).employeeId || '';
    const dwIsMine = work => !!dwMe() && work.employeeId === dwMe();
    const dwCanManage = () => A.can('tasks', 'add') || A.can('tasks', 'edit');
    const dwCanReview = () => A.can('tasks', 'edit');
    const dwTypes = () => (A.state.data.taskTypes || []);
    const dwTime = v => (v ? String(v).slice(0, 5) : '—');
    const dwTaskOptions = blank => [{ value: '', label: blank || '— غير مرتبط بالترميز —' }]
        .concat(dwTypes().filter(t => t.active !== false).map(t => ({ value: t.id, label: `${t.code || ''} — ${t.name}` })));
    const dwSourceBadge = work => A.badge(dwSource(work).badge, dwSource(work).label);
    const dwComments = work => (work.comments || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));

    function dayDiff(day) {
        const due = new Date(String(day).slice(0, 10) + 'T00:00:00');
        return Math.round((due - new Date(A.today() + 'T00:00:00')) / 86400000);
    }

    // نموذج المدير: إضافة عمل يومي / مهمة إضافية
    function dwForm(work, defaults) {
        const today = A.today();
        A.formModal({
            title: work ? `تعديل العمل اليومي — ${work.title}` : 'إضافة عمل يومي / مهمة إضافية',
            size: 'lg',
            fields: [
                { type: 'section', label: 'العمل اليومي', icon: 'check' },
                { key: 'taskTypeId', label: 'العمل من ترميز الأعمال اليومية', type: 'select', options: dwTaskOptions('— عمل غير مرمز —'), help: 'الترميز هو قائمة أعمال الشركة المعتمدة، والقائمة قابلة للبحث بالكتابة' },
                { key: 'title', label: 'عنوان العمل (إن لم تكن مرمزة)', full: true },
                { key: 'source', label: 'مصدر العمل', type: 'select', default: 'additional', options: [{ value: 'additional', label: 'مهمة إضافية من الإدارة' }, { value: 'assignment', label: 'عمل يومي مسند' }], help: 'الأعمال اليومية تأتي من جدول الإسناد، والإضافية ترسلها الإدارة' },
                { key: 'description', label: 'المطلوب تنفيذه', type: 'textarea', full: true, rows: 3 },
                { key: 'employeeId', label: 'الموظف المسند إليه', type: 'select', options: A.options.employees(), required: true },
                { type: 'section', label: 'التوقيت', icon: 'clock' },
                { key: 'workDate', label: 'تاريخ التنفيذ', type: 'date', required: true, default: today },
                { key: 'startTime', label: 'وقت البداية', type: 'time' },
                { key: 'endTime', label: 'وقت النهاية', type: 'time' },
                { key: 'priority', label: 'الأولوية', type: 'select', default: 'normal', options: Object.keys(PRIORITY).map(k => ({ value: k, label: PRIORITY[k] })) },
                { key: 'requiresAcceptance', label: 'الموظف يقر بالقبول قبل التنفيذ', type: 'checkbox', default: true },
                { key: 'notes', label: 'ملاحظات للموظف', type: 'textarea', full: true, rows: 2 }
            ],
            values: { status: 'assigned', requiresAcceptance: true, source: 'additional', taskTypeId: '', workDate: today, startTime: '', endTime: '', ...(defaults || {}), ...(work || {}) },
            submitLabel: work ? 'حفظ التعديلات' : 'حفظ وإرسال',
            onSubmit: async data => {
                const task = dwTypes().find(t => t.id === data.taskTypeId) || {};
                const payload = { ...data, title: data.title || task.name || '', dueDate: data.workDate, dueTime: data.endTime || '', description: data.description || task.description || '' };
                if (!payload.title) throw new Error('اختر مهمة من الترميز أو اكتب عنوان العمل');
                if (work) await A.put('/daily-works/' + work.id, payload);
                else await A.post('/daily-works', payload);
                A.closeModal();
                A.toast(work ? 'تم حفظ العمل اليومي' : 'تم إرسال العمل وإشعار الموظف');
                await A.refresh();
            }
        });
    }

    // نموذج ترميز الأعمال اليومية
    function dwTypeForm(task) {
        A.formModal({
            title: task ? `تعديل عمل يومي مرمز — ${task.name}` : 'ترميز عمل يومي جديد',
            size: 'lg',
            fields: [
                { key: 'code', label: 'رمز التكليف', placeholder: 'يُولَّد تلقائيًا (1050001، 1050002...)', help: 'رمز الترميز هو نفسه رمز التكليف. اتركه فارغًا ليولده النظام تلقائيًا بنفس التسلسل.' },
                { key: 'name', label: 'اسم العمل اليومي', required: true },
                { key: 'jobTitle', label: 'المسمى الوظيفي المسؤول', help: 'مثال: مدير الفرع، المحاسب، موظفة الموارد البشرية' },
                { key: 'departmentId', label: 'القسم', type: 'select', options: [{ value: '', label: 'كل الأقسام' }].concat(A.options.departments()) },
                { key: 'description', label: 'وصف المهمة', type: 'textarea', full: true, rows: 3 },
                { key: 'defaultStartTime', label: 'وقت البداية الافتراضي', type: 'time' },
                { key: 'defaultEndTime', label: 'وقت النهاية الافتراضي', type: 'time' },
                { key: 'active', label: 'المهمة سارية', type: 'checkbox', default: true }
            ],
            values: { active: true, ...(task || {}) },
            submitLabel: task ? 'حفظ الترميز' : 'إضافة العمل اليومي',
            onSubmit: async data => {
                if (task) await A.put('/task-types/' + task.id, data);
                else await A.post('/task-types', data);
                A.closeModal();
                A.toast(task ? 'تم حفظ الترميز' : 'تمت إضافة العمل اليومي إلى الترميز');
                await A.refresh();
            }
        });
    }

    // نموذج إسناد الأعمال اليومية للموظف (جدول الإسناد)
    function dwAssignForm(row) {
        const today = A.today();
        const taskOptions = dwTypes().filter(t => t.active !== false)
            .map(t => ({ value: t.id, label: `${t.code || ''} — ${t.name}`.trim() }));
        const employeeOptions = A.options.employees().map(o => ({ value: o.value, label: o.label }));
        A.formModal({
            title: row ? `تعديل إسناد الأعمال اليومية — ${row.taskName}` : 'إسناد الأعمال اليومية للموظف',
            size: 'lg',
            fields: [
                { type: 'section', label: 'الموظف المستفيد', icon: 'users' },
                { key: 'employeeId', label: 'الموظف الأساسي', type: 'select', options: A.options.employees(), required: true, help: 'القائمة قابلة للبحث بالكتابة' },
                { key: 'employeeIds', label: 'موظفون آخرون بنفس الأعمال والفترة', type: 'checksearch', options: employeeOptions, placeholder: 'ابحث باسم الموظف أو رقمه...', help: 'حدد الموظفين من المربعات أمام كل اسم، ويمكن البحث ثم تحديد الكل.' },
                { type: 'section', label: 'الأعمال اليومية', icon: 'check' },
                { key: 'taskTypeId', label: 'العمل اليومي من الترميز', type: 'select', options: dwTaskOptions('— اختر العمل —'), required: true, help: 'القائمة قابلة للبحث بالكتابة' },
                { key: 'taskTypeIds', label: 'أعمال أخرى لنفس الموظف والفترة', type: 'checksearch', options: taskOptions, placeholder: 'ابحث برمز التكليف أو اسم العمل...', help: 'ضع علامة أمام كل عمل مطلوب. تحصل كل أعمال اليوم على نفس رمز التكليف تلقائيًا، والإسناد المكرر لا يُحفظ مرتين.' },
                { type: 'section', label: 'فترة الإسناد', icon: 'calendar' },
                { key: 'fromDate', label: 'من تاريخ', type: 'date', required: true, default: today },
                { key: 'toDate', label: 'إلى تاريخ', type: 'date', required: true, default: today },
                { key: 'startTime', label: 'وقت البداية اليومي', type: 'time' },
                { key: 'endTime', label: 'وقت النهاية اليومي', type: 'time' },
                { key: 'weekdays', label: 'أيام التكرار', type: 'checks', options: DW_WEEKDAYS.map(([v, l]) => ({ value: v, label: l })), help: 'اتركها فارغة لكل الأيام' },
                { key: 'priority', label: 'الأولوية', type: 'select', default: 'normal', options: Object.keys(PRIORITY).map(k => ({ value: k, label: PRIORITY[k] })) },
                { key: 'expectedHours', label: 'الساعات المتوقعة', type: 'number', step: '0.5', min: 0 },
                { key: 'notes', label: 'ملاحظات', type: 'textarea', full: true, rows: 2 },
                { key: 'active', label: 'الإسناد ساري', type: 'checkbox', default: true }
            ],
            values: { active: true, fromDate: today, toDate: today, priority: 'normal', taskTypeIds: [], employeeIds: [], ...(row || {}) },
            submitLabel: row ? 'حفظ الإسناد' : 'إسناد',
            onSubmit: async data => {
                const extras = Array.isArray(data.taskTypeIds) ? data.taskTypeIds : [];
                const more = Array.isArray(data.employeeIds) ? data.employeeIds : [];
                const payload = {
                    ...data, weekdays: Array.isArray(data.weekdays) ? data.weekdays : [],
                    taskTypeIds: [data.taskTypeId].concat(extras).filter(Boolean),
                    employeeIds: [data.employeeId].concat(more).filter(Boolean)
                };
                let message;
                if (row) {
                    await A.put('/task-assignments/' + row.id, payload);
                    message = 'تم حفظ الإسناد';
                } else {
                    const res = await A.post('/task-assignments', payload);
                    message = res.message || 'تم حفظ الإسناد';
                }
                A.closeModal();
                A.toast(message);
                await A.refresh();
            }
        });
    }

    // نافذة تنفيذ العمل اليومي — للموظف المسند إليه والمدير (تعهد + تعقيب + رد)
    A.dailyWorkModal = (work, onDone) => {
        const mine = dwIsMine(work);
        const manager = dwCanReview();
        const closed = ['approved', 'cancelled'].includes(work.status);
        const submitted = !!work.submittedAt;
        const canExecute = (mine || manager) && !closed;
        const canAccept = mine && !submitted && work.status === 'assigned' && work.requiresAcceptance !== false;
        const comments = dwComments(work);
        const history = (work.history || []).slice().reverse();
        const commentHtml = comments.length ? comments.map(c => `<div class="stat-line" style="display:block;margin-bottom:6px">
                <div><strong>${c.by === 'manager' ? 'الإدارة' : 'الموظف'} — ${h(c.authorName || '')}</strong></div>
                <div>${h(c.text || '')}</div>
                <div class="small muted">${A.dateTime(c.at)}</div>
            </div>`).join('') : '<div class="small muted">لا توجد تعقيبات بعد</div>';
        const historyHtml = history.length ? history.slice(0, 12).map(x => `<div class="small muted">${A.dateTime(x.at)} — ${h(x.userName || '')}: ${h(x.action || '')}${x.note ? ' — ' + h(x.note) : ''}</div>`).join('') : '<div class="small muted">لا يوجد سجل</div>';
        const modal = A.rawModal({
            title: `تكليف ${work.assignmentNo || '—'} — قيد ${work.no || ''} — ${work.title}`,
            size: 'lg',
            body: `<div class="grid grid-2" style="gap:12px">
                    <div class="stat-line"><span>الموظف</span><strong>${h(work.employeeName || A.employeeName(work.employeeId))}</strong></div>
                    <div class="stat-line"><span>المصدر</span><strong>${h(dwSource(work).label)}</strong></div>
                    <div class="stat-line"><span>رمز التكليف</span><strong>${h(work.assignmentNo || '—')}</strong></div>
                    <div class="stat-line"><span>رمز المهمة</span><strong>${h(work.taskCode || '—')}</strong></div>
                    <div class="stat-line"><span>تاريخ التنفيذ</span><strong>${A.date(work.workDate)}</strong></div>
                    <div class="stat-line"><span>البصمة اليوم</span><strong>${work.punched ? 'بصم ' + h(work.checkIn || '') : 'لا توجد بصمة'}</strong></div>
                    <div class="stat-line"><span>وقت البداية / النهاية</span><strong>${h(dwTime(work.startTime))} — ${h(dwTime(work.endTime))}</strong></div>
                    <div class="stat-line"><span>الحالة</span><strong>${h(dwLabel(work).label)}</strong></div>
                    <div class="stat-line"><span>مسند من</span><strong>${h(work.assignedBy || '—')}</strong></div>
                </div>
                ${work.description ? `<div class="alert mt">${A.icon('file')}<div>${h(work.description)}</div></div>` : ''}
                ${work.notes ? `<div class="alert mt">${A.icon('alert')}<div>${h(work.notes)}</div></div>` : ''}
                <div class="section-title mt">تعقيبات الإدارة وردود الموظف</div>
                <div>${commentHtml}</div>
                ${manager ? `<div class="field mt"><label>تعقيب الإدارة</label><textarea id="dwComment" rows="2">${h(work.managerNote || '')}</textarea></div>` : ''}
                ${mine ? `<div class="field mt"><label>رد الموظف على التعقيب</label><textarea id="dwReply" rows="2">${h(work.reply || '')}</textarea></div>` : ''}
                ${canExecute ? `<div class="section-title mt">التنفيذ اليومي</div>
                <div class="form-grid">
                    <div class="field"><label>النتيجة</label><select id="dwResult">
                        <option value="done" ${work.result === 'done' ? 'selected' : ''}>تمت</option>
                        <option value="not_done" ${work.result === 'not_done' ? 'selected' : ''}>لم تتم</option>
                    </select></div>
                    <div class="field"><label>وقت البداية</label><input type="time" id="dwStart" value="${h(work.startTime || '')}"></div>
                    <div class="field"><label>وقت النهاية</label><input type="time" id="dwEnd" value="${h(work.endTime || '')}"></div>
                    <div class="field"><label>ملاحظة الموظف</label><input id="dwNote" value="${h(work.employeeNote || '')}"></div>
                    <label class="switch full"><input type="checkbox" id="dwPledge" ${work.pledge ? 'checked' : ''}> التأكيد على التعهد من قبل الموظف على البصمة (أتحمل مسؤولية المهام والعهدة)</label>
                </div>` : ''}
                <div class="section-title mt">سجل العمليات</div>
                <div>${historyHtml}</div>`,
            footer: `${canAccept ? `<button class="btn" id="dwAccept">${A.icon('check')} استلام وقبول المهمة</button>` : ''}
                     ${canExecute ? `<button class="btn btn-primary" id="dwExecute">${A.icon('check')} حفظ وإرسال التنفيذ</button>` : ''}
                     ${manager ? `<button class="btn" id="dwSendComment">${A.icon('checkCircle')} حفظ التعقيب</button>` : ''}
                     ${mine ? `<button class="btn" id="dwSendReply">${A.icon('checkCircle')} حفظ الرد</button>` : ''}
                     ${manager && submitted && work.status !== 'approved' ? `<button class="btn" id="dwApprove">${A.icon('check')} اعتماد</button><button class="btn btn-danger" id="dwReject">رفض</button>` : ''}
                     <button class="btn" data-close>إغلاق</button>`
        });
        const val = id => { const el = modal.querySelector('#' + id); return el ? el.value : ''; };
        const finish = async (call, message) => {
            try {
                const res = await call();
                modal.close();
                A.toast(res.message || message);
                if (onDone) onDone(); else await A.refresh();
            } catch (err) { A.toast(err.message, 'error'); }
        };
        const bind = (id, call) => { const btn = modal.querySelector('#' + id); if (btn) btn.onclick = call; };
        bind('dwAccept', () => finish(() => A.post(`/daily-works/${work.id}/accept`, {}), 'تم تسجيل استلام المهمة'));
        bind('dwExecute', () => {
            const pledgeEl = modal.querySelector('#dwPledge');
            finish(() => A.post(`/daily-works/${work.id}/execute`, {
                result: val('dwResult'), startTime: val('dwStart'), endTime: val('dwEnd'),
                note: val('dwNote'), pledge: !!(pledgeEl && pledgeEl.checked)
            }), 'تم إرسال العمل اليومي');
        });
        bind('dwSendComment', () => finish(() => A.post(`/daily-works/${work.id}/comment`, { text: val('dwComment') }), 'تم حفظ التعقيب'));
        bind('dwSendReply', () => finish(() => A.post(`/daily-works/${work.id}/reply`, { text: val('dwReply') }), 'تم حفظ الرد'));
        bind('dwApprove', () => finish(() => A.post(`/daily-works/${work.id}/review`, { status: 'approved', note: val('dwComment') || val('dwNote') }), 'تم اعتماد العمل'));
        bind('dwReject', () => finish(() => A.post(`/daily-works/${work.id}/review`, { status: 'rejected', note: val('dwComment') || val('dwNote') }), 'تم رفض العمل'));
    };

    // ───────────── الوحدة ─────────────
    A.registerModule('tasks', {
        render: async view => {
            view.innerHTML = `<div class="card">
                ${tabsBar([{ id: 'daily', label: 'الأعمال اليومية' }, { id: 'tasks', label: 'مهام عامة' }, { id: 'requests', label: 'طلبات الموظفين' }], 'daily')}
                <div class="tab-pane" id="tasksPane"></div>
            </div>`;
            const pane = document.getElementById('tasksPane');
            const taskFilters = { search: '', status: '', priority: '', employeeId: '', branchId: '', overdue: false };
            const reqFilters = { search: '', type: '', status: '', employeeId: '' };
            const dwFilters = { search: '', status: '', employeeId: '', range: 'month' };

            const renderTasks = () => {
                const all = (A.state.data.tasks || []).slice();
                const rows = all.filter(t => {
                    if (taskFilters.status && t.status !== taskFilters.status) return false;
                    if (taskFilters.priority && t.priority !== taskFilters.priority) return false;
                    if (taskFilters.employeeId && t.employeeId !== taskFilters.employeeId) return false;
                    if (taskFilters.branchId && t.branchId !== taskFilters.branchId) return false;
                    if (taskFilters.overdue && !isOverdue(t)) return false;
                    if (taskFilters.search) {
                        const q = taskFilters.search.toLowerCase();
                        if (!`${t.title || ''} ${t.description || ''} ${A.employeeName(t.employeeId)} ${t.category || ''}`.toLowerCase().includes(q)) return false;
                    }
                    return true;
                }).sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));

                const open = all.filter(t => !['completed', 'cancelled'].includes(t.status));
                const overdue = all.filter(isOverdue);
                const completed = all.filter(t => t.status === 'completed');
                const avgProgress = open.length ? Math.round(open.reduce((sum, t) => sum + A.num(t.progress), 0) / open.length) : 0;

                pane.innerHTML = `
                    <div class="grid grid-4" style="margin-bottom:16px">
                        <div class="kpi"><div class="kpi-top"><span>مهام مفتوحة</span>${A.icon('list')}</div><div class="kpi-value">${A.numFmt(open.length)}</div><div class="kpi-sub">قيد التنفيذ والمعلّقة</div></div>
                        <div class="kpi warn"><div class="kpi-top"><span>متأخرة</span>${A.icon('clock')}</div><div class="kpi-value">${A.numFmt(overdue.length)}</div><div class="kpi-sub">تجاوزت تاريخ الاستحقاق</div></div>
                        <div class="kpi info"><div class="kpi-top"><span>مكتملة</span>${A.icon('checkCircle')}</div><div class="kpi-value">${A.numFmt(completed.length)}</div><div class="kpi-sub">إجمالي المنجز</div></div>
                        <div class="kpi"><div class="kpi-top"><span>متوسط الإنجاز</span>${A.icon('chart')}</div><div class="kpi-value">${avgProgress}%</div><div class="kpi-sub">لللمهام المفتوحة</div></div>
                    </div>
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <input class="search" id="taskSearch" placeholder="بحث في المهام" value="${h(taskFilters.search)}">
                        <select id="taskStatus"><option value="">كل الحالات</option>${Object.keys(STATUS).map(k => `<option value="${k}" ${taskFilters.status === k ? 'selected' : ''}>${h(STATUS[k].label)}</option>`).join('')}</select>
                        <select id="taskPriority"><option value="">كل الأولويات</option>${Object.keys(PRIORITY).map(k => `<option value="${k}" ${taskFilters.priority === k ? 'selected' : ''}>${h(PRIORITY[k])}</option>`).join('')}</select>
                        <select id="taskEmployee"><option value="">كل الموظفين</option>${A.options.employees().map(o => `<option value="${h(o.value)}" ${taskFilters.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <select id="taskBranch"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${taskFilters.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <label class="switch"><input type="checkbox" id="taskOverdue" ${taskFilters.overdue ? 'checked' : ''}> المتأخرة فقط</label>
                        <span class="grow"></span>
                        <button class="btn" id="taskPrint">${A.icon('print')} طباعة</button>
                        ${A.can('tasks', 'add') ? `<button class="btn btn-primary" id="taskAdd">${A.icon('plus')} مهمة جديدة</button>` : ''}
                    </div>
                    ${A.table({
                        columns: [
                            {
                                key: 'title', label: 'المهمة', render: t => `<div><strong>${h(t.title)}</strong><div class="small muted">${h(t.category || '—')}${t.description ? ' • ' + h(String(t.description).slice(0, 60)) : ''}</div></div>`
                            },
                            { key: 'employeeId', label: 'الموظف', render: t => h(A.employeeName(t.employeeId) || t.employeeName || '—') },
                            { key: 'branchId', label: 'الفرع', render: t => h(A.branchName(t.branchId) || '—') },
                            { key: 'priority', label: 'الأولوية', render: t => A.badge(PRIORITY_BADGE[t.priority] || '', PRIORITY[t.priority] || '—') },
                            {
                                key: 'dueDate', label: 'الاستحقاق', render: t => {
                                    const left = daysLeft(t);
                                    const late = isOverdue(t);
                                    return `<div>${A.date(t.dueDate)} ${h(t.dueTime || '')}<div class="small ${late ? 'text-danger' : 'muted'}">${left === null ? '—' : late ? `متأخرة ${Math.abs(left)} يوم` : left === 0 ? 'تستحق اليوم' : `متبقٍ ${left} يوم`}</div></div>`;
                                }
                            },
                            { key: 'progress', label: 'الإنجاز', render: t => progressBar(t.progress, statusOf(t).color) },
                            { key: 'status', label: 'الحالة', render: t => A.badge(statusOf(t).badge, statusOf(t).label) }
                        ],
                        rows,
                        actions: t => [
                            { title: 'متابعة الإنجاز', icon: 'checkCircle', action: 'taskProgress' },
                            ...(A.can('tasks', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'taskEdit' }] : []),
                            ...(A.can('tasks', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'taskDel', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لا توجد مهام مطابقة للفلاتر'
                    })}`;
                const apply = () => {
                    taskFilters.search = document.getElementById('taskSearch').value;
                    taskFilters.status = document.getElementById('taskStatus').value;
                    taskFilters.priority = document.getElementById('taskPriority').value;
                    taskFilters.employeeId = document.getElementById('taskEmployee').value;
                    taskFilters.branchId = document.getElementById('taskBranch').value;
                    taskFilters.overdue = document.getElementById('taskOverdue').checked;
                    renderTasks();
                };
                document.getElementById('taskSearch').oninput = () => { clearTimeout(view._t); view._t = setTimeout(apply, 250); };
                ['taskStatus', 'taskPriority', 'taskEmployee', 'taskBranch', 'taskOverdue'].forEach(id => { document.getElementById(id).onchange = apply; });
                const add = document.getElementById('taskAdd');
                if (add) add.onclick = () => taskForm(null);
                document.getElementById('taskPrint').onclick = () => A.printTable({
                    title: 'تقرير المهام', subtitle: `${rows.length} مهمة`,
                    filters: [
                        taskFilters.search ? { label: 'بحث', value: taskFilters.search } : null,
                        taskFilters.status ? { label: 'الحالة', value: taskFilters.status } : null,
                        taskFilters.priority ? { label: 'الأولوية', value: PRIORITY[taskFilters.priority] || taskFilters.priority } : null,
                        taskFilters.employeeId ? { label: 'الموظف', value: A.employeeName(taskFilters.employeeId) } : null,
                        taskFilters.branchId ? { label: 'الفرع', value: A.branchName(taskFilters.branchId) } : null,
                        taskFilters.overdue ? { label: 'المتأخرة فقط', value: 'نعم' } : null
                    ].filter(Boolean),
                    columns: [
                        { label: 'الموظف', render: t => h(A.employeeName(t.employeeId) || t.employeeName || '') },
                        { label: 'الفرع', render: t => h(A.branchName(t.branchId) || '') },
                        { label: 'المهمة', render: t => h(t.title) },
                        { label: 'الأولوية', render: t => h(PRIORITY[t.priority] || '') },
                        { label: 'البداية', render: t => A.date(t.startDate) },
                        { label: 'الاستحقاق', render: t => `${A.date(t.dueDate)} ${h(t.dueTime || '')}` },
                        { label: 'الإنجاز', render: t => A.numFmt(t.progress) + '%' },
                        { label: 'الحالة', render: t => h(statusOf(t).label) }
                    ],
                    rows, landscape: true
                });
                A.bindActions({
                    taskProgress: id => A.taskProgressModal(rows.find(t => t.id === id) || {}, renderTasks),
                    taskEdit: id => taskForm(rows.find(t => t.id === id)),
                    taskDel: async id => {
                        if (!(await A.confirm({ title: 'حذف مهمة', message: 'هل تريد حذف هذه المهمة نهائيًا؟', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/collections/tasks/' + id); A.toast('تم حذف المهمة'); await A.refresh(); }
                        catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderRequests = () => {
                const all = (A.state.data.selfRequests || []).slice();
                const rows = all.filter(r => {
                    if (reqFilters.type && r.type !== reqFilters.type) return false;
                    if (reqFilters.status && r.status !== reqFilters.status) return false;
                    if (reqFilters.employeeId && r.employeeId !== reqFilters.employeeId) return false;
                    if (reqFilters.search) {
                        const q = reqFilters.search.toLowerCase();
                        if (!`${r.employeeName || ''} ${r.subject || ''} ${r.details || ''}`.toLowerCase().includes(q)) return false;
                    }
                    return true;
                });
                const pending = all.filter(r => r.status === 'pending');
                pane.innerHTML = `
                    <div class="grid grid-4" style="margin-bottom:16px">
                        <div class="kpi warn"><div class="kpi-top"><span>طلبات معلّقة</span>${A.icon('clock')}</div><div class="kpi-value">${A.numFmt(pending.length)}</div><div class="kpi-sub">بحاجة إلى مراجعة</div></div>
                        <div class="kpi"><div class="kpi-top"><span>سلف</span>${A.icon('credit')}</div><div class="kpi-value">${A.numFmt(all.filter(r => r.type === 'advance').length)}</div><div class="kpi-sub">طلبات سلف مقدّمة</div></div>
                        <div class="kpi info"><div class="kpi-top"><span>شكاوى</span>${A.icon('alert')}</div><div class="kpi-value">${A.numFmt(all.filter(r => r.type === 'complaint').length)}</div><div class="kpi-sub">شكاوى وملاحظات</div></div>
                        <div class="kpi"><div class="kpi-top"><span>معتمدة</span>${A.icon('checkCircle')}</div><div class="kpi-value">${A.numFmt(all.filter(r => r.status === 'approved').length)}</div><div class="kpi-sub">إجمالي المعتمد</div></div>
                    </div>
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <input class="search" id="reqSearch" placeholder="بحث في الطلبات" value="${h(reqFilters.search)}">
                        <select id="reqType"><option value="">كل الأنواع</option>${Object.keys(REQUEST_TYPES).map(k => `<option value="${k}" ${reqFilters.type === k ? 'selected' : ''}>${h(REQUEST_TYPES[k])}</option>`).join('')}</select>
                        <select id="reqStatus"><option value="">كل الحالات</option>${Object.keys(REQUEST_STATUS).map(k => `<option value="${k}" ${reqFilters.status === k ? 'selected' : ''}>${h(REQUEST_STATUS[k])}</option>`).join('')}</select>
                        <select id="reqEmployee"><option value="">كل الموظفين</option>${A.options.employees().map(o => `<option value="${h(o.value)}" ${reqFilters.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <span class="grow"></span>
                        <button class="btn" id="reqPrint">${A.icon('print')} طباعة</button>
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'createdAt', label: 'التاريخ', render: r => A.dateTime(r.createdAt) },
                            { key: 'employeeName', label: 'الموظف' },
                            { key: 'type', label: 'النوع', render: r => A.badge('info', REQUEST_TYPES[r.type] || r.type) },
                            { key: 'subject', label: 'الموضوع' },
                            { key: 'amount', label: 'المبلغ', align: 'left', render: r => r.amount ? A.money(r.amount) : '—' },
                            { key: 'status', label: 'الحالة', render: r => A.badge(REQUEST_STATUS_BADGE[r.status] || '', REQUEST_STATUS[r.status] || r.status) },
                            { key: 'reviewedBy', label: 'راجعه', render: r => h(r.reviewedBy || '—') }
                        ],
                        rows,
                        actions: r => [{ title: 'مراجعة', icon: 'eye', action: 'reqView' }],
                        empty: 'لا توجد طلبات من الخدمة الذاتية'
                    })}`;
                const apply = () => {
                    reqFilters.search = document.getElementById('reqSearch').value;
                    reqFilters.type = document.getElementById('reqType').value;
                    reqFilters.status = document.getElementById('reqStatus').value;
                    reqFilters.employeeId = document.getElementById('reqEmployee').value;
                    renderRequests();
                };
                document.getElementById('reqSearch').oninput = () => { clearTimeout(view._r); view._r = setTimeout(apply, 250); };
                ['reqType', 'reqStatus', 'reqEmployee'].forEach(id => { document.getElementById(id).onchange = apply; });
                document.getElementById('reqPrint').onclick = () => A.printTable({
                    title: 'تقرير طلبات الموظفين', subtitle: `${rows.length} طلب`,
                    filters: [
                        reqFilters.search ? { label: 'بحث', value: reqFilters.search } : null,
                        reqFilters.type ? { label: 'النوع', value: REQUEST_TYPES[reqFilters.type] || reqFilters.type } : null,
                        reqFilters.status ? { label: 'الحالة', value: REQUEST_STATUS[reqFilters.status] || reqFilters.status } : null,
                        reqFilters.employeeId ? { label: 'الموظف', value: A.employeeName(reqFilters.employeeId) } : null
                    ].filter(Boolean),
                    columns: [
                        { label: 'التاريخ', render: r => A.dateTime(r.createdAt) },
                        { label: 'الموظف', render: r => h(r.employeeName || '') },
                        { label: 'النوع', render: r => h(REQUEST_TYPES[r.type] || r.type) },
                        { label: 'الموضوع', render: r => h(r.subject || '') },
                        { label: 'المبلغ', render: r => r.amount ? A.money(r.amount) : '' },
                        { label: 'الحالة', render: r => h(REQUEST_STATUS[r.status] || r.status) },
                        { label: 'ملاحظة المراجعة', render: r => h(r.reviewNote || '') }
                    ],
                    rows, landscape: true
                });
                A.bindActions({ reqView: id => requestReviewModal(all.find(r => r.id === id), renderRequests) });
            };

            const rangeOf = range => {
                const today = A.today();
                const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                if (range === 'today') return { from: today, to: today };
                if (range === 'week') { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() - 6); return { from: iso(d), to: today }; }
                if (range === 'month') return { from: A.monthStart(), to: today };
                return { from: '', to: '' };
            };

            const renderDailyWorks = () => {
                const { from, to } = rangeOf(dwFilters.range);
                const all = (A.state.data.dailyWorks || []).slice();
                const inRange = w => { const day = String(w.workDate || '').slice(0, 10); return (!from || day >= from) && (!to || day <= to); };
                const rows = all.filter(w => {
                    if (!inRange(w)) return false;
                    if (dwFilters.status && w.status !== dwFilters.status) return false;
                    if (dwFilters.employeeId && w.employeeId !== dwFilters.employeeId) return false;
                    if (dwFilters.search) {
                        const q = dwFilters.search.toLowerCase();
                        if (!`${w.title || ''} ${w.description || ''} ${w.employeeName || ''} ${w.assignedBy || ''}`.toLowerCase().includes(q)) return false;
                    }
                    return true;
                }).sort((a, b) => String(b.workDate || '').localeCompare(String(a.workDate || '')));
                const count = status => all.filter(w => inRange(w) && w.status === status).length;
                const openRows = all.filter(w => inRange(w) && DW_OPEN.includes(w.status));
                const chip = (key, label) => `<button class="btn btn-sm ${dwFilters.range === key ? 'btn-primary' : ''}" data-drange="${key}">${h(label)}</button>`;
                const inRangeAll = all.filter(inRange).length;
                const host = document.getElementById('dwPane') || pane;
                host.innerHTML = `
                    <div class="grid grid-4" style="margin-bottom:16px">
                        <div class="kpi"><div class="kpi-top"><span>مفتوحة</span>${A.icon('list')}</div><div class="kpi-value">${A.numFmt(openRows.length)}</div><div class="kpi-sub">مسندة أو قيد التنفيذ</div></div>
                        <div class="kpi info"><div class="kpi-top"><span>بانتظار المراجعة</span>${A.icon('clock')}</div><div class="kpi-value">${A.numFmt(count('completed'))}</div><div class="kpi-sub">أنجزها الموظف</div></div>
                        <div class="kpi"><div class="kpi-top"><span>مقبولة</span>${A.icon('checkCircle')}</div><div class="kpi-value">${A.numFmt(count('approved'))}</div><div class="kpi-sub">اعتمدها المدير</div></div>
                        <div class="kpi warn"><div class="kpi-top"><span>متأخرة</span>${A.icon('alert')}</div><div class="kpi-value">${A.numFmt(openRows.filter(dwOverdue).length)}</div><div class="kpi-sub">تجاوزت الاستحقاق</div></div>
                    </div>
                    <div class="toolbar" style="padding:0 0 14px;border:0;flex-wrap:wrap">
                        <span class="row" style="gap:6px">${chip('today', 'اليوم')}${chip('week', 'آخر 7 أيام')}${chip('month', 'هذا الشهر')}${chip('all', 'الكل')}</span>
                        <input class="search" id="dwSearch" placeholder="بحث في الأعمال" value="${h(dwFilters.search)}">
                        <select id="dwStatus"><option value="">كل الحالات</option>${Object.keys(DW_STATUS).map(k => `<option value="${k}" ${dwFilters.status === k ? 'selected' : ''}>${h(DW_STATUS[k].label)}</option>`).join('')}</select>
                        <select id="dwEmployee"><option value="">كل الموظفين</option>${A.options.employees().map(o => `<option value="${h(o.value)}" ${dwFilters.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <span class="grow"></span>
                        <button class="btn" id="dwPrint">${A.icon('print')} طباعة</button>
                        ${dwCanManage() ? `<button class="btn btn-primary" id="dwAdd">${A.icon('plus')} إسناد عمل</button>` : ''}
                    </div>
                    <div class="small muted" style="margin-bottom:8px">${A.numFmt(rows.length)} عمل من أصل ${A.numFmt(inRangeAll)} في الفترة المحددة</div>
                    ${A.table({
                        columns: [
                            { key: 'workDate', label: 'التاريخ', render: w => A.date(w.workDate) },
                            { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                            { key: 'title', label: 'العمل', render: w => `<div><strong>${h(w.title)}</strong><div class="small muted">${h(w.description ? String(w.description).slice(0, 70) : '')}</div></div>` },
                            { key: 'employeeId', label: 'الموظف', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                            { key: 'dueDate', label: 'الاستحقاق', render: w => { const diff = dayDiff(w.dueDate); const late = dwOverdue(w); return `<div>${A.date(w.dueDate)} ${h(w.dueTime || '')}<div class="small ${late ? 'text-danger' : 'muted'}">${!w.dueDate ? '—' : late ? `متأخر ${Math.abs(diff)} يوم` : diff === 0 ? 'يستحق اليوم' : `متبقٍ ${diff} يوم`}</div></div>`; } },
                            { key: 'priority', label: 'الأولوية', render: w => A.badge(PRIORITY_BADGE[w.priority] || '', PRIORITY[w.priority] || '—') },
                            { key: 'progress', label: 'الإنجاز', render: w => progressBar(w.progress, dwLabel(w).color) },
                            { key: 'status', label: 'الحالة', render: w => A.badge(dwLabel(w).badge, dwLabel(w).label) },
                            { key: 'acceptedAt', label: 'الموافقة', render: w => w.acceptedAt ? A.badge('success', 'موافق') : A.badge('', 'بانتظار') }
                        ],
                        rows,
                        actions: w => [
                            { title: 'عرض ومتابعة', icon: 'eye', action: 'dwView' },
                            ...(dwCanManage() && DW_OPEN.includes(w.status) ? [{ title: 'تعديل', icon: 'edit', action: 'dwEdit' }] : []),
                            ...(dwCanManage() ? [{ title: 'حذف', icon: 'trash', action: 'dwDel', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لا توجد أعمال يومية في الفترة المحددة'
                    })}`;
                const apply = () => {
                    dwFilters.search = document.getElementById('dwSearch').value;
                    dwFilters.status = document.getElementById('dwStatus').value;
                    dwFilters.employeeId = document.getElementById('dwEmployee').value;
                    renderDailyWorks();
                };
                document.getElementById('dwSearch').oninput = () => { clearTimeout(view._dw); view._dw = setTimeout(apply, 250); };
                ['dwStatus', 'dwEmployee'].forEach(id => { document.getElementById(id).onchange = apply; });
                pane.querySelectorAll('[data-drange]').forEach(btn => btn.onclick = () => { dwFilters.range = btn.dataset.drange; renderDailyWorks(); });
                const addBtn = document.getElementById('dwAdd');
                if (addBtn) addBtn.onclick = () => dwForm(null);
                document.getElementById('dwPrint').onclick = () => A.printTable({
                    title: 'الأعمال اليومية للموظفين', subtitle: `${rows.length} عمل`,
                    filters: [
                        from ? { label: 'من', value: A.date(from) } : null,
                        to ? { label: 'إلى', value: A.date(to) } : null,
                        dwFilters.status ? { label: 'الحالة', value: dwLabel({ status: dwFilters.status }).label } : null,
                        dwFilters.employeeId ? { label: 'الموظف', value: A.employeeName(dwFilters.employeeId) } : null,
                        dwFilters.search ? { label: 'بحث', value: dwFilters.search } : null
                    ].filter(Boolean),
                    columns: [
                        { label: 'التاريخ', render: w => A.date(w.workDate) },
                        { label: 'الموظف', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                        { label: 'العمل', render: w => h(w.title) },
                        { label: 'مسند من', render: w => h(w.assignedBy || '') },
                        { label: 'الاستحقاق', render: w => `${A.date(w.dueDate)} ${h(w.dueTime || '')}` },
                        { label: 'الإنجاز', render: w => A.numFmt(w.progress) + '%' },
                        { label: 'الحالة', render: w => h(dwLabel(w).label) },
                        { label: 'ملاحظة المدير', render: w => h(w.managerNote || '') }
                    ],
                    rows, landscape: true
                });
                A.bindActions({
                    dwView: id => A.dailyWorkModal(rows.find(w => w.id === id) || {}, renderDailyWorks),
                    dwEdit: id => dwForm(rows.find(w => w.id === id)),
                    dwDel: async id => {
                        if (!(await A.confirm({ title: 'حذف عمل يومي', message: 'هل تريد حذف هذا العمل اليومي نهائيًا؟', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/daily-works/' + id); A.toast('تم حذف العمل اليومي'); await A.refresh(); }
                        catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            // ── الأعمال اليومية: ترميز ← إسناد ← تنفيذ ← متابعة ← تقارير ──
            const dwState = { tab: dwCanManage() ? 'follow' : 'inbox', day: A.today(), missing: false, extraTab: dwCanManage() ? 'sent' : 'received', extraFilters: { search: '', employeeId: '', branchId: '', status: '' } };
            const dwDay = () => dwState.day || A.today();
            const dwHost = () => document.getElementById('dwPane') || pane;
            const dwTabs = () => {
                if (!dwCanManage()) {
                    return [{ label: '', items: [{ id: 'inbox', label: 'إضافة العمل اليومي' }, { id: 'extra', label: 'المهام الإضافية' }, { id: 'archive', label: 'أرشيف أعمالي' }] }];
                }
                return [
                    { label: 'الإعدادات', items: [{ id: 'types', label: 'ترميز الأعمال اليومية' }, { id: 'assign', label: 'إسناد الأعمال للموظفين' }] },
                    { label: 'الحركة', items: [{ id: 'inbox', label: 'إضافة العمل اليومي' }, { id: 'extra', label: 'المهام الإضافية' }] },
                    { label: 'التقارير', items: [{ id: 'follow', label: 'متابعة الأعمال اليومية' }, { id: 'reports', label: 'التقارير التفصيلية والإجمالية' }, { id: 'archive', label: 'أرشيف الأعمال اليومية' }] }
                ];
            };

            const renderDailyReports = () => {
                const host = dwHost();
                host.innerHTML = `
                    <div class="grid grid-2" style="gap:12px">
                        <div class="card" style="padding:14px">
                            <div class="section-title">التقرير التفصيلي بالأعمال اليومية</div>
                            <div class="small muted">يعرض كل عمل يومي مع وقت البداية والنهاية وحالة التنفيذ وملاحظة الموظف وتعقيب الإدارة والرد والتقييم والمستخدم وتاريخ الإضافة.</div>
                            <div class="row mt" style="gap:8px"><button class="btn btn-primary" id="dwRepDetail">${A.icon('chart')} عرض التقرير التفصيلي</button></div>
                        </div>
                        <div class="card" style="padding:14px">
                            <div class="section-title">التقرير الإجمالي بالأعمال اليومية</div>
                            <div class="small muted">يعرض إجمالي كل عمل لكل موظف خلال الفترة، مع عدد التكاليف ورموزها والمنفذ وغير المنفذ ونسبة الإنجاز.</div>
                            <div class="row mt" style="gap:8px"><button class="btn btn-primary" id="dwRepTotal">${A.icon('chart')} عرض التقرير الإجمالي</button></div>
                        </div>
                    </div>
                    <div class="alert mt">${A.icon('file')}<div>يُفتح التقريران في شاشة التقارير باسم «تقرير الأعمال اليومية» و«التقرير الإجمالي بالمهام»، مع فلترة الموظف والإدارة والعمل والفترة.</div></div>`;
                document.getElementById('dwRepDetail').onclick = () => A.navigate('/reports?report=daily_works');
                document.getElementById('dwRepTotal').onclick = () => A.navigate('/reports?report=daily_works_aggregate');
            };

            const dwDayPicker = extra => `<input type="date" id="dwDay" value="${h(dwDay())}">${extra || ''}`;
            const bindDayPicker = rerender => {
                const el = document.getElementById('dwDay');
                if (el) el.onchange = () => { dwState.day = el.value || A.today(); rerender(); };
            };

            const renderInbox = async () => {
                const host = dwHost();
                host.innerHTML = '<div class="small muted">جارٍ تحميل المهام...</div>';
                let res;
                try { res = await A.get('/daily-works/inbox?date=' + dwDay()); }
                catch (err) { host.innerHTML = `<div class="alert">${h(err.message)}</div>`; return; }
                const rows = res.data || [];
                const punch = res.punch || {};
                const sent = rows.filter(w => w.submittedAt).length;
                host.innerHTML = `
                    <div class="grid grid-4" style="margin-bottom:16px">
                        <div class="kpi"><div class="kpi-top"><span>مهام اليوم</span>${A.icon('list')}</div><div class="kpi-value">${A.numFmt(rows.length)}</div><div class="kpi-sub">${A.date(dwDay())}</div></div>
                        <div class="kpi info"><div class="kpi-top"><span>أُرسلت</span>${A.icon('checkCircle')}</div><div class="kpi-value">${A.numFmt(sent)}</div><div class="kpi-sub">سجّلها الموظف</div></div>
                        <div class="kpi warn"><div class="kpi-top"><span>لم تُرسل</span>${A.icon('clock')}</div><div class="kpi-value">${A.numFmt(rows.length - sent)}</div><div class="kpi-sub">تحتاج تنفيذًا اليوم</div></div>
                        <div class="kpi ${punch.punched ? '' : 'warn'}"><div class="kpi-top"><span>بصمة اليوم</span>${A.icon('fingerprint')}</div><div class="kpi-value">${punch.punched ? 'بصم' : 'لا'}</div><div class="kpi-sub">${h(punch.checkIn || 'التعهد يعتمد على البصمة')}</div></div>
                    </div>
                    <div class="toolbar" style="padding:0 0 14px;border:0;flex-wrap:wrap">
                        ${dwDayPicker()}
                        <span class="small muted">المهام تظهر تلقائيًا من جدول الإسناد في يوم تنفيذها</span>
                        <span class="grow"></span>
                        <button class="btn" id="dwPrint">${A.icon('print')} طباعة</button>
                        ${dwCanManage() ? `<button class="btn" id="dwAddExtra">${A.icon('plus')} إرسال مهمة إضافية</button>` : ''}
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                            { key: 'no', label: 'رقم القيد', render: w => h(w.no || '—') },
                            { key: 'title', label: 'المهمة', render: w => `<div><strong>${h(w.title)}</strong> ${dwSourceBadge(w)}<div class="small muted">${h(w.taskCode || '')}${w.description ? ' • ' + h(String(w.description).slice(0, 60)) : ''}</div></div>` },
                            { key: 'employeeId', label: 'الموظف', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                            { key: 'startTime', label: 'البداية', render: w => h(dwTime(w.startTime)) },
                            { key: 'endTime', label: 'النهاية', render: w => h(dwTime(w.endTime)) },
                            { key: 'result', label: 'النتيجة', render: w => w.result ? A.badge(w.result === 'done' ? 'success' : 'danger', w.result === 'done' ? 'تمت' : 'لم تتم') : '—' },
                            { key: 'pledge', label: 'التعهد', render: w => w.pledge ? A.badge('success', 'مؤكد') : A.badge('', 'غير مؤكد') },
                            { key: 'status', label: 'الحالة', render: w => A.badge(dwLabel(w).badge, dwLabel(w).label) }
                        ],
                        rows,
                        actions: w => [
                            { title: 'تنفيذ ومتابعة', icon: 'eye', action: 'dwOpen' },
                            ...(dwCanManage() ? [{ title: 'تعديل', icon: 'edit', action: 'dwEdit' }] : [])
                        ],
                        empty: 'لا توجد مهام مسندة في هذا اليوم'
                    })}`;
                bindDayPicker(renderInbox);
                const addBtn = document.getElementById('dwAddExtra');
                if (addBtn) addBtn.onclick = () => dwForm(null, { source: 'additional' });
                document.getElementById('dwPrint').onclick = () => A.printTable({
                    title: 'الأعمال اليومية — ' + A.date(dwDay()), subtitle: `${rows.length} مهمة`,
                    columns: [
                        { label: 'رمز التكليف', render: w => h(w.assignmentNo || '') },
                        { label: 'رقم القيد', render: w => h(w.no || '') },
                        { label: 'الموظف', render: w => h(w.employeeName || '') },
                        { label: 'المهمة', render: w => h(w.title) },
                        { label: 'المصدر', render: w => h(dwSource(w).label) },
                        { label: 'البداية', render: w => h(dwTime(w.startTime)) },
                        { label: 'النهاية', render: w => h(dwTime(w.endTime)) },
                        { label: 'النتيجة', render: w => w.result === 'done' ? 'تمت' : w.result === 'not_done' ? 'لم تتم' : '' },
                        { label: 'التعهد', render: w => w.pledge ? 'مؤكد' : 'غير مؤكد' },
                        { label: 'ملاحظة الموظف', render: w => h(w.employeeNote || '') },
                        { label: 'تعقيب الإدارة', render: w => h(w.managerNote || '') }
                    ],
                    rows, landscape: true
                });
                A.bindActions({
                    dwOpen: id => A.dailyWorkModal(rows.find(w => w.id === id) || {}, renderInbox),
                    dwEdit: id => dwForm(rows.find(w => w.id === id))
                });
            };

            const renderFollow = async () => {
                const host = dwHost();
                host.innerHTML = '<div class="small muted">جارٍ تحميل المتابعة...</div>';
                let res;
                try { res = await A.get(`/daily-works/follow-up?date=${dwDay()}${dwState.missing ? '&missing=1' : ''}`); }
                catch (err) { host.innerHTML = `<div class="alert">${h(err.message)}</div>`; return; }
                const rows = res.data || [];
                const counts = res.counts || {};
                host.innerHTML = `
                    <div class="grid grid-4" style="margin-bottom:16px">
                        <div class="kpi"><div class="kpi-top"><span>مسند لهم مهام</span>${A.icon('users')}</div><div class="kpi-value">${A.numFmt(counts.employees || 0)}</div><div class="kpi-sub">${A.date(dwDay())}</div></div>
                        <div class="kpi info"><div class="kpi-top"><span>تم الإرسال</span>${A.icon('checkCircle')}</div><div class="kpi-value">${A.numFmt(counts.sent || 0)}</div><div class="kpi-sub">أكملوا مهام اليوم</div></div>
                        <div class="kpi warn"><div class="kpi-top"><span>لم يرسلوا</span>${A.icon('alert')}</div><div class="kpi-value">${A.numFmt(counts.missing || 0)}</div><div class="kpi-sub">تحتاج محاسبة اليوم</div></div>
                        <div class="kpi"><div class="kpi-top"><span>بصموا اليوم</span>${A.icon('fingerprint')}</div><div class="kpi-value">${A.numFmt(counts.punched || 0)}</div><div class="kpi-sub">من إجمالي الموظفين</div></div>
                    </div>
                    <div class="toolbar" style="padding:0 0 14px;border:0;flex-wrap:wrap">
                        ${dwDayPicker()}
                        <button class="btn ${dwState.missing ? 'btn-primary' : ''}" id="dwMissing">${A.icon('alert')} عرض من لم يرسل فقط</button>
                        <span class="grow"></span>
                        <button class="btn" id="dwAddExtra">${A.icon('plus')} إرسال مهمة إضافية</button>
                        <button class="btn" id="dwPrint">${A.icon('print')} طباعة</button>
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'employeeName', label: 'الموظف', render: r => `<div><strong>${h(r.employeeName)}</strong><div class="small muted">${h(r.employeeNumber || '')}</div></div>` },
                            { key: 'total', label: 'المهام', render: r => A.numFmt(r.total) },
                            { key: 'sent', label: 'أرسل', render: r => A.numFmt(r.sent) },
                            { key: 'notSent', label: 'لم يرسل', render: r => r.notSent ? `<span class="text-danger"><strong>${A.numFmt(r.notSent)}</strong></span>` : '0' },
                            { key: 'done', label: 'تمت', render: r => A.numFmt(r.done) },
                            { key: 'punched', label: 'البصمة', render: r => r.punched ? A.badge('success', 'بصم ' + h(dwTime(r.checkIn))) : A.badge('danger', 'لا توجد بصمة') },
                            { key: 'lastSubmit', label: 'آخر إرسال', render: r => h(r.lastSubmit ? A.dateTime(r.lastSubmit) : '—') },
                            { key: 'status', label: 'الحالة', render: r => r.status === 'sent' ? A.badge('success', 'تم الإرسال') : A.badge('danger', 'لم يرسل') }
                        ],
                        rows,
                        actions: r => [{ title: 'مراجعة المهام والتعقيب', icon: 'eye', action: 'dwReview' }],
                        empty: dwState.missing ? 'كل الموظفين أرسلوا مهام اليوم' : 'لا توجد مهام مسندة اليوم'
                    })}`;
                bindDayPicker(renderFollow);
                document.getElementById('dwMissing').onclick = () => { dwState.missing = !dwState.missing; renderFollow(); };
                document.getElementById('dwAddExtra').onclick = () => dwForm(null, { source: 'additional' });
                document.getElementById('dwPrint').onclick = () => A.printTable({
                    title: 'متابعة الأعمال اليومية — ' + A.date(dwDay()), subtitle: `${rows.length} موظف`,
                    filters: dwState.missing ? [{ label: 'الفلتر', value: 'من لم يرسل فقط' }] : [],
                    columns: [
                        { label: 'الموظف', render: r => h(r.employeeName) },
                        { label: 'المهام', render: r => A.numFmt(r.total) },
                        { label: 'أرسل', render: r => A.numFmt(r.sent) },
                        { label: 'لم يرسل', render: r => A.numFmt(r.notSent) },
                        { label: 'البصمة', render: r => r.punched ? 'بصم' : 'لا' },
                        { label: 'آخر إرسال', render: r => r.lastSubmit ? A.dateTime(r.lastSubmit) : '' },
                        { label: 'الحالة', render: r => r.status === 'sent' ? 'تم الإرسال' : 'لم يرسل' }
                    ],
                    rows, landscape: true
                });
                A.bindActions({ dwReview: id => dwDayModal(rows.find(r => r.employeeId === id) || {}) });
            };

            const dwDayModal = row => {
                const works = row.works || [];
                const modal = A.rawModal({
                    title: `أعمال ${row.employeeName} — ${A.date(dwDay())}`,
                    size: 'lg',
                    body: `<div class="grid grid-2" style="gap:12px">
                            <div class="stat-line"><span>عدد المهام</span><strong>${A.numFmt(works.length)}</strong></div>
                            <div class="stat-line"><span>الإرسال</span><strong>${row.status === 'sent' ? 'تم الإرسال' : 'لم يرسل'}</strong></div>
                            <div class="stat-line"><span>البصمة</span><strong>${row.punched ? 'بصم ' + h(dwTime(row.checkIn)) : 'لا توجد بصمة'}</strong></div>
                            <div class="stat-line"><span>آخر إرسال</span><strong>${row.lastSubmit ? A.dateTime(row.lastSubmit) : '—'}</strong></div>
                        </div>
                        ${A.table({
                            columns: [
                                { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                                { key: 'title', label: 'المهمة', render: w => `<div><strong>${h(w.title)}</strong> ${dwSourceBadge(w)}</div>` },
                                { key: 'result', label: 'النتيجة', render: w => w.result ? (w.result === 'done' ? A.badge('success', 'تمت') : A.badge('danger', 'لم تتم')) : '—' },
                                { key: 'endTime', label: 'وقت النهاية', render: w => h(dwTime(w.endTime)) },
                                { key: 'managerNote', label: 'تعقيب الإدارة', render: w => h(w.managerNote || '—') },
                                { key: 'reply', label: 'رد الموظف', render: w => h(w.reply || '—') }
                            ],
                            rows: works
                        })}
                        <div class="small muted mt">افتح المهمة لإضافة تعقيب الإدارة وقراءة رد الموظف.</div>`,
                    footer: '<button class="btn" data-close>إغلاق</button>'
                });
                modal.querySelectorAll('tbody tr').forEach((tr, idx) => {
                    const work = works[idx];
                    if (!work) return;
                    tr.style.cursor = 'pointer';
                    tr.onclick = () => { modal.close(); A.dailyWorkModal(work, renderFollow); };
                });
            };

            const renderExtra = () => {
                const host = dwHost();
                const isManager = dwCanManage();
                const all = (A.state.data.dailyWorks || []).filter(w => w.source === 'additional');
                const dt = v => (v ? A.dateTime(v) : '—');
                const ef = dwState.extraFilters || (dwState.extraFilters = { search: '', employeeId: '', branchId: '', status: '' });
                const tabs = isManager
                    ? [['sent', 'المهام المرسلة'], ['received', 'المهام المستقبلة'], ['accepted', 'المهام المقبولة']]
                    : [['received', 'المهام المستقبلة'], ['accepted', 'المهام المقبولة']];
                if (!tabs.some(t => t[0] === dwState.extraTab)) dwState.extraTab = tabs[0][0];
                const tab = dwState.extraTab;
                const matches = w => {
                    if (ef.employeeId && w.employeeId !== ef.employeeId) return false;
                    if (ef.branchId && w.branchId !== ef.branchId) return false;
                    if (ef.status && (w.status || 'assigned') !== ef.status) return false;
                    if (ef.search) {
                        const q = ef.search.toLowerCase();
                        if (!`${w.title || ''} ${w.employeeName || ''} ${w.assignmentNo || ''} ${w.assignedBy || ''}`.toLowerCase().includes(q)) return false;
                    }
                    return true;
                };
                const sortBy = key => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''));
                const sentRows = all.filter(matches).sort(sortBy('sentAt'));
                const receivedRows = all.filter(w => !w.archived && (isManager || dwIsMine(w))).filter(matches).sort(sortBy('workDate'));
                const acceptedRows = all.filter(w => !w.archived && w.acceptedAt && (isManager || dwIsMine(w))).filter(matches).sort(sortBy('acceptedAt'));
                const rows = tab === 'accepted' ? acceptedRows : tab === 'received' ? receivedRows : sentRows;

                const sentTable = A.table({
                    columns: [
                        { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                        { key: 'no', label: 'رقم المهمة', render: w => h(w.no || '—') },
                        { key: 'title', label: 'المهمة', render: w => `<div><strong>${h(w.title)}</strong><div class="small muted">${h(w.description ? String(w.description).slice(0, 60) : '')}</div></div>` },
                        { key: 'employeeName', label: 'الموظف المستقبل', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                        { key: 'sentAt', label: 'تاريخ الإرسال', render: w => dt(w.sentAt || w.createdAt) },
                        { key: 'receivedAt', label: 'تاريخ الاستلام', render: w => dt(w.receivedAt) },
                        { key: 'workDate', label: 'تاريخ التنفيذ', render: w => A.date(w.workDate) },
                        { key: 'status', label: 'حالة المهمة', render: w => A.badge(dwLabel(w).badge, dwLabel(w).label) },
                        { key: 'updatedAt', label: 'حالة التعديل', render: w => w.updatedAt ? `<span class="small muted">معدلة ${A.dateTime(w.updatedAt)}</span>` : A.badge('', 'بدون تعديل') },
                        { key: 'branchId', label: 'رقم الفرع', render: w => h(w.branchId || '—') },
                        { key: 'assignedBy', label: 'المستخدم', render: w => h(w.assignedBy || '—') },
                        { key: 'archived', label: 'الأرشفة', render: w => w.archived ? A.badge('', 'مؤرشف') : A.badge('success', 'غير مؤرشف') }
                    ],
                    rows: sentRows,
                    actions: w => [
                        { title: 'فتح', icon: 'eye', action: 'dwOpen' },
                        ...(isManager ? [{ title: 'تعديل', icon: 'edit', action: 'dwEdit' }] : [])
                    ],
                    empty: 'لا توجد مهام إضافية مرسلة'
                });

                const receivedTable = A.table({
                    columns: [
                        { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                        { key: 'title', label: 'المهمة', render: w => `<div><strong>${h(w.title)}</strong><div class="small muted">${h(w.description ? String(w.description).slice(0, 60) : '')}</div></div>` },
                        { key: 'employeeName', label: 'الموظف المستقبل', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                        { key: 'assignedBy', label: 'جهة الإرسال', render: w => h(w.sentBy || w.assignedBy || '—') },
                        { key: 'sentAt', label: 'تاريخ الإرسال', render: w => dt(w.sentAt || w.createdAt) },
                        { key: 'receivedAt', label: 'تاريخ الاستلام', render: w => dt(w.receivedAt) },
                        { key: 'workDate', label: 'موعد التنفيذ', render: w => `${A.date(w.workDate)} ${h(w.dueTime || '')}` },
                        { key: 'status', label: 'الحالة', render: w => A.badge(dwLabel(w).badge, dwLabel(w).label) }
                    ],
                    rows: receivedRows,
                    actions: w => [
                        { title: 'فتح', icon: 'eye', action: 'dwOpen' },
                        ...(dwIsMine(w) && !w.acceptedAt ? [{ title: 'استلام وقبول', icon: 'check', action: 'dwAccept' }] : [])
                    ],
                    empty: 'لا توجد مهام إضافية مستقبلة'
                });

                const acceptedTable = A.table({
                    columns: [
                        { key: 'assignmentNo', label: 'رمز التكليف', render: w => h(w.assignmentNo || '—') },
                        { key: 'employeeNumber', label: 'رقم الموظف', render: w => h(w.employeeNumber || '—') },
                        { key: 'employeeName', label: 'اسم الموظف المستقبل', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                        { key: 'acceptedAt', label: 'التاريخ', render: w => dt(w.acceptedAt) },
                        { key: 'title', label: 'المهمة', render: w => h(w.title) },
                        { key: 'updatedBy', label: 'المستخدم الذي عدّل', render: w => h(w.updatedBy || w.acceptedBy || '—') },
                        { key: 'updatedAt', label: 'تاريخ التعديل', render: w => dt(w.updatedAt) }
                    ],
                    rows: acceptedRows,
                    actions: w => [{ title: 'فتح', icon: 'eye', action: 'dwOpen' }],
                    empty: 'لا توجد مهام مقبولة'
                });

                host.innerHTML = `
                    <div class="alert" style="margin-bottom:12px">${A.icon('alert')}<div>المهام الإضافية ترسلها الإدارة إلى جانب الأعمال اليومية. الموظف ملزم باستلامها وتنفيذها والتعهد عليها، وتظهر في شاشة «إضافة العمل اليومي» مع تمييز مصدرها.</div></div>
                    <div class="row" style="gap:6px;margin-bottom:12px">
                        ${tabs.map(([k, l]) => `<button class="btn btn-sm ${tab === k ? 'btn-primary' : ''}" data-etab="${k}">${h(l)}</button>`).join('')}
                        <span class="grow"></span>
                        ${isManager ? `<button class="btn btn-primary" id="dwAddExtra">${A.icon('plus')} إرسال مهمة إضافية</button>` : ''}
                    </div>
                    <div class="toolbar" style="padding:0 0 12px;border:0;flex-wrap:wrap">
                        <input class="search" id="exSearch" placeholder="بحث برمز التكليف أو المهمة أو الموظف" value="${h(ef.search)}">
                        <select id="exEmployee"><option value="">كل الموظفين</option>${A.options.employees().map(o => `<option value="${h(o.value)}" ${ef.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <select id="exBranch"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${ef.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <select id="exStatus"><option value="">كل الحالات</option>${Object.keys(DW_STATUS).map(k => `<option value="${k}" ${ef.status === k ? 'selected' : ''}>${h(DW_STATUS[k].label)}</option>`).join('')}</select>
                        <span class="grow"></span>
                        <button class="btn" id="exPrint">${A.icon('print')} طباعة</button>
                    </div>
                    ${tab === 'sent' ? sentTable : tab === 'received' ? receivedTable : acceptedTable}`;
                document.querySelectorAll('[data-etab]').forEach(btn => btn.onclick = () => { dwState.extraTab = btn.dataset.etab; renderExtra(); });
                const addBtn = document.getElementById('dwAddExtra');
                if (addBtn) addBtn.onclick = () => dwForm(null, { source: 'additional' });
                const applyEx = () => {
                    ef.search = document.getElementById('exSearch').value;
                    ef.employeeId = document.getElementById('exEmployee').value;
                    ef.branchId = document.getElementById('exBranch').value;
                    ef.status = document.getElementById('exStatus').value;
                    renderExtra();
                };
                document.getElementById('exSearch').oninput = () => { clearTimeout(view._ex); view._ex = setTimeout(applyEx, 250); };
                ['exEmployee', 'exBranch', 'exStatus'].forEach(id => { document.getElementById(id).onchange = applyEx; });
                document.getElementById('exPrint').onclick = () => A.printTable({
                    title: `المهام الإضافية — ${(tabs.find(t => t[0] === tab) || [])[1] || ''}`,
                    subtitle: `${rows.length} مهمة`,
                    filters: [
                        ef.search ? { label: 'بحث', value: ef.search } : null,
                        ef.employeeId ? { label: 'الموظف', value: A.employeeName(ef.employeeId) } : null,
                        ef.branchId ? { label: 'الفرع', value: A.branchName(ef.branchId) } : null,
                        ef.status ? { label: 'الحالة', value: dwLabel({ status: ef.status }).label } : null
                    ].filter(Boolean),
                    columns: [
                        { label: 'رمز التكليف', render: w => h(w.assignmentNo || '') },
                        { label: 'المهمة', render: w => h(w.title) },
                        { label: 'الموظف', render: w => h(w.employeeName || A.employeeName(w.employeeId)) },
                        { label: 'تاريخ الإرسال', render: w => dt(w.sentAt || w.createdAt) },
                        { label: 'تاريخ الاستلام', render: w => dt(w.receivedAt) },
                        { label: 'تاريخ القبول', render: w => dt(w.acceptedAt) },
                        { label: 'تاريخ التنفيذ', render: w => A.date(w.workDate) },
                        { label: 'الحالة', render: w => h(dwLabel(w).label) }
                    ],
                    rows, landscape: true
                });
                A.bindActions({
                    dwOpen: id => A.dailyWorkModal(rows.find(w => w.id === id) || {}, renderExtra),
                    dwEdit: id => dwForm(rows.find(w => w.id === id)),
                    dwAccept: async id => {
                        try { await A.post(`/daily-works/${id}/accept`, {}); A.toast('تم استلام المهمة وقبوله'); await A.refresh(); renderExtra(); }
                        catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderTypes = () => {
                const host = dwHost();
                const rows = (A.state.data.taskTypes || []).slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
                host.innerHTML = `
                    <div class="alert" style="margin-bottom:12px">${A.icon('file')}<div>ترميز الأعمال اليومية هو أساس الوحدة: يعرّف كل أعمال الشركة ويربطها بالمسمى الوظيفي، ويأخذ رمز التكليف نفسه. لا يُسند عمل خارج هذه القائمة إلا بتوجيه مكتوب من الإدارة.</div></div>
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <span class="grow"></span>
                        <button class="btn btn-primary" id="dwTypeAdd">${A.icon('plus')} ترميز عمل يومي</button>
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'code', label: 'رمز التكليف' },
                            { key: 'name', label: 'اسم العمل اليومي', render: t => `<div><strong>${h(t.name)}</strong><div class="small muted">${h(t.description ? String(t.description).slice(0, 70) : '')}</div></div>` },
                            { key: 'jobTitle', label: 'المسمى الوظيفي', render: t => h(t.jobTitle || '—') },
                            { key: 'defaultStartTime', label: 'التوقيت', render: t => `${h(dwTime(t.defaultStartTime))} — ${h(dwTime(t.defaultEndTime))}` },
                            { key: 'active', label: 'سارية', render: t => t.active === false ? A.badge('danger', 'موقوفة') : A.badge('success', 'سارية') }
                        ],
                        rows,
                        actions: t => [
                            { title: 'تعديل', icon: 'edit', action: 'ttEdit' },
                            ...(A.can('tasks', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'ttDel', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لم تُرمز أي أعمال يومية بعد — ابدأ بترميز أعمال الشركة'
                    })}`;
                document.getElementById('dwTypeAdd').onclick = () => dwTypeForm(null);
                A.bindActions({
                    ttEdit: id => dwTypeForm(rows.find(t => t.id === id)),
                    ttDel: async id => {
                        if (!(await A.confirm({ title: 'حذف مهمة مرمزة', message: 'هل تريد حذف هذه المهمة من الترميز؟', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/task-types/' + id); A.toast('تم حذف المهمة'); await A.refresh(); renderTypes(); }
                        catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderAssign = () => {
                const host = dwHost();
                const rows = (A.state.data.taskAssignments || []).slice().sort((a, b) => String(b.fromDate || '').localeCompare(String(a.fromDate || '')));
                host.innerHTML = `
                    <div class="alert" style="margin-bottom:12px">${A.icon('clock')}<div>اختر الموظف وواحدًا أو أكثر من الأعمال اليومية المرمزة وحدد فترة التنفيذ وأوقاتها. تُنشأ الأعمال تلقائيًا في شاشة «إضافة العمل اليومي» في يومها، وتأخذ رمز التكليف نفسه.</div></div>
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <span class="small muted">${A.numFmt(rows.length)} إسناد</span>
                        <span class="grow"></span>
                        <button class="btn btn-primary" id="dwAssignAdd">${A.icon('plus')} إسناد الأعمال اليومية</button>
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'assignmentNo', label: 'رمز التكليف', render: r => h(r.assignmentNo || '—') },
                            { key: 'employeeName', label: 'الموظف', render: r => `<div><strong>${h(r.employeeName)}</strong><div class="small muted">${h(r.employeeNumber || '')}</div></div>` },
                            { key: 'taskName', label: 'العمل اليومي', render: r => `<div>${h(r.taskName)}<div class="small muted">${h(r.taskCode || '')}</div></div>` },
                            { key: 'fromDate', label: 'من — إلى', render: r => `${A.date(r.fromDate)} — ${A.date(r.toDate)}` },
                            { key: 'startTime', label: 'التوقيت', render: r => `${h(dwTime(r.startTime))} — ${h(dwTime(r.endTime))}` },
                            { key: 'weekdays', label: 'الأيام', render: r => (r.weekdays || []).length ? (r.weekdays || []).map(d => (DW_WEEKDAYS.find(x => x[0] === String(d)) || [])[1] || d).join('، ') : 'كل الأيام' },
                            { key: 'active', label: 'ساري', render: r => r.active === false ? A.badge('danger', 'موقوف') : A.badge('success', 'ساري') }
                        ],
                        rows,
                        actions: r => [
                            { title: 'تعديل', icon: 'edit', action: 'taEdit' },
                            ...(A.can('tasks', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'taDel', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لا توجد إسنادات — ابدأ بإسناد الأعمال اليومية للموظفين'
                    })}`;
                                        document.getElementById('dwAssignAdd').onclick = () => dwAssignForm(null);
                A.bindActions({
                    taEdit: id => dwAssignForm(rows.find(r => r.id === id)),
                    taDel: async id => {
                        if (!(await A.confirm({ title: 'حذف الإسناد', message: 'حذف الإسناد يوقف إنشاء المهام القادمة. هل تريد المتابعة؟', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/task-assignments/' + id); A.toast('تم حذف الإسناد'); await A.refresh(); renderAssign(); }
                        catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderDaily = () => {
                const groups = dwTabs();
                const all = groups.reduce((acc, g) => acc.concat(g.items), []);
                if (!all.some(t => t.id === dwState.tab)) dwState.tab = all[0].id;
                const groupsHtml = groups.map(g => `<div class="row" style="gap:6px;align-items:center">
                    ${g.label ? `<span class="small muted" style="min-width:52px">${h(g.label)}</span>` : ''}
                    ${g.items.map(t => `<button class="btn btn-sm ${t.id === dwState.tab ? 'btn-primary' : ''}" data-dwtab="${t.id}">${h(t.label)}</button>`).join('')}
                </div>`).join('');
                pane.innerHTML = `<div class="row" style="gap:14px;flex-wrap:wrap;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border)">${groupsHtml}</div><div id="dwPane"></div>`;
                pane.querySelectorAll('[data-dwtab]').forEach(btn => btn.onclick = () => { dwState.tab = btn.dataset.dwtab; renderDaily(); });
                if (dwState.tab === 'inbox') renderInbox();
                else if (dwState.tab === 'follow') renderFollow();
                else if (dwState.tab === 'extra') renderExtra();
                else if (dwState.tab === 'assign') renderAssign();
                else if (dwState.tab === 'types') renderTypes();
                else if (dwState.tab === 'reports') renderDailyReports();
                else renderDailyWorks();
            };

            bindTabs(view, 'daily', id => {
                view.querySelectorAll('[data-tab]').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === id));
                if (id === 'requests') renderRequests();
                else if (id === 'daily') renderDaily();
                else renderTasks();
            });
        }
    });
})();
