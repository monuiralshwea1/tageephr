'use strict';

/* ═══════════════════════════════════════════════════════════════
   وحدات الموارد البشرية: لوحة المعلومات، الموظفون، المؤسسة،
   الحضور والبصمة، الإجازات
   ═══════════════════════════════════════════════════════════════ */

(function () {
    const A = window.App;
    const h = A.h;

    const kpiCard = ({ label, value, sub, icon, tone = '' }) => `
        <div class="kpi ${tone}">
            <div class="kpi-top"><span>${h(label)}</span>${A.icon(icon)}</div>
            <div class="kpi-value">${value}</div>
            ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
        </div>`;

    const emptyState = message => `<div class="empty">${A.icon('file')}<div>${h(message || 'لا توجد بيانات')}</div></div>`;

    const tabsBar = (tabs, active) => `<div class="tabs">${tabs.map(t => `<button class="tab ${t.id === active ? 'active' : ''}" data-tab="${t.id}">${h(t.label)}</button>`).join('')}</div>`;

    function bindTabs(container, tabs, active, onChange) {
        container.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {
            const id = btn.dataset.tab;
            container.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
            const pane = container.querySelector('[data-pane]');
            if (pane) pane.innerHTML = '';
            onChange(id);
        }));
    }

    const ROUTES = [];
    A.registerRoutes([
        { path: 'dashboard', module: 'dashboard', label: 'لوحة المعلومات', subtitle: 'نظرة عامة على أداء الموارد البشرية', icon: 'dashboard', group: 'الرئيسية', permission: 'dashboard' },
        { path: 'employees', module: 'employees', label: 'الموظفون', subtitle: 'إدارة ملفات الموظفين والعقود والمستندات', icon: 'users', group: 'الموارد البشرية', permission: 'employees' },
        { path: 'transfers', module: 'transfers', label: 'نقل الموظفين', subtitle: 'نقل الموظف بين الفروع ومزامنة رقم البصمة إلى الجهاز الجديد', icon: 'exchange', group: 'الموارد البشرية', permission: 'employees' },
        { path: 'promotions', module: 'promotions', label: 'الترقيات والزيادات', subtitle: 'ترقيات الموظفين وزيادات الرواتب والمسميات والرتب', icon: 'chart', group: 'الموارد البشرية', permission: 'employees' },
        { path: 'organization', module: 'organization', label: 'المؤسسة', subtitle: 'الفروع والأقسام والرتب وأوقات الدوام', icon: 'building', group: 'الموارد البشرية', permission: 'organization' },
        { path: 'attendance', module: 'attendance', label: 'الحضور والبصمة', subtitle: 'معالجة البصمات والتأخيرات والانصراف المبكر', icon: 'fingerprint', group: 'الوقت والحضور', permission: 'attendance' },
        { path: 'leaves', module: 'leaves', label: 'الإجازات', subtitle: 'الطلبات والأرصدة والاستحقاق وتحويل التأخير', icon: 'palmtree', group: 'الوقت والحضور', permission: 'leaves' }
    ]);

    // ═══════════════════════════════════════════════════════════
    // لوحة المعلومات
    // ═══════════════════════════════════════════════════════════
    A.registerModule('dashboard', {
        render: async view => {
            const [data, notif] = await Promise.all([A.get('/dashboard'), A.get('/notifications?unread=1').catch(() => ({ data: [] }))]);
            const k = data.kpi;
            const expiring = data.expiring || {};
            view.innerHTML = `
                <div class="grid grid-4">
                    ${kpiCard({ label: 'الموظفون النشطون', value: A.numFmt(k.headcount), sub: `${A.numFmt(k.presentToday)} حاضر اليوم`, icon: 'users' })}
                    ${kpiCard({ label: 'الحضور اليوم', value: A.numFmt(k.presentToday), sub: `${A.numFmt(k.lateToday)} متأخر • ${A.numFmt(k.onLeaveToday)} إجازة`, icon: 'checkCircle' })}
                    ${kpiCard({ label: 'الغياب اليوم', value: A.numFmt(k.absentToday), sub: `${A.numFmt(k.missingPunchToday)} بصمة ناقصة`, icon: 'alert', tone: 'danger' })}
                    ${kpiCard({ label: 'نسبة الالتزام الشهرية', value: A.numFmt(k.attendanceRate, 1) + '%', sub: `${A.numFmt(k.monthLateMinutes)} دقيقة تأخير`, icon: 'chart', tone: 'info' })}
                </div>
                <div class="grid grid-4 mt">
                    ${kpiCard({ label: 'رواتب الشهر الحالي', value: A.money(k.monthPayroll, false), sub: 'صافي الكشوف المسجلة', icon: 'wallet', tone: 'purple' })}
                    ${kpiCard({ label: 'طلبات إجازة معلقة', value: A.numFmt(k.pendingLeaves), sub: 'بحاجة إلى اعتماد', icon: 'palmtree', tone: 'warn' })}
                    ${kpiCard({ label: 'رصيد السلف المفتوحة', value: A.money(k.openAdvances, false), sub: 'إجمالي المتبقي', icon: 'credit' })}
                    ${kpiCard({ label: 'إجمالي رواتب السنة', value: A.money(k.payrollCostYtd, false), sub: 'حتى تاريخ اليوم', icon: 'money', tone: 'info' })}
                </div>

                <div class="split mt">
                    <div class="card">
                        <div class="card-head"><h3>حركة الحضور — آخر 14 يومًا</h3><span class="spacer"></span><span class="badge">${A.numFmt(k.monthOvertimeMinutes)} دقيقة إضافي هذا الشهر</span></div>
                        <div class="card-pad">${A.barChart(data.charts.attendance, [
                            { key: 'present', label: 'حاضر', color: '#0d9488' },
                            { key: 'leave', label: 'إجازة', color: '#0ea5e9' },
                            { key: 'absent', label: 'غائب', color: '#f43f5e' }
                        ])}</div>
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>إشعارات ذكية</h3><span class="spacer"></span><button class="btn btn-sm" id="dashScan">فحص</button></div>
                        <div class="card-pad" id="dashNotifs">
                            ${(notif.data || []).length ? notif.data.slice(0, 6).map(n => `
                                <div class="notif-item" style="padding:9px 0;border-color:var(--line-soft)">
                                    <div class="notif-icon ${h(n.severity || 'info')}">${A.icon(n.severity === 'danger' ? 'alert' : n.severity === 'warning' ? 'clock' : 'bell')}</div>
                                    <div><strong>${h(n.title)}</strong><p>${h(n.message)}</p></div>
                                </div>`).join('') : emptyState('لا توجد إشعارات جديدة')}
                            <button class="btn btn-sm w-full mt" id="dashAllNotifs">عرض كل الإشعارات</button>
                        </div>
                    </div>
                </div>

                <div class="split mt">
                    <div class="card">
                        <div class="card-head"><h3>حضور اليوم</h3><span class="spacer"></span><button class="btn btn-sm" id="dashAttendance">الانتقال للحضور</button></div>
                        ${A.table({
                            columns: [
                                { key: 'employeeName', label: 'الموظف', render: r => `<div class="employee-cell"><div class="avatar">${h(A.initials(r.employeeName))}</div><div><strong>${h(r.employeeName)}</strong><small>${h(A.deptName(r.departmentId))}</small></div></div>` },
                                { key: 'checkIn', label: 'الحضور', render: r => r.checkIn || '—' },
                                { key: 'checkOut', label: 'الانصراف', render: r => r.checkOut || '—' },
                                { key: 'lateMinutes', label: 'التأخير', align: 'left', render: r => r.lateMinutes ? `<span class="badge warning">${r.lateMinutes} د</span>` : '—' },
                                { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                            ],
                            rows: data.today || [],
                            empty: 'لم تُسجل بصمات اليوم بعد'
                        })}
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>تنبيهات المستندات والعقود</h3></div>
                        <div class="card-pad">
                            <div class="stat-line"><span>عقود تنتهي خلال 60 يومًا</span><strong>${A.numFmt(expiring.contracts)}</strong></div>
                            <div class="stat-line"><span>مستندات تنتهي قريبًا</span><strong>${A.numFmt(expiring.documents)}</strong></div>
                            <div class="stat-line"><span>فترة رواتب مفتوحة</span><strong>${data.openPeriod ? h(data.openPeriod.name) : 'لا توجد'}</strong></div>
                            <div class="stat-line"><span>إجمالي الرواتب السنة</span><strong>${A.money(k.payrollCostYtd)}</strong></div>
                            <div class="mt"></div>
                            <h4 class="section-title">توزيع الموظفين على الأقسام</h4>
                            ${A.hBars(data.charts.departments)}
                        </div>
                    </div>
                </div>

                <div class="split mt">
                    <div class="card">
                        <div class="card-head"><h3>اتجاه صافي الرواتب</h3></div>
                        <div class="card-pad">${A.lineChart(data.charts.payroll.map(p => ({ label: p.label, value: p.total })))}</div>
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>استخدام الإجازات (أيام معتمدة)</h3></div>
                        <div class="card-pad">${A.hBars(data.charts.leaves, '#0ea5e9')}</div>
                    </div>
                </div>`;

            document.getElementById('dashScan').onclick = async () => {
                await A.post('/notifications/scan');
                A.toast('تم فحص الإشعارات');
                A.route();
            };
            document.getElementById('dashAllNotifs').onclick = () => A.navigate('/notifications');
            document.getElementById('dashAttendance').onclick = () => A.navigate('/attendance');
        }
    });

    // ═══════════════════════════════════════════════════════════
    // الموظفون
    // ═══════════════════════════════════════════════════════════

    const employeeFields = () => ([
        { type: 'section', label: 'البيانات الأساسية', icon: 'user' },
        // [إضافة 2026-12-28] صورة الموظف تُرفع من الجهاز أو رابط وتظهر في ملفه
        { key: 'photo', label: 'صورة الموظف', type: 'image', maxWidth: 480, help: 'ارفع صورة شخصية واضحة من ملفات الجهاز أو ألصق رابط الصورة — تظهر في ملف الموظف.' },
        { key: 'name', label: 'الاسم الكامل', required: true },
        { key: 'nameEn', label: 'الاسم بالإنجليزية' },
        { key: 'employeeNumber', label: 'الرقم الوظيفي (رقم البصمة)', required: true, help: 'رقم يدوي فريد لا يتكرر، ويجب أن يطابق رقم الموظف في جهاز البصمة ليُربط حضوره تلقائيًا.' },
        { key: 'nationalId', label: 'رقم الهوية / الإقامة' },
        { key: 'idExpiryDate', label: 'انتهاء الهوية', type: 'date' },
        { key: 'dateOfBirth', label: 'تاريخ الميلاد', type: 'date' },
        { key: 'gender', label: 'الجنس', type: 'select', options: [{ value: '', label: '—' }, { value: 'male', label: 'ذكر' }, { value: 'female', label: 'أنثى' }] },
        { key: 'maritalStatus', label: 'الحالة الاجتماعية', type: 'select', options: [{ value: '', label: '—' }, { value: 'single', label: 'أعزب' }, { value: 'married', label: 'متزوج' }, { value: 'divorced', label: 'مطلق' }, { value: 'widowed', label: 'أرمل' }] },
        { key: 'nationality', label: 'الجنسية' },
        { key: 'phone', label: 'الهاتف' },
        { key: 'email', label: 'البريد الإلكتروني', type: 'email' },
        { key: 'address', label: 'العنوان', full: true },
        { type: 'section', label: 'البيانات الوظيفية', icon: 'briefcase' },
        { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), required: true },
        { key: 'departmentId', label: 'القسم', type: 'select', options: A.options.departments(), placeholder: '—' },
        { key: 'jobGradeId', label: 'الرتبة الوظيفية', type: 'select', options: A.options.grades(), placeholder: '—' },
        { key: 'jobTitle', label: 'المسمى الوظيفي' },
        { key: 'shiftId', label: 'الدوام', type: 'select', options: A.options.shifts(), placeholder: '—' },
        { key: 'managerId', label: 'المدير المباشر', type: 'select', options: A.options.employees(), placeholder: '—' },
        { key: 'joinDate', label: 'تاريخ التعيين', type: 'date', required: true },
        { key: 'status', label: 'الحالة', type: 'select', options: [{ value: 'active', label: 'نشط' }, { value: 'terminated', label: 'منتهي الخدمة' }] },
        { key: 'terminationDate', label: 'تاريخ نهاية الخدمة', type: 'date' },
        { key: 'contractType', label: 'نوع العقد', type: 'select', options: [{ value: 'permanent', label: 'دائم' }, { value: 'fixed', label: 'محدد المدة' }, { value: 'temporary', label: 'مؤقت' }] },
        { key: 'contractStartDate', label: 'بداية العقد', type: 'date' },
        { key: 'contractEndDate', label: 'نهاية العقد', type: 'date' },
        { type: 'section', label: 'الراتب والبيانات المالية', icon: 'wallet' },
        { key: 'baseSalary', label: 'الراتب الأساسي', type: 'number', step: '0.01', required: true },
        // [إضافة 2026-12-28] طريقة الاحتساب والأجور المحسوبة (إجمالي الراتب / اليومي / الساعة)
        { key: 'calculationBasis', label: 'طريقة الاحتساب', type: 'select', default: 'gross', options: [
            { value: 'gross', label: 'على إجمالي الراتب (الأساسي + البدلات)' },
            { value: 'base', label: 'على الراتب الأساسي فقط' }
        ], help: 'تحدد وعاء الأجر اليومي والساعة وخصومات الرواتب. البدلات النسبية تبقى تُحسب على الراتب الأساسي.' },
        { key: 'totalSalary', label: 'إجمالي الراتب (الأساسي + البدلات)', type: 'number', step: '0.01', readonly: true, skipSubmit: true, help: 'يُحسب تلقائيًا: الراتب الأساسي + البدلات الفعّالة للموظف.' },
        { key: 'dailyWage', label: 'الأجر اليومي', type: 'number', step: '0.01', readonly: true, skipSubmit: true, help: 'وعاء الأجر ÷ 30 أو ÷ أيام العمل الفعلية وفق إعدادات الرواتب.' },
        { key: 'hourlyWage', label: 'الأجر بالساعة', type: 'number', step: '0.01', readonly: true, skipSubmit: true, help: 'الأجر اليومي ÷ (دقائق العمل اليومية ÷ 60).' },
        { type: 'html', html: '<div class="full small muted" id="empWageHint" style="margin:-6px 0 12px"></div>' },
        { key: 'insuranceEligible', label: 'مشمول بالتأمينات الاجتماعية', type: 'checkbox', default: true },
        { key: 'insuranceNumber', label: 'رقم التأمين' },
        { key: 'gosiBase', label: 'الأجر الخاضع للتأمينات', type: 'number', step: '0.01', help: 'اتركه فارغًا لاستخدام الراتب الأساسي' },
        { key: 'bankName', label: 'البنك' },
        { key: 'bankAccount', label: 'رقم الآيبان / الحساب' },
        { key: 'payrollExcluded', label: 'استبعاد من مسير الرواتب', type: 'checkbox' },
        { type: 'section', label: 'إعدادات الإجازات', icon: 'palmtree' },
        { key: 'lateConversionLeaveTypeId', label: 'نوع الإجازة لتحويل ساعات التأخير', type: 'select', options: A.options.leaves(), placeholder: 'افتراضي النظام' },
        { key: 'leaveBalance', label: 'رصيد الإجازات الافتتاحي', type: 'number', step: '0.5', help: 'يستخدم عند ترحيل بيانات قديمة' },
        { type: 'section', label: 'بصمة الجوال', icon: 'fingerprint' },
        { key: 'mobileBiometricExempt', label: 'تعطيل إلزام بصمة الجوال لهذا الموظف', type: 'checkbox', help: 'حدّده إذا كان جواله لا يدعم بصمة الإصبع أو الوجه — تُقبل بصمته من الجوال بدون بصمة حيوية بدلًا من أن يُمنع من البصمة.' },
        { type: 'section', label: 'تأكيد الحضور والغياب', icon: 'clock' },
        { key: 'confirmPunchRequired', label: 'هل للموظف بصمة تأكيد؟', type: 'checkbox', default: true, help: 'عند التحديد يُلزم الموظف ببصمة التأكيد لكل فترة في دوامه، ويُخصم من حصتها عند نسيانها. وعند إلغائه لا يُطالب بها أبدًا ولا تُحتسب بصمته ناقصة بسببها.' },
        { key: 'attendanceConfirmMode', label: 'طريقة تأكيد الحضور', type: 'select', default: 'device', options: [
            { value: 'device', label: 'بصمة جهاز البصمة فقط (افتراضي)' },
            { value: 'both', label: 'بصمة الجهاز أو تأكيد من النظام/الجوال' },
            { value: 'self', label: 'تأكيد من النظام/الجوال فقط (بدون جهاز)' },
            { value: 'none', label: 'بدون تأكيد — حضور إداري لا يُحتسب غيابًا' }
        ], help: 'يُستخدم للموظفين الذين لا تتوفر لهم بصمة تأكيد. عند اختيار «بدون تأكيد» لا يُسجَّل غياب تلقائي عند انعدام البصمة، وعند «النظام/الجوال» تُسجل الحالة بصمة ناقصة قابلة للمعالجة بدل الغياب.' },
        { key: 'attendanceGraceMinutes', label: 'سماح إضافي للتأخير (دقيقة)', type: 'number', step: '1', help: 'يتجاوز سماح الفترة والدوام لهذا الموظف فقط — اتركه فارغًا لاستخدام سماح الدوام أو الإعداد العام.' },
        { key: 'notes', label: 'ملاحظات', type: 'textarea', full: true }
    ]);

    function employeeForm(employee) {
        // [إضافة 2026-12-28] جدول البدلات والخصومات في نهاية استمارة الموظف بنفس منطق واجهة
        // «بدلات وخصومات الموظفين»: نفس الحقول، ونفس مجموعتي employeeAllowances / employeeDeductions.
        const canViewAssign = A.can('compensation', 'view', 'assignments');
        const canAddAssign = A.can('compensation', 'add', 'assignments');
        const canEditAssign = A.can('compensation', 'edit', 'assignments');
        const canDeleteAssign = A.can('compensation', 'delete', 'assignments');
        const showAssignments = canViewAssign || canAddAssign;
        const PAYROLL_SPEC = A.payrollSettingsSpec();
        const globalPayroll = { ...(A.state.data.payrollSettings || {}) };
        const initialOverrides = (employee && employee.payrollOverrides && typeof employee.payrollOverrides === 'object' && !Array.isArray(employee.payrollOverrides))
            ? employee.payrollOverrides : {};
        const effectivePayroll = { ...globalPayroll, ...initialOverrides };
        const initialOverrideKeys = Object.keys(initialOverrides);
        const values = { status: 'active', joinDate: A.today(), insuranceEligible: true, contractType: 'permanent', calculationBasis: 'gross', ...employee };
        Object.assign(values, {
            totalSalary: employee && employee.totalSalary !== undefined ? employee.totalSalary : '',
            dailyWage: employee && employee.dailyWage !== undefined ? employee.dailyWage : '',
            hourlyWage: employee && employee.hourlyWage !== undefined ? employee.hourlyWage : ''
        });
        const fields = employeeFields();
        if (showAssignments) {
            fields.push({ type: 'section', label: 'البدلات والخصومات', icon: 'wallet' });
            fields.push({ type: 'html', html: '<div id="empAssignBox"></div>' });
        }
        // [إضافة 2026-12-28] قسم إعدادات رواتب الموظف تحت جدول البدلات: نفس حقول إعدادات
        // الرواتب العامة، ممتلئة بالإعدادات الفعّالة، مع إمكانية التخصيص وإعادة التعيين.
        fields.push({ type: 'section', label: 'إعدادات رواتب الموظف (ترث إعدادات النظام ويمكن تخصيص أي حقل)', icon: 'settings' });
        fields.push({
            type: 'html',
            html: `<div class="ps-employee-box">
                <div class="ps-box-head">
                    <span>القيم أدناه هي الإعدادات الفعّالة للموظف. أي حقل تغيّره عن افتراضي النظام يُحفظ كتخصيص لهذا الموظف فقط، وما تتركه يساوي افتراضي النظام يرث الإعداد العام تلقائيًا.</span>
                    <span class="grow"></span>
                    <span class="badge" id="empPsCustomBadge">${initialOverrideKeys.length ? `${initialOverrideKeys.length} حقل مخصص` : 'يرث إعدادات النظام'}</span>
                    <button type="button" class="btn btn-sm" id="empPsReset" title="إعادة جميع الحقول إلى إعدادات النظام">${A.icon('refresh')} إعادة تعيين</button>
                </div>
                ${A.renderPayrollSettingsHtml(effectivePayroll, { prefix: 'emp_ps_', columns: 3, isCustom: key => initialOverrideKeys.includes(key) })}
            </div>`
        });

        let assignRows = [];
        let removedRows = [];
        let assignLoaded = !employee || !canViewAssign;
        let assignLoadError = '';
        let tempSeq = 0;
        let savedEmployeeId = employee ? employee.id : '';
        let employeeFormEl = null;

        // [إضافة 2026-12-28] تمييز حقول إعدادات الرواتب المخصصة للموظف عن افتراضي النظام
        function refreshPayrollMarks(formEl) {
            const form = formEl || document.getElementById('modalForm');
            if (!form) return;
            let current = {};
            try { current = A.readPayrollSettingsValues(form, PAYROLL_SPEC, { skipEmpty: true }); }
            catch (_) { return; }
            let count = 0;
            PAYROLL_SPEC.forEach(section => section.fields.forEach(field => {
                const wrap = form.querySelector(`[data-ps-wrap="${field.key}"]`);
                if (!wrap) return;
                const hasValue = Object.prototype.hasOwnProperty.call(current, field.key);
                const custom = hasValue && !A.samePayrollValue(current[field.key], globalPayroll[field.key]);
                wrap.classList.toggle('is-custom', custom);
                if (custom) count += 1;
            }));
            const badge = form.querySelector('#empPsCustomBadge');
            if (badge) badge.textContent = count ? `${count} حقل مخصص` : 'يرث إعدادات النظام';
        }

        // [إضافة 2026-12-28] حساب حي لإجمالي الراتب والأجر اليومي والأجر بالساعة في استمارة الموظف
        function refreshWagePreview(formEl) {
            const form = formEl || document.getElementById('modalForm');
            if (!form) return;
            const baseInput = form.querySelector('[name="baseSalary"]');
            const basisInput = form.querySelector('[name="calculationBasis"]');
            const base = A.num(baseInput ? baseInput.value : 0);
            const basis = basisInput && basisInput.value === 'base' ? 'base' : 'gross';
            const today = A.today();
            const typeRows = A.state.data.allowanceTypes || [];
            let allowances = 0;
            (assignRows || []).forEach(row => {
                if (row.kind !== 'allowance') return;
                if ((row.status || 'active') === 'inactive') return;
                if (row.effectiveDate && String(row.effectiveDate).slice(0, 10) > today) return;
                if (row.endDate && String(row.endDate).slice(0, 10) < today) return;
                const type = typeRows.find(t => t.id === row.allowanceTypeId) || {};
                const calc = row.calculationType || type.calculationType || 'fixed';
                const raw = (row.amount === '' || row.amount === null || row.amount === undefined) ? type.value : row.amount;
                allowances += (calc === 'percentage' || calc === 'percent') ? base * A.num(raw) / 100 : A.num(raw);
            });
            allowances = A.round2(allowances);
            const total = A.round2(base + allowances);
            const wageBasis = basis === 'base' ? A.round2(base) : total;
            const wmInput = form.querySelector('[data-ps-key="workMinutesPerDay"]');
            const wbInput = form.querySelector('[data-ps-key="dailyWageBasis"]');
            const workMinutes = A.num(wmInput ? wmInput.value : globalPayroll.workMinutesPerDay, 480) || 480;
            const dailyBasis = wbInput && wbInput.value ? wbInput.value : (globalPayroll.dailyWageBasis || 'monthly_30');
            let workDays = 30;
            if (dailyBasis === 'working_days') {
                const s = A.state.data.settings || {};
                const off = Array.isArray(s.weeklyOffDays) ? s.weeklyOffDays.map(String) : ['5'];
                const holidaySet = new Set((A.state.data.holidays || []).map(x => String(x.date || '').slice(0, 10)).filter(Boolean));
                const now = new Date();
                const y = now.getFullYear(), m = now.getMonth();
                const daysInMonth = new Date(y, m + 1, 0).getDate();
                let count = 0;
                for (let d = 1; d <= daysInMonth; d++) {
                    const dt = new Date(y, m, d);
                    const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                    if (off.includes(String(dt.getDay()))) continue;
                    if (holidaySet.has(iso)) continue;
                    count += 1;
                }
                workDays = count || 30;
            }
            const divisor = dailyBasis === 'working_days' ? workDays : 30;
            const dailyRaw = wageBasis / divisor;
            const daily = A.round2(dailyRaw);
            const hourly = A.round2(dailyRaw / (workMinutes / 60));
            const setVal = (name, value) => { const el = form.querySelector(`[name="${name}"]`); if (el) el.value = value; };
            setVal('totalSalary', A.round2(total));
            setVal('dailyWage', daily);
            setVal('hourlyWage', hourly);
            const hint = form.querySelector('#empWageHint');
            if (hint) {
                const hours = A.round2(workMinutes / 60);
                hint.textContent = [
                    `إجمالي الراتب = الأساسي ${A.money(base, false)} + البدلات ${A.money(allowances, false)}`,
                    `وعاء الاحتساب = ${basis === 'base' ? 'الراتب الأساسي' : 'إجمالي الراتب'} (${A.money(wageBasis, false)})`,
                    `الأجر اليومي = ${A.money(wageBasis, false)} ÷ ${divisor}`,
                    `الأجر بالساعة = ${A.money(daily, false)} ÷ ${hours} ساعة (${workMinutes} دقيقة)`
                ].join(' • ');
            }
        }

        const assignmentTypeName = row => {
            const types = A.state.data[row.kind === 'allowance' ? 'allowanceTypes' : 'deductionTypes'] || [];
            const typeId = row.kind === 'allowance' ? row.allowanceTypeId : row.deductionTypeId;
            return (types.find(t => t.id === typeId) || {}).name || '—';
        };

        const renderAssignments = () => {
            const box = document.getElementById('empAssignBox');
            if (!box) return;
            if (!assignLoaded) {
                box.innerHTML = `<div class="small muted" style="padding:10px">جارٍ تحميل البدلات والخصومات...</div>`;
                return;
            }
            const toolbar = `<div class="toolbar" style="padding:10px 0 12px;border:0"><span class="small muted">تُطبق البدلات والخصومات تلقائيًا في مسير الرواتب حسب تاريخ السريان</span><span class="grow"></span>${canAddAssign ? `<button type="button" class="btn btn-primary btn-sm" id="empAssignAdd">${A.icon('plus')} إضافة بدل/خصم</button>` : ''}</div>`;
            const table = A.table({
                columns: [
                    { key: 'kind', label: 'النوع', render: r => A.badge(r.kind === 'allowance' ? 'info' : 'danger', r.kind === 'allowance' ? 'بدل' : 'خصم') },
                    { key: 'typeName', label: 'البند', sortValue: r => assignmentTypeName(r), render: r => h(assignmentTypeName(r)) },
                    { key: 'amount', label: 'المبلغ', align: 'left', render: r => (r.amount === '' || r.amount === null || r.amount === undefined) ? '<span class="small muted">قيمة النوع</span>' : A.money(r.amount) },
                    { key: 'effectiveDate', label: 'تاريخ السريان', render: r => A.date(r.effectiveDate) },
                    { key: 'status', label: 'الحالة', render: r => A.badge(r.status === 'inactive' ? 'inactive' : 'active') }
                ],
                rows: assignRows,
                actions: r => [
                    ...(canEditAssign ? [{ title: 'تعديل', icon: 'edit', html: `<button type="button" class="btn btn-icon btn-sm" data-asg-edit="${h(r.id)}" title="تعديل">${A.icon('edit')}</button>` }] : []),
                    ...(canDeleteAssign ? [{ title: 'حذف', icon: 'trash', html: `<button type="button" class="btn btn-icon btn-sm btn-danger" data-asg-del="${h(r.id)}" title="حذف">${A.icon('trash')}</button>` }] : [])
                ],
                empty: canAddAssign ? 'لا توجد بدلات أو خصومات مسندة — أضف من زر «إضافة بدل/خصم»' : 'لا توجد بدلات أو خصومات مسندة'
            });
            box.innerHTML = (assignLoadError ? `<div class="alert warning">${A.icon('alert')}<div>${h(assignLoadError)}</div></div>` : '') + toolbar + table;
            const addBtn = box.querySelector('#empAssignAdd');
            if (addBtn) addBtn.onclick = () => openAssignmentEditor(null);
            if (employeeFormEl) {
                refreshPayrollMarks(employeeFormEl);
                refreshWagePreview(employeeFormEl);
            }
        };

        const openAssignmentEditor = row => {
            if (row && !canEditAssign) return;
            if (!row && !canAddAssign) return;
            A.assignmentModal({
                record: row,
                employeeId: employee ? employee.id : '',
                employeeLocked: true,
                title: row ? 'تعديل إسناد' : 'إسناد بدل أو خصم',
                onSave: async (payload, { kind }) => {
                    if (row) {
                        const idx = assignRows.findIndex(r => r.id === row.id);
                        if (idx < 0) return;
                        const current = assignRows[idx];
                        const updated = { ...current, ...payload, kind };
                        if (kind === 'allowance') delete updated.deductionTypeId;
                        else delete updated.allowanceTypeId;
                        updated._edited = current._new ? false : true;
                        assignRows[idx] = updated;
                    } else {
                        tempSeq += 1;
                        assignRows.push({ ...payload, kind, id: `tmp_asg_${Date.now()}_${tempSeq}`, _new: true, _edited: false });
                    }
                    A.closeModal();
                    renderAssignments();
                }
            });
        };

        const deleteAssignment = id => {
            const row = assignRows.find(r => r.id === id);
            if (!row) return;
            if (!row._new) {
                if (!canDeleteAssign) return;
                removedRows.push({ ...row, _origKind: row._origKind || row.kind });
            }
            assignRows = assignRows.filter(r => r.id !== id);
            renderAssignments();
        };

        let assignLoadPromise = Promise.resolve();
        if (employee && canViewAssign) {
            assignLoadPromise = Promise.all([
                A.get(`/collections/employeeAllowances?employeeId=${encodeURIComponent(employee.id)}`),
                A.get(`/collections/employeeDeductions?employeeId=${encodeURIComponent(employee.id)}`)
            ]).then(([allowRes, dedRes]) => {
                assignRows = [
                    ...((allowRes.data || []).map(x => ({ ...x, kind: 'allowance', _new: false, _edited: false, _origKind: 'allowance' }))),
                    ...((dedRes.data || []).map(x => ({ ...x, kind: 'deduction', _new: false, _edited: false, _origKind: 'deduction' })))
                ];
                assignLoaded = true;
                renderAssignments();
            }).catch(err => {
                assignLoadError = (err && err.message) || 'تعذر تحميل البدلات والخصومات';
                assignLoaded = true;
                renderAssignments();
            });
        }

        const persistAssignments = async empId => {
            for (const row of removedRows.slice()) {
                const collection = (row._origKind || row.kind) === 'allowance' ? 'employeeAllowances' : 'employeeDeductions';
                await A.del(`/collections/${collection}/${row.id}`);
                removedRows = removedRows.filter(r => r.id !== row.id);
            }
            for (const row of assignRows) {
                if (!row._new && !row._edited) continue;
                const isAllowance = row.kind === 'allowance';
                const collection = isAllowance ? 'employeeAllowances' : 'employeeDeductions';
                const payload = {
                    employeeId: empId,
                    [isAllowance ? 'allowanceTypeId' : 'deductionTypeId']: isAllowance ? row.allowanceTypeId : row.deductionTypeId,
                    amount: row.amount === '' || row.amount === null || row.amount === undefined ? '' : A.num(row.amount),
                    effectiveDate: row.effectiveDate || '', endDate: row.endDate || '',
                    status: row.status || 'active', notes: row.notes || ''
                };
                if (row._new) {
                    const res = await A.post(`/collections/${collection}`, payload);
                    const saved = (res && res.data) || {};
                    Object.assign(row, payload, { id: saved.id || row.id, _new: false, _edited: false });
                } else if (row._edited) {
                    const origCollection = (row._origKind || row.kind) === 'allowance' ? 'employeeAllowances' : 'employeeDeductions';
                    if (origCollection !== collection) {
                        await A.del(`/collections/${origCollection}/${row.id}`);
                        // بعد حذف السجل القديم يصبح السجل الجديد إنشاءً في المجموعة الأخرى
                        Object.assign(row, { _origKind: row.kind, _new: true, _edited: false });
                        const res = await A.post(`/collections/${collection}`, payload);
                        const saved = (res && res.data) || {};
                        Object.assign(row, payload, { id: saved.id || row.id, _new: false });
                    } else {
                        await A.put(`/collections/${collection}/${row.id}`, payload);
                        Object.assign(row, payload);
                    }
                    row._edited = false;
                }
            }
        };

        A.formModal({
            title: employee ? `تعديل بيانات ${employee.name}` : 'إضافة موظف جديد',
            size: 'xl',
            gridClass: 'form-grid-3',
            fields,
            values,
            submitLabel: employee ? 'حفظ التعديلات' : 'إضافة الموظف',
            onOpen: (root, close, form) => {
                employeeFormEl = form;
                if (showAssignments) {
                    renderAssignments();
                    const box = document.getElementById('empAssignBox');
                    if (box && !box.dataset.bound) {
                        box.dataset.bound = '1';
                        box.addEventListener('click', e => {
                            const editBtn = e.target.closest('[data-asg-edit]');
                            if (editBtn) {
                                const row = assignRows.find(r => r.id === editBtn.getAttribute('data-asg-edit'));
                                if (row) openAssignmentEditor(row);
                                return;
                            }
                            const delBtn = e.target.closest('[data-asg-del]');
                            if (delBtn) deleteAssignment(delBtn.getAttribute('data-asg-del'));
                        });
                    }
                }
                const resetBtn = form.querySelector('#empPsReset');
                if (resetBtn) resetBtn.onclick = () => {
                    A.writePayrollSettingsValues(form, globalPayroll, PAYROLL_SPEC);
                    refreshPayrollMarks(form);
                    refreshWagePreview(form);
                };
                const onInput = e => {
                    const name = e.target && e.target.name;
                    if (name === 'baseSalary' || name === 'calculationBasis') refreshWagePreview(form);
                    const key = e.target && e.target.getAttribute && e.target.getAttribute('data-ps-key');
                    if (key) {
                        refreshPayrollMarks(form);
                        if (key === 'workMinutesPerDay' || key === 'dailyWageBasis') refreshWagePreview(form);
                    }
                };
                form.addEventListener('input', onInput);
                form.addEventListener('change', onInput);
                refreshPayrollMarks(form);
                refreshWagePreview(form);
            },
            onSubmit: async (data, { form }) => {
                if (data.gosiBase === '') delete data.gosiBase;
                // [إضافة 2026-12-28] حفظ فروق إعدادات رواتب الموظف عن افتراضي النظام فقط
                let currentPs = {};
                try { currentPs = A.readPayrollSettingsValues(form, PAYROLL_SPEC, { skipEmpty: true }); }
                catch (err) { throw err; }
                const overrides = {};
                PAYROLL_SPEC.forEach(section => section.fields.forEach(field => {
                    if (!Object.prototype.hasOwnProperty.call(currentPs, field.key)) return;
                    if (!A.samePayrollValue(currentPs[field.key], globalPayroll[field.key])) overrides[field.key] = currentPs[field.key];
                }));
                data.payrollOverrides = overrides;
                await assignLoadPromise;
                let empId = savedEmployeeId;
                if (employee) {
                    await A.put(`/collections/employees/${employee.id}`, data);
                } else if (savedEmployeeId) {
                    await A.put(`/collections/employees/${savedEmployeeId}`, data);
                } else {
                    const created = await A.post('/collections/employees', data);
                    empId = ((created && created.data) || {}).id || '';
                    if (!empId) throw new Error('تم حفظ الموظف لكن تعذر قراءة معرّفه لإسناد البدلات والخصومات');
                    savedEmployeeId = empId;
                }
                if (showAssignments && empId) await persistAssignments(empId);
                A.toast(employee ? 'تم حفظ بيانات الموظف' : 'تمت إضافة الموظف بنجاح');
                A.closeModal();
                await A.refresh();
            }
        });
    }

    function debounce(fn, wait) {
        let timer;
        return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); };
    }

    A.registerModule('employees', {
        render: async (view, ctx) => {
            if (ctx.params && ctx.params.length) return renderEmployeeProfile(view, ctx.params[0]);
            const filters = view._filters || (view._filters = makeEmployeeFilterState());
            renderEmployeeList(view, filters);
        }
    });

    // ═══════════════════════════════════════════════════════════
    // نقل الموظفين بين الفروع + مزامنة البصمة
    // ═══════════════════════════════════════════════════════════
    const fingerprintBadge = fp => {
        const status = (fp || {}).status || 'disabled';
        const map = {
            synced: ['active', 'تمت المزامنة'], queued: ['warning', 'في الطابور'],
            sent: ['warning', 'أُرسل للوسيط'], failed: ['danger', 'فشلت المزامنة'],
            no_pin: ['danger', 'لا يوجد رقم بصمة'], disabled: ['', 'غير مطلوبة']
        };
        const [cls, label] = map[status] || ['', status];
        return `<span class="badge ${cls}">${h(label)}</span>`;
    };

    function openTransferModal(employee) {
        const current = employee || {};
        A.formModal({
            title: employee ? `نقل ${employee.name} إلى فرع آخر` : 'نقل موظف بين الفروع',
            size: 'lg',
            fields: [
                { key: 'employeeId', label: 'الموظف', type: 'select', options: A.options.employees(), required: true, disabled: !!employee },
                { type: 'html', html: '<div class="help" id="transferCurrent"></div>' },
                { key: 'branchId', label: 'الفرع الجديد', type: 'select', options: A.options.branches(), required: true, help: 'يُنقل الموظف فورًا إلى هذا الفرع.' },
                { key: 'departmentId', label: 'القسم في الفرع الجديد', type: 'select', options: A.options.departments(), placeholder: 'الإبقاء على القسم الحالي' },
                { key: 'jobTitle', label: 'المسمى الوظيفي الجديد', placeholder: 'اتركه فارغًا للإبقاء على الحالي' },
                { key: 'effectiveDate', label: 'تاريخ النقل', type: 'date', required: true, default: A.today() },
                { key: 'syncFingerprint', label: 'مزامنة رقم البصمة إلى جهاز الفرع الجديد', type: 'checkbox', default: true, help: 'يُضاف المستخدم برقم بصمته إلى جهاز البصمة في الفرع الجديد تلقائيًا عبر وسيط البصمة.' },
                { key: 'reason', label: 'سبب النقل', type: 'textarea', full: true, placeholder: 'مثال: الحاجة التشغيلية في الفرع' }
            ],
            values: { employeeId: current.id || '', branchId: '', effectiveDate: A.today(), syncFingerprint: true },
            submitLabel: 'تنفيذ النقل',
            onOpen: (root) => {
                const select = root.querySelector('[name="employeeId"]');
                const info = root.querySelector('#transferCurrent');
                const update = () => {
                    const emp = A.employeeById(select.value) || {};
                    info.innerHTML = emp.id
                        ? `الفرع الحالي: <strong>${h(A.branchName(emp.branchId))}</strong> — رقم البصمة: <strong>${h(emp.fingerprintId || emp.employeeNumber || '—')}</strong>`
                        : 'اختر الموظف لعرض فرعه الحالي ورقم بصمته.';
                };
                select.addEventListener('change', update);
                update();
            },
            onSubmit: async data => {
                data.syncFingerprint = !!data.syncFingerprint;
                const result = await A.post(`/employees/${data.employeeId}/transfer`, data);
                A.closeModal();
                A.toast(result.message || 'تم نقل الموظف');
                await A.refresh();
            }
        });
    }

    A.registerModule('transfers', {
        render: async view => {
            const result = await A.get('/collections/employeeTransfers?sort=createdAt&order=desc').catch(() => ({ data: [] }));
            const rows = result.data || [];
            const month = A.today().slice(0, 7);
            const thisMonth = rows.filter(t => String(t.effectiveDate || t.createdAt || '').slice(0, 7) === month).length;
            const queued = rows.filter(t => ['queued', 'sent'].includes(((t.fingerprint || {}).status) || '')).length;
            view.innerHTML = `
                <div class="grid grid-3">
                    ${kpiCard({ label: 'عمليات النقل', value: A.numFmt(rows.length), sub: 'السجل الكامل', icon: 'exchange' })}
                    ${kpiCard({ label: 'نقل هذا الشهر', value: A.numFmt(thisMonth), sub: month, icon: 'calendar', tone: 'info' })}
                    ${kpiCard({ label: 'بانتظار مزامنة البصمة', value: A.numFmt(queued), sub: 'تُنفَّذ تلقائيًا عبر وسيط الفرع', icon: 'fingerprint', tone: queued ? 'warn' : '' })}
                </div>
                <div class="card mt">
                    <div class="toolbar">
                        <span class="small muted">سجل نقل الموظفين بين فروع الشركة</span>
                        <span class="grow"></span>
                        ${A.can('employees', 'edit') ? `<button class="btn btn-primary" id="transferAdd">${A.icon('exchange')} نقل موظف</button>` : ''}
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'employeeName', label: 'الموظف', render: t => `<div class="employee-cell"><div class="avatar">${h(A.initials(t.employeeName))}</div><div><strong>${h(t.employeeName)}</strong><small>${h(t.employeeNumber || '—')}</small></div></div>` },
                            { key: 'fromBranchName', label: 'من فرع', render: t => `<span class="badge">${h(t.fromBranchName || '—')}</span>` },
                            { key: 'toBranchName', label: 'إلى فرع', render: t => `<span class="badge active">${h(t.toBranchName || '—')}</span>` },
                            { key: 'toDepartmentName', label: 'القسم', render: t => h(t.toDepartmentName || '—') },
                            { key: 'fingerprint', label: 'مزامنة البصمة', render: t => `${fingerprintBadge(t.fingerprint)}${(t.fingerprint || {}).pin ? `<br><small class="muted">${h(t.fingerprint.pin)}</small>` : ''}` },
                            { key: 'effectiveDate', label: 'تاريخ النقل', render: t => A.date(t.effectiveDate) },
                            { key: 'reason', label: 'السبب', render: t => h(t.reason || '—') }
                        ],
                        rows,
                        actions: t => [{ title: 'ملف الموظف', icon: 'eye', action: 'viewEmp' }],
                        empty: 'لا توجد عمليات نقل بعد — ابدأ بنقل موظف بين الفروع'
                    })}
                </div>`;
            const add = document.getElementById('transferAdd');
            if (add) add.onclick = () => openTransferModal(null);
            A.bindActions({ viewEmp: id => { const t = rows.find(r => r.id === id); if (t) A.navigate('/employees/' + t.employeeId); } });
        }
    });

    // ═══════════════════════════════════════════════════════════
    // الترقيات وزيادات الرواتب
    // ═══════════════════════════════════════════════════════════
    const PROMOTION_TYPES = [
        { value: 'promotion', label: 'ترقية' },
        { value: 'salary', label: 'زيادة راتب' },
        { value: 'allowance', label: 'زيادة بدل' },
        { value: 'grade', label: 'تغيير رتبة' },
        { value: 'position', label: 'تغيير مسمى وظيفي' },
        { value: 'mixed', label: 'ترقية وزيادة' }
    ];

    function openPromotionModal(employee) {
        A.formModal({
            title: employee ? `ترقية / زيادة راتب — ${employee.name}` : 'ترقية موظف أو زيادة راتب',
            size: 'lg',
            fields: [
                { key: 'employeeId', label: 'الموظف', type: 'select', options: A.options.employees(), required: true, disabled: !!employee },
                { type: 'html', html: '<div class="help" id="promoCurrent"></div>' },
                { key: 'type', label: 'نوع التغيير', type: 'select', options: PROMOTION_TYPES, required: true },
                { key: 'newJobTitle', label: 'المسمى الوظيفي الجديد', placeholder: 'اتركه فارغًا للإبقاء على الحالي' },
                { key: 'newJobGradeId', label: 'الرتبة الوظيفية الجديدة', type: 'select', options: A.options.grades(), placeholder: 'الإبقاء على الحالية' },
                { key: 'newBaseSalary', label: 'الراتب الأساسي الجديد', type: 'number', step: '0.01', placeholder: 'اتركه فارغًا للإبقاء على الحالي', help: 'يُحدَّث راتب الموظف فورًا وتُسجَّل الزيادة في سجله.' },
                { key: 'effectiveDate', label: 'تاريخ سريان الترقية', type: 'date', required: true, default: A.today() },
                { key: 'reason', label: 'مبرر الترقية / الزيادة', type: 'textarea', full: true, placeholder: 'مثال: تقييم الأداء السنوي' }
            ],
            values: { employeeId: employee ? employee.id : '', type: 'promotion', effectiveDate: A.today() },
            submitLabel: 'تسجيل الترقية',
            onOpen: root => {
                const select = root.querySelector('[name="employeeId"]');
                const info = root.querySelector('#promoCurrent');
                const update = () => {
                    const emp = A.employeeById(select.value) || {};
                    info.innerHTML = emp.id
                        ? `الحالي: <strong>${A.money(emp.baseSalary)}</strong> — ${h(emp.jobTitle || 'بدون مسمى')} — ${h(A.branchName(emp.branchId))}`
                        : 'اختر الموظف لعرض راتبه ومسماه الحاليين.';
                };
                select.addEventListener('change', update);
                update();
            },
            onSubmit: async data => {
                if (data.newBaseSalary === '') delete data.newBaseSalary;
                const result = await A.post(`/employees/${data.employeeId}/promotion`, data);
                A.closeModal();
                A.toast(result.message || 'تم تسجيل الترقية');
                await A.refresh();
            }
        });
    }

    A.registerModule('promotions', {
        render: async view => {
            const result = await A.get('/collections/employeePromotions?sort=createdAt&order=desc').catch(() => ({ data: [] }));
            const rows = result.data || [];
            const month = A.today().slice(0, 7);
            const thisMonth = rows.filter(p => String(p.effectiveDate || p.createdAt || '').slice(0, 7) === month);
            const totalIncrease = thisMonth.reduce((sum, p) => sum + A.num(p.salaryIncrease), 0);
            const pct = p => {
                const before = A.num(p.oldBaseSalary);
                return before > 0 ? A.round2((A.num(p.salaryIncrease) / before) * 100) : 0;
            };
            view.innerHTML = `
                <div class="grid grid-3">
                    ${kpiCard({ label: 'الترقيات والزيادات', value: A.numFmt(rows.length), sub: 'السجل الكامل', icon: 'chart' })}
                    ${kpiCard({ label: 'عمليات هذا الشهر', value: A.numFmt(thisMonth.length), sub: month, icon: 'calendar', tone: 'info' })}
                    ${kpiCard({ label: 'إجمالي الزيادة الشهرية', value: A.money(totalIncrease, false), sub: 'مجموع فروق الرواتب', icon: 'wallet', tone: totalIncrease ? 'purple' : '' })}
                </div>
                <div class="card mt">
                    <div class="toolbar">
                        <span class="small muted">الترقيات وتغيير المسميات والرتب وزيادات الرواتب</span>
                        <span class="grow"></span>
                        ${A.can('employees', 'edit') ? `<button class="btn btn-primary" id="promoAdd">${A.icon('plus')} ترقية / زيادة راتب</button>` : ''}
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'employeeName', label: 'الموظف', render: p => `<div class="employee-cell"><div class="avatar">${h(A.initials(p.employeeName))}</div><div><strong>${h(p.employeeName)}</strong><small>${h(p.employeeNumber || '—')}</small></div></div>` },
                            { key: 'typeLabel', label: 'النوع', render: p => `<span class="badge">${h(p.typeLabel || p.type || '—')}</span>` },
                            { key: 'newJobTitle', label: 'المسمى', render: p => p.newJobTitle && p.newJobTitle !== p.oldJobTitle ? `${h(p.oldJobTitle || '—')} ← <strong>${h(p.newJobTitle)}</strong>` : h(p.newJobTitle || '—') },
                            { key: 'newBaseSalary', label: 'الراتب', align: 'left', render: p => A.num(p.salaryIncrease)
                                ? `${A.money(p.oldBaseSalary, false)} ← <strong>${A.money(p.newBaseSalary, false)}</strong><br><small class="muted">+${A.numFmt(pct(p), 1)}%</small>`
                                : A.money(p.newBaseSalary) },
                            { key: 'effectiveDate', label: 'تاريخ السريان', render: p => A.date(p.effectiveDate) },
                            { key: 'reason', label: 'المبرر', render: p => h(p.reason || '—') }
                        ],
                        rows,
                        actions: p => [{ title: 'ملف الموظف', icon: 'eye', action: 'viewEmp' }],
                        empty: 'لا توجد ترقيات مسجلة — سجّل أول ترقية أو زيادة راتب'
                    })}
                </div>`;
            const add = document.getElementById('promoAdd');
            if (add) add.onclick = () => openPromotionModal(null);
            A.bindActions({ viewEmp: id => { const p = rows.find(r => r.id === id); if (p) A.navigate('/employees/' + p.employeeId); } });
        }
    });

    function makeEmployeeFilterState() { return { search: '', branchId: '', departmentId: '', status: '' }; }

    function renderEmployeeList(view, state) {
        const employees = (A.state.data.employees || []).filter(e => {
            if (state.branchId && e.branchId !== state.branchId) return false;
            if (state.departmentId && e.departmentId !== state.departmentId) return false;
            if (state.status && (e.status || 'active') !== state.status) return false;
            if (state.search) {
                const q = state.search.toLowerCase();
                if (!`${e.name} ${e.nameEn || ''} ${e.employeeNumber || ''} ${e.nationalId || ''} ${e.phone || ''}`.toLowerCase().includes(q)) return false;
            }
            return true;
        }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));

        view.innerHTML = `
            <div class="card">
                <div class="toolbar">
                    <input class="search" id="empSearch" placeholder="بحث بالاسم أو الرقم أو الهوية" value="${h(state.search)}">
                    <select id="empBranch"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${state.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                    <select id="empDept"><option value="">كل الأقسام</option>${A.options.departments().map(o => `<option value="${h(o.value)}" ${state.departmentId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                    <select id="empStatus"><option value="">كل الحالات</option><option value="active" ${state.status === 'active' ? 'selected' : ''}>نشط</option><option value="terminated" ${state.status === 'terminated' ? 'selected' : ''}>منتهي</option></select>
                    <span class="grow"></span>
                    ${A.can('employees', 'add') ? `<button class="btn btn-primary" id="empAdd">${A.icon('plus')} موظف جديد</button>` : ''}
                    <button class="btn" id="empExport">${A.icon('download')} Excel</button>
                    <button class="btn" id="empPrint">${A.icon('print')} طباعة</button>
                    ${A.can('employees', 'add') ? `<button class="btn" id="empImport">${A.icon('upload')} استيراد</button><input type="file" id="empImportFile" accept=".xlsx,.xls,.csv" class="hidden">` : ''}
                </div>
                ${A.table({
                    columns: [
                        { key: 'name', label: 'الموظف', render: e => `<div class="employee-cell"><div class="avatar${String(e.photo || '').trim() ? ' has-photo' : ''}">${String(e.photo || '').trim() ? `<img src="${h(e.photo)}" alt="">` : h(A.initials(e.name))}</div><div><strong>${h(e.name)}</strong><small>${h(e.employeeNumber || '—')} • ${h(e.jobTitle || 'بدون مسمى')}</small></div></div>` },
                        { key: 'branchId', label: 'الفرع', render: e => h(A.branchName(e.branchId)) },
                        { key: 'departmentId', label: 'القسم', render: e => h(A.deptName(e.departmentId)) },
                        { key: 'baseSalary', label: 'الراتب الأساسي', align: 'left', render: e => A.money(e.baseSalary) },
                        // [إضافة 2026-12-28] إجمالي الراتب والأجر اليومي/بالساعة وطريقة الاحتساب
                        { key: 'totalSalary', label: 'إجمالي الراتب', align: 'left', render: e => `<strong>${A.money(e.totalSalary !== undefined ? e.totalSalary : e.baseSalary)}</strong><br><span class="small muted">${h(e.calculationBasisLabel || 'على إجمالي الراتب')}</span>` },
                        { key: 'dailyWage', label: 'الأجر اليومي / بالساعة', align: 'left', render: e => `${A.money(e.dailyWage)}<br><span class="small muted">بالساعة: ${A.money(e.hourlyWage)}</span>` },
                        { key: 'joinDate', label: 'التعيين', render: e => A.date(e.joinDate) },
                        { key: 'phone', label: 'الهاتف', render: e => h(e.phone || '—') },
                        { key: 'status', label: 'الحالة', render: e => A.badge(e.status === 'terminated' ? 'terminated' : 'active') }
                    ],
                    rows: employees,
                    actions: e => [
                        { title: 'الملف', icon: 'eye', action: 'view' },
                        ...(A.can('users', 'add') ? [{ title: 'حساب الخدمة الذاتية', icon: 'user', action: 'selfUser' }] : []),
                        ...(A.can('employees', 'edit') ? [{ title: 'إعادة تعيين بصمة الجوال', icon: 'fingerprint', action: 'bioReset' }] : []),
                        ...(A.can('employees', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                        ...(A.can('employees', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }] : [])
                    ],
                    empty: 'لا يوجد موظفون مطابقون — أضف أول موظف للبدء'
                })}
                <div class="toolbar" style="border-bottom:0;border-top:1px solid var(--line)">
                    <span class="small muted">الإجمالي: ${A.numFmt(employees.length)} موظف • إجمالي الرواتب (الأساسي + البدلات): ${A.money(employees.reduce((s, e) => s + A.num(e.totalSalary !== undefined ? e.totalSalary : e.baseSalary), 0))}</span>
                </div>
            </div>`;

        const refreshList = () => renderEmployeeList(view, state);
        const apply = () => {
            state.search = document.getElementById('empSearch').value;
            state.branchId = document.getElementById('empBranch').value;
            state.departmentId = document.getElementById('empDept').value;
            state.status = document.getElementById('empStatus').value;
            refreshList();
        };
        document.getElementById('empSearch').oninput = debounce(apply, 300);
        ['empBranch', 'empDept', 'empStatus'].forEach(id => { document.getElementById(id).onchange = apply; });
        const addBtn = document.getElementById('empAdd');
        if (addBtn) addBtn.onclick = () => employeeForm(null);
        document.getElementById('empExport').onclick = () => A.downloadGet('/export/employees', 'employees.xlsx').catch(err => A.toast(err.message, 'error'));
        document.getElementById('empPrint').onclick = () => A.printTable({
            title: 'كشف الموظفين',
            filters: [
                state.search ? { label: 'بحث', value: state.search } : null,
                state.branchId ? { label: 'الفرع', value: A.branchName(state.branchId) } : null,
                state.departmentId ? { label: 'القسم', value: A.deptName(state.departmentId) } : null,
                state.status ? { label: 'الحالة', value: state.status === 'active' ? 'نشط' : 'منتهي' } : null
            ].filter(Boolean),
            columns: [
                { label: 'الرقم', render: e => h(e.employeeNumber) },
                { label: 'الاسم', render: e => h(e.name) },
                { label: 'الفرع', render: e => h(A.branchName(e.branchId)) },
                { label: 'القسم', render: e => h(A.deptName(e.departmentId)) },
                { label: 'الراتب الأساسي', render: e => A.money(e.baseSalary) },
                { label: 'إجمالي الراتب', render: e => A.money(e.totalSalary !== undefined ? e.totalSalary : e.baseSalary) },
                { label: 'طريقة الاحتساب', render: e => h(e.calculationBasisLabel || 'على إجمالي الراتب') },
                { label: 'الأجر اليومي', render: e => A.money(e.dailyWage) },
                { label: 'الأجر بالساعة', render: e => A.money(e.hourlyWage) },
                { label: 'التعيين', render: e => A.date(e.joinDate) },
                { label: 'الهاتف', render: e => h(e.phone || '') }
            ],
            rows: employees, landscape: true
        });
        const importBtn = document.getElementById('empImport');
        if (importBtn) importBtn.onclick = () => document.getElementById('empImportFile').click();
        const importFile = document.getElementById('empImportFile');
        if (importFile) importFile.onchange = async () => {
            if (!importFile.files[0]) return;
            try {
                const result = await A.upload('/import/employees', importFile.files[0]);
                A.toast(result.message);
                await A.refresh();
            } catch (err) { A.toast(err.message, 'error'); }
        };
        A.bindActions({
            view: id => A.navigate('/employees/' + id),
            edit: id => employeeForm(A.employeeById(id)),
            bioReset: async id => {
                const emp = A.employeeById(id);
                if (!emp) return;
                if (!(await A.confirm({ title: 'إعادة تعيين بصمة الجوال', message: `سيُلغى تسجيل جوال <strong>${h(emp.name)}</strong> الحالي ويسجّل جواله من جديد من الخدمة الذاتية.`, confirmLabel: 'إعادة التعيين' }))) return;
                try { const r = await A.post(`/employees/${id}/biometric/reset`); A.toast(r.message); } catch (err) { A.toast(err.message, 'error'); }
            },
            selfUser: async id => {
                const emp = A.employeeById(id);
                if (!emp) return;
                const yes = await A.confirm({
                    title: 'حساب خدمة ذاتية',
                    message: `سيُنشأ حساب للموظف <strong>${h(emp.name)}</strong> يدخل به الخدمة الذاتية ويشاهد بياناته فقط.`,
                    confirmLabel: 'إنشاء الحساب'
                });
                if (!yes) return;
                try {
                    const result = await A.post(`/employees/${id}/self-account`);
                    const info = result.data || {};
                    if (!info.password) return A.toast(result.message);
                    A.rawModal({
                        title: 'بيانات حساب الخدمة الذاتية',
                        body: `<div class="alert warning">${A.icon('alert')}<div>سلّم هذه البيانات للموظف — لن تُعرض كلمة المرور مرة أخرى.</div></div>
                            <div class="info-list">
                                <div><span>الموظف</span><strong>${h(emp.name)}</strong></div>
                                <div><span>اسم الدخول</span><strong dir="ltr">${h(info.username)}</strong></div>
                                <div><span>كلمة المرور</span><strong dir="ltr">${h(info.password)}</strong></div>
                            </div>`,
                        footer: '<button class="btn btn-primary" data-close>تم</button>'
                    });
                } catch (err) { A.toast(err.message, 'error'); }
            },
            del: async id => {
                const emp = A.employeeById(id);
                if (!emp) return;
                // [إضافة 2026-12-30] منع حذف الموظف النشط — يجب إنهاء الخدمة أولًا
                if (emp.status !== 'terminated') {
                    A.rawModal({
                        title: 'لا يمكن حذف الموظف',
                        body: `<div class="alert danger">${A.icon('alert')}<div>
                            <strong>${h('لا تستطيع حذف الموظف لأنه نشط')}</strong>
                            <div class="mt-sm">يجب إنهاء خدمة الموظف <strong>${h(emp.name)}</strong> أولًا (تحويل حالته إلى «منتهي الخدمة») ثم يمكن حذفه مع جميع سجلاته المرتبطة.</div>
                        </div></div>`,
                        footer: '<button class="btn btn-primary" data-close>حسنًا</button>'
                    });
                    return;
                }
                const ok = await A.confirm({
                    title: 'حذف الموظف وجميع السجلات المرتبطة به',
                    message: `<div class="alert danger">${A.icon('alert')}<div><strong>تحذير: عملية نهائية ولا يمكن التراجع عنها</strong></div></div>
                        <p class="mt">سيتم حذف الموظف <strong>${h(emp.name)}</strong>${emp.employeeNumber ? ` (${h(emp.employeeNumber)})` : ''} نهائيًا مع <strong>جميع السجلات المرتبطة به</strong>:</p>
                        <ul>
                            <li>كشوف الرواتب والدفعات والقيود المحاسبية التلقائية المرتبطة بها.</li>
                            <li>سجلات الحضور والانصراف والبصمة والتصحيحات اليومية.</li>
                            <li>طلبات الإجازات والأرصدة والقيود المدينة والدائنة.</li>
                            <li>البدلات والخصومات والمكافآت والسلف والقروض والمستحقات والتأمينات والمستندات والعقود.</li>
                            <li>المهام والأعمال اليومية والتعيينات والنقل والترقيات والطلبات الذاتية.</li>
                            <li>حساب الخدمة الذاتية وبيانات الدخول والصلاحيات المرتبطة.</li>
                            <li>الأرشيف والمرفقات والملاحظات والمخالفات والمتغيرات المالية والتعميمات الموجهة له وإقراراته.</li>
                            <li>الإشعارات والرسائل المرتبطة به، مع الإبقاء على سجل التدقيق وإضافة إجراء الحذف إليه.</li>
                        </ul>
                        <p>سيتم إنشاء <strong>نسخة احتياطية مشفرة تلقائية</strong> قبل الحذف، ثم تحديث الرواتب والفترات المفتوحة والتقارير تلقائيًا.</p>`,
                    danger: true,
                    confirmLabel: 'حذف الموظف نهائيًا'
                });
                if (!ok) return;
                try {
                    const result = await A.del('/collections/employees/' + encodeURIComponent(id));
                    const counts = result.deleted || {};
                    const total = result.deletedCount !== undefined
                        ? result.deletedCount
                        : Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0);
                    A.toast(result.message || `تم حذف الموظف وجميع السجلات المرتبطة به (${total} سجلًا)`);
                    await A.refresh();
                } catch (err) { A.toast(err.message, 'error'); }
            }
        });
    }

    async function renderEmployeeProfile(view, id) {
        const data = await A.get(`/employees/${id}/profile`);
        const emp = data.employee;
        const att = data.attendance || {};
        const balances = data.balances || [];
        const serviceYears = emp.joinDate ? A.round2((Date.now() - new Date(emp.joinDate).getTime()) / (365.25 * 86400000)) : 0;
        const annualBalance = balances.filter(b => b.leaveTypeId === 'lt_annual').reduce((s, b) => s + A.num(b.balance), 0);

        view.innerHTML = `
            <button class="btn btn-sm mb" id="empBack">${A.icon('arrowLeft')} عودة للموظفين</button>
            <div class="card">
                <div class="profile-hero">
                    <div class="profile-avatar${String(emp.photo || '').trim() ? ' has-photo' : ''}">${String(emp.photo || '').trim() ? `<img src="${h(emp.photo)}" alt="${h(emp.name)}">` : h(A.initials(emp.name))}</div>
                    <div style="flex:1;min-width:220px">
                        <h2>${h(emp.name)} ${A.badge(emp.status === 'terminated' ? 'terminated' : 'active')}</h2>
                        <div class="profile-meta">
                            <span>${A.icon('briefcase')} ${h(emp.jobTitle || 'بدون مسمى')}</span>
                            <span>${A.icon('building')} ${h(A.branchName(emp.branchId))} / ${h(A.deptName(emp.departmentId))}</span>
                            <span>${A.icon('user')} ${h(emp.employeeNumber || '—')}</span>
                            <span>${A.icon('clock')} ${serviceYears} سنة خدمة</span>
                        </div>
                    </div>
                    <div class="flex gap">
                        ${A.can('employees', 'edit') ? `<button class="btn" id="profileEdit">${A.icon('edit')} تعديل</button>` : ''}
                        ${A.can('employees', 'edit') ? `<button class="btn" id="profileTransfer">${A.icon('exchange')} نقل</button>` : ''}
                        ${A.can('employees', 'edit') ? `<button class="btn" id="profilePromote">${A.icon('chart')} ترقية / زيادة</button>` : ''}
                        ${A.can('leaves', 'add') ? `<button class="btn" id="profileLeave">${A.icon('palmtree')} طلب إجازة</button>` : ''}
                        ${A.can('payroll', 'add') ? `<button class="btn btn-primary" id="profileEos">${A.icon('money')} تسوية نهاية الخدمة</button>` : ''}
                    </div>
                </div>
            </div>

            <div class="grid grid-4 mt">
                ${kpiCard({ label: 'إجمالي الراتب', value: A.money(emp.totalSalary !== undefined ? emp.totalSalary : emp.baseSalary, false), sub: `الأساسي: ${A.money(emp.baseSalary, false)} • ${emp.calculationBasisLabel || 'على إجمالي الراتب'}`, icon: 'wallet' })}
                ${kpiCard({ label: 'رصيد الإجازة السنوية', value: A.numFmt(annualBalance, 1) + ' يوم', sub: `${A.numFmt(att.paidLeaveDays, 1)} مستخدمة هذا الشهر`, icon: 'palmtree', tone: 'info' })}
                ${kpiCard({ label: 'أيام الحضور هذا الشهر', value: A.numFmt(att.presentDays), sub: `${A.numFmt(att.absentDays)} غياب • ${A.numFmt(att.lateDays)} تأخير`, icon: 'checkCircle' })}
                ${kpiCard({ label: 'دقائق التأخير', value: A.numFmt(att.lateMinutes), sub: `${A.numFmt(att.overtimeMinutes)} دقيقة إضافي`, icon: 'clock', tone: 'warn' })}
            </div>

            <div class="grid grid-2 mt">
                <div class="card">
                    <div class="card-head"><h3>البيانات الأساسية</h3></div>
                    <div class="card-pad info-list">
                        <div><span>الهوية / الإقامة</span><strong>${h(emp.nationalId || '—')}</strong></div>
                        <div><span>انتهاء الهوية</span><strong>${A.date(emp.idExpiryDate)}</strong></div>
                        <div><span>الجنسية</span><strong>${h(emp.nationality || '—')}</strong></div>
                        <div><span>الجنس</span><strong>${emp.gender === 'female' ? 'أنثى' : emp.gender === 'male' ? 'ذكر' : '—'}</strong></div>
                        <div><span>الهاتف</span><strong>${h(emp.phone || '—')}</strong></div>
                        <div><span>البريد</span><strong>${h(emp.email || '—')}</strong></div>
                        <div><span>طريقة الاحتساب</span><strong>${h(emp.calculationBasisLabel || 'على إجمالي الراتب')}</strong></div>
                        <div><span>الأجر اليومي</span><strong>${A.money(emp.dailyWage)}</strong></div>
                        <div><span>الأجر بالساعة</span><strong>${A.money(emp.hourlyWage)}</strong></div>
                        <div><span>دقائق العمل اليومية</span><strong>${A.numFmt(emp.workMinutesPerDay || (A.state.data.payrollSettings || {}).workMinutesPerDay || 480)}</strong></div>
                        <div><span>تخصيصات إعدادات الرواتب</span><strong>${Object.keys(emp.payrollOverrides || {}).length ? `${Object.keys(emp.payrollOverrides || {}).length} حقل مخصص` : 'يرث إعدادات النظام'}</strong></div>
                        <div><span>تاريخ التعيين</span><strong>${A.date(emp.joinDate)}</strong></div>
                        <div><span>الدوام</span><strong>${h(A.shiftName(emp.shiftId))}</strong></div>
                        <div><span>البنك</span><strong>${h(emp.bankName || '—')}</strong></div>
                        <div><span>الحساب</span><strong>${h(emp.bankAccount || '—')}</strong></div>
                    </div>
                </div>
                <div class="card">
                    <div class="card-head"><h3>أرصدة الإجازات</h3></div>
                    <div class="card-pad">
                        ${balances.length ? balances.map(b => {
                            const type = (A.state.data.leaveTypes || []).find(t => t.id === b.leaveTypeId) || {};
                            return `<div class="stat-line"><span>${h(type.name || b.leaveTypeId)} (${b.year})</span><strong>${A.numFmt(b.balance, 1)} يوم</strong></div>`;
                        }).join('') : emptyState('لم تُنشأ أرصدة بعد — شغّل الاستحقاق من شاشة الإجازات')}
                    </div>
                </div>
            </div>

            <div class="card mt">
                <div class="card-head"><h3>سجل النقل والترقيات</h3><span class="spacer"></span><span class="badge">${A.numFmt((data.transfers || []).length + (data.promotions || []).length)} حركة</span></div>
                <div class="card-pad">
                    <div class="grid grid-2">
                        <div>
                            <h4 class="section-title">آخر عمليات النقل</h4>
                            ${A.table({
                                columns: [
                                    { key: 'fromBranchName', label: 'من', render: t => h(t.fromBranchName || '—') },
                                    { key: 'toBranchName', label: 'إلى', render: t => h(t.toBranchName || '—') },
                                    { key: 'effectiveDate', label: 'التاريخ', render: t => A.date(t.effectiveDate) },
                                    { key: 'fingerprint', label: 'البصمة', render: t => fingerprintBadge(t.fingerprint) }
                                ], rows: data.transfers || [], empty: 'لم يُنقل الموظف بين الفروع'
                            })}
                        </div>
                        <div>
                            <h4 class="section-title">آخر الترقيات والزيادات</h4>
                            ${A.table({
                                columns: [
                                    { key: 'typeLabel', label: 'النوع', render: p => h(p.typeLabel || p.type || '—') },
                                    { key: 'newBaseSalary', label: 'الراتب', align: 'left', render: p => A.num(p.salaryIncrease) ? `${A.money(p.oldBaseSalary, false)} ← <strong>${A.money(p.newBaseSalary, false)}</strong>` : A.money(p.newBaseSalary) },
                                    { key: 'effectiveDate', label: 'التاريخ', render: p => A.date(p.effectiveDate) }
                                ], rows: data.promotions || [], empty: 'لا توجد ترقيات مسجلة'
                            })}
                        </div>
                    </div>
                </div>
            </div>

            <div class="card mt">
                ${tabsBar([{ id: 'attendance', label: 'الحضور' }, { id: 'payslips', label: 'كشوف الرواتب' }, { id: 'leaves', label: 'الإجازات' }, { id: 'docs', label: 'المستندات' }, { id: 'contracts', label: 'العقود' }, { id: 'compensation', label: 'البدلات والخصومات' }, /* [إضافة 2026-12-26] تبويب الملاحظات في ملف الموظف */ { id: 'notes', label: 'الملاحظات' }], 'attendance')}
                <div class="tab-pane" data-pane id="profilePane"></div>
            </div>`;

        const pane = document.getElementById('profilePane');
        const renderTab = async tab => {
            if (tab === 'attendance') {
                const month = await A.get(`/attendance/daily?from=${A.monthStart()}&to=${A.today()}&employeeId=${emp.id}`);
                pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="small muted">سجل الشهر الحالي</span><span class="grow"></span><button class="btn btn-sm" id="profileCorrect">${A.icon('edit')} معالجة بصمة</button></div>`
                    + A.table({
                        columns: [
                            { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                            { key: 'checkIn', label: 'الحضور', render: r => r.checkIn || '—' },
                            { key: 'checkOut', label: 'الانصراف', render: r => r.checkOut || '—' },
                            { key: 'lateMinutes', label: 'تأخير', align: 'left', render: r => r.lateMinutes ? r.lateMinutes + ' د' : '—' },
                            { key: 'overtimeMinutes', label: 'إضافي', align: 'left', render: r => r.overtimeMinutes ? r.overtimeMinutes + ' د' : '—' },
                            { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                        ], rows: month.data, empty: 'لا توجد سجلات هذا الشهر'
                    });
                const btn = document.getElementById('profileCorrect');
                if (btn) btn.onclick = () => openCorrectionModal(emp.id, A.today(), () => A.route());
            } else if (tab === 'payslips') {
                pane.innerHTML = A.table({
                    columns: [
                        { key: 'month', label: 'الفترة', render: r => `${A.monthName(r.month)} ${r.year}` },
                        { key: 'grossSalary', label: 'الإجمالي', align: 'left', render: r => A.money(r.grossSalary) },
                        { key: 'totalDeductionsAll', label: 'الخصومات', align: 'left', render: r => A.money(r.totalDeductionsAll) },
                        { key: 'netSalary', label: 'الصافي', align: 'left', render: r => `<strong>${A.money(r.netSalary)}</strong>` },
                        { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                    ],
                    rows: data.payslips,
                    actions: r => [{ title: 'عرض', icon: 'eye', action: 'viewSlip', html: `<button class="btn btn-icon btn-sm" onclick="App.viewPayslip('${h(r.id)}')" title="عرض الكشف">${A.icon('eye')}</button>` }],
                    empty: 'لا توجد كشوف رواتب'
                });
            } else if (tab === 'leaves') {
                pane.innerHTML = A.table({
                    columns: [
                        { key: 'leaveTypeId', label: 'النوع', render: r => h(A.leaveTypeName(r.leaveTypeId)) },
                        { key: 'fromDate', label: 'من', render: r => A.date(r.fromDate) },
                        { key: 'toDate', label: 'إلى', render: r => A.date(r.toDate) },
                        { key: 'days', label: 'الأيام', align: 'left' },
                        { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                    ], rows: data.leaves, empty: 'لا توجد إجازات مسجلة'
                });
            } else if (tab === 'docs') {
                pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0">${A.can('archive', 'view') ? `<button class="btn btn-sm" id="empArchive">${A.icon('file')} أرشيف الموظف</button>` : ''}<span class="grow"></span>${A.can('employees', 'edit') ? `<button class="btn btn-primary btn-sm" id="addDoc">${A.icon('plus')} إضافة مستند</button>` : ''}</div>`
                    + A.table({
                        columns: [
                            { key: 'name', label: 'المستند' },
                            { key: 'number', label: 'الرقم' },
                            { key: 'issueDate', label: 'الإصدار', render: r => A.date(r.issueDate) },
                            { key: 'expiryDate', label: 'الانتهاء', render: r => A.date(r.expiryDate) },
                            { key: 'notes', label: 'ملاحظات' }
                        ], rows: data.documents, actions: r => [{ title: 'حذف', icon: 'trash', action: 'delDoc' }], empty: 'لا توجد مستندات'
                    });
                const archiveBtn = document.getElementById('empArchive');
                if (archiveBtn) archiveBtn.onclick = () => {
                    sessionStorage.setItem('tageep_archive_employee', emp.id);
                    location.hash = '#/archive';
                };
                const addDoc = document.getElementById('addDoc');
                if (addDoc) addDoc.onclick = () => A.formModal({
                    title: 'إضافة مستند',
                    fields: [
                        { key: 'name', label: 'اسم المستند', required: true },
                        { key: 'number', label: 'الرقم' },
                        { key: 'issueDate', label: 'تاريخ الإصدار', type: 'date' },
                        { key: 'expiryDate', label: 'تاريخ الانتهاء', type: 'date' },
                        { key: 'notes', label: 'ملاحظات', type: 'textarea', full: true }
                    ],
                    onSubmit: async values => {
                        await A.post('/collections/employeeDocuments', { ...values, employeeId: emp.id });
                        A.closeModal(); A.toast('تمت إضافة المستند'); A.route();
                    }
                });
                A.bindActions({ delDoc: async docId => { await A.del('/collections/employeeDocuments/' + docId); A.toast('تم الحذف'); A.route(); } });
            } else if (tab === 'contracts') {
                pane.innerHTML = A.table({
                    columns: [
                        { key: 'contractType', label: 'النوع' },
                        { key: 'startDate', label: 'البداية', render: r => A.date(r.startDate) },
                        { key: 'endDate', label: 'النهاية', render: r => A.date(r.endDate) },
                        { key: 'salary', label: 'الراتب', align: 'left', render: r => A.money(r.salary) },
                        { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                    ], rows: data.contracts, empty: 'لا توجد عقود مسجلة'
                });
            // [إضافة 2026-12-26] عرض الملاحظات المسموح بها فقط في ملف الموظف
            } else if (tab === 'notes') {
                const noteRows = data.notes || [];
                const noteTone = r => ({ positive: 'success', negative: 'danger', financial: 'warning', neutral: 'info' })[r.typePolarity] || '';
                const evIcons = { image: '📷', video: '🎥', link: '🔗', audio: '🎤', transcript: '📝', none: '🚫' };
                pane.innerHTML = A.table({
                    columns: [
                        { key: 'noteNumber', label: 'رقم الملاحظة', render: r => `<strong>${h(r.noteNumber || '')}</strong>` },
                        { key: 'noteDate', label: 'التاريخ', render: r => `${A.date(r.noteDate)} ${h(r.noteTime || '')}` },
                        { key: 'typeName', label: 'النوع', render: r => `${h(r.typeName || '')} ${r.polarityLabel ? `<span class="badge ${noteTone(r)}">${h(r.polarityLabel)}</span>` : ''}` },
                        { key: 'details', label: 'التفاصيل', render: r => h(String(r.details || '').slice(0, 70)) + (String(r.details || '').length > 70 ? '…' : '') },
                        { key: 'status', label: 'الحالة', render: r => h(r.statusLabel || '') },
                        { key: 'evidence', label: 'الأدلة', render: r => (r.evidenceKeys || []).map(k => evIcons[k] || '').join(' ') || '🚫' }
                    ],
                    rows: noteRows,
                    actions: r => [{ title: 'عرض', icon: 'eye', action: 'viewNote' }],
                    empty: A.can('notes', 'view') ? 'لا توجد ملاحظات لهذا الموظف' : 'لا توجد ملاحظات موجهة إليك'
                });
                A.bindActions({ viewNote: nid => { if (A.notes && A.notes.openFromProfile) A.notes.openFromProfile(nid, noteRows); } });
            } else {
                pane.innerHTML = `<div class="grid grid-2">
                    <div><h4 class="section-title">البدلات</h4>${A.table({ columns: [{ key: 'allowanceTypeId', label: 'البدل', render: r => h((A.state.data.allowanceTypes.find(t => t.id === r.allowanceTypeId) || {}).name || '—') }, { key: 'amount', label: 'المبلغ', align: 'left', render: r => A.money(r.amount) }], rows: data.allowances, empty: 'لا توجد بدلات' })}</div>
                    <div><h4 class="section-title">الخصومات</h4>${A.table({ columns: [{ key: 'deductionTypeId', label: 'الخصم', render: r => h((A.state.data.deductionTypes.find(t => t.id === r.deductionTypeId) || {}).name || '—') }, { key: 'amount', label: 'المبلغ', align: 'left', render: r => A.money(r.amount) }], rows: data.deductions, empty: 'لا توجد خصومات' })}</div>
                </div><div class="mt"><h4 class="section-title">السلف والقروض</h4>${A.table({
                    columns: [
                        { key: 'type', label: 'النوع', render: r => r.kind || 'سلفة' },
                        { key: 'totalAmount', label: 'المبلغ', align: 'left', render: r => A.money(r.totalAmount) },
                        { key: 'remainingAmount', label: 'المتبقي', align: 'left', render: r => A.money(r.remainingAmount) },
                        { key: 'status', label: 'الحالة', render: r => A.badge(r.status) }
                    ], rows: [...data.advances.map(x => ({ ...x, kind: 'سلفة' })), ...data.loans.map(x => ({ ...x, kind: 'قرض' }))], empty: 'لا توجد سلف أو قروض'
                })}</div>`;
            }
        };
        bindTabs(view, [], 'attendance', renderTab);
        renderTab('attendance');

        document.getElementById('empBack').onclick = () => A.navigate('/employees');
        const editBtn = document.getElementById('profileEdit');
        if (editBtn) editBtn.onclick = () => employeeForm(emp);
        const transferBtn = document.getElementById('profileTransfer');
        if (transferBtn) transferBtn.onclick = () => openTransferModal(emp);
        const promoteBtn = document.getElementById('profilePromote');
        if (promoteBtn) promoteBtn.onclick = () => openPromotionModal(emp);
        const leaveBtn = document.getElementById('profileLeave');
        if (leaveBtn) leaveBtn.onclick = () => openLeaveRequestModal(emp.id, () => A.route());
        const eosBtn = document.getElementById('profileEos');
        if (eosBtn) eosBtn.onclick = async () => {
            try {
                const result = await A.get(`/payroll/eos/${emp.id}?endDate=${A.today()}`);
                const eos = result.data;
                A.rawModal({
                    title: 'تسوية نهاية الخدمة',
                    body: `<div class="info-list">
                        <div><span>الموظف</span><strong>${h(eos.employeeName)}</strong></div>
                        <div><span>سنوات الخدمة</span><strong>${A.numFmt(eos.serviceYears, 2)} سنة</strong></div>
                        <div><span>آخر راتب</span><strong>${A.money(eos.lastSalary)}</strong></div>
                        <div><span>مكافأة الخدمة</span><strong>${A.money(eos.gratuity)}</strong></div>
                        <div><span>أيام إجازة غير مستخدمة</span><strong>${A.numFmt(eos.unusedLeaveDays, 1)}</strong></div>
                        <div><span>قيمة الإجازات</span><strong>${A.money(eos.leavePay)}</strong></div>
                        <div><span>الإجمالي</span><strong>${A.money(eos.total)}</strong></div>
                    </div>`,
                    footer: `<button class="btn btn-primary" id="saveEos">حفظ التسوية</button>`
                });
                document.getElementById('saveEos').onclick = async () => {
                    await A.post('/payroll/eos', { employeeId: emp.id, endDate: A.today() });
                    A.closeModal(); A.toast('تم حفظ تسوية نهاية الخدمة');
                };
            } catch (err) { A.toast(err.message, 'error'); }
        };
    }

    // ═══════════════════════════════════════════════════════════
    // المؤسسة: الفروع، الأقسام، الرتب، الدوام، العطلات
    // ═══════════════════════════════════════════════════════════
    A.registerModule('organization', {
        render: async view => {
            view.innerHTML = `<div class="card">
                ${tabsBar([{ id: 'branches', label: 'الفروع' }, { id: 'departments', label: 'الأقسام' }, { id: 'grades', label: 'الرتب الوظيفية' }, { id: 'shifts', label: 'أوقات الدوام' }, { id: 'holidays', label: 'العطلات الرسمية' }], 'branches')}
                <div class="tab-pane" id="orgPane"></div>
            </div>`;
            const pane = document.getElementById('orgPane');
            const tab = async id => {
                if (id === 'branches') {
                    pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="grow"></span>${A.can('organization', 'add') ? `<button class="btn btn-primary btn-sm" id="orgAdd">${A.icon('plus')} فرع جديد</button>` : ''}</div>`
                        + A.table({
                            columns: [
                                { key: 'name', label: 'الفرع', render: b => `<strong>${h(b.name)}</strong><br><span class="small muted">${h(b.code || '')}</span>` },
                                { key: 'address', label: 'العنوان', render: b => h(b.address || '—') },
                                { key: 'phone', label: 'الهاتف', render: b => h(b.phone || '—') },
                                { key: 'managerId', label: 'المدير', render: b => h(A.employeeName(b.managerId)) },
                                { key: 'geofenceRadius', label: 'نطاق بصمة الجوال', render: b => (b.latitude !== undefined && b.latitude !== '' && b.latitude !== null)
                                    ? `${A.numFmt(b.geofenceRadius || 150)} متر`
                                    : '<span class="muted">غير محدد</span>' },
                                { key: 'employees', label: 'الموظفون', align: 'left', render: b => A.numFmt((A.state.data.employees || []).filter(e => e.branchId === b.id).length) }
                            ],
                            rows: A.state.data.branches,
                            actions: b => [
                                ...(A.can('organization', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'orgEdit' }] : []),
                                ...(A.can('organization', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'orgDel', class: 'btn-danger' }] : [])
                            ],
                            empty: 'لا توجد فروع'
                        });
                    const add = document.getElementById('orgAdd');
                    if (add) add.onclick = () => branchForm(null);
                    A.bindActions({ orgEdit: id => branchForm(A.state.data.branches.find(b => b.id === id)), orgDel: id => orgDelete('branches', id, A.state.data.branches.find(b => b.id === id)?.name) });
                } else if (id === 'departments') {
                    pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="grow"></span>${A.can('organization', 'add') ? `<button class="btn btn-primary btn-sm" id="orgAdd">${A.icon('plus')} قسم جديد</button>` : ''}</div>`
                        + A.table({
                            columns: [
                                { key: 'name', label: 'القسم', render: d => `<strong>${h(d.name)}</strong>${d.costCenter ? `<br><span class="small muted">مركز تكلفة: ${h(d.costCenter)}</span>` : ''}` },
                                { key: 'branchId', label: 'الفرع', render: d => h(A.branchName(d.branchId)) },
                                { key: 'managerId', label: 'المدير', render: d => h(A.employeeName(d.managerId)) },
                                { key: 'employees', label: 'عدد الموظفين', align: 'left', render: d => A.numFmt((A.state.data.employees || []).filter(e => e.departmentId === d.id).length) }
                            ],
                            rows: A.state.data.departments,
                            actions: d => [
                                ...(A.can('organization', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'orgEdit' }] : []),
                                ...(A.can('organization', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'orgDel', class: 'btn-danger' }] : [])
                            ],
                            empty: 'لا توجد أقسام'
                        });
                    const add = document.getElementById('orgAdd');
                    if (add) add.onclick = () => departmentForm(null);
                    A.bindActions({ orgEdit: id => departmentForm(A.state.data.departments.find(d => d.id === id)), orgDel: id => orgDelete('departments', id, A.state.data.departments.find(d => d.id === id)?.name) });
                } else if (id === 'grades') {
                    pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="grow"></span>${A.can('organization', 'add') ? `<button class="btn btn-primary btn-sm" id="orgAdd">${A.icon('plus')} رتبة جديدة</button>` : ''}</div>`
                        + A.table({
                            columns: [
                                { key: 'name', label: 'الرتبة' },
                                { key: 'minSalary', label: 'الحد الأدنى', align: 'left', render: g => A.money(g.minSalary) },
                                { key: 'maxSalary', label: 'الحد الأعلى', align: 'left', render: g => A.money(g.maxSalary) },
                                { key: 'description', label: 'الوصف', render: g => h(g.description || '—') }
                            ],
                            rows: A.state.data.jobGrades,
                            actions: g => [
                                ...(A.can('organization', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'orgEdit' }] : []),
                                ...(A.can('organization', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'orgDel', class: 'btn-danger' }] : [])
                            ],
                            empty: 'لا توجد رتب وظيفية'
                        });
                    const add = document.getElementById('orgAdd');
                    if (add) add.onclick = () => gradeForm(null);
                    A.bindActions({ orgEdit: id => gradeForm(A.state.data.jobGrades.find(g => g.id === id)), orgDel: id => orgDelete('jobGrades', id, A.state.data.jobGrades.find(g => g.id === id)?.name) });
                } else if (id === 'shifts') {
                    pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="grow"></span>${A.can('organization', 'add') ? `<button class="btn btn-primary btn-sm" id="orgAdd">${A.icon('plus')} دوام جديد</button>` : ''}</div>`
                        + A.table({
                            columns: [
                                { key: 'name', label: 'اسم الدوام' },
                                { key: 'groupName', label: 'مجموعة الدوام', render: s => s.groupName ? h(s.groupName) : '<span class="muted">—</span>' },
                                {
                                    key: 'periods', label: 'الفترات', render: s => (s.periods || []).length
                                        ? `<div class="pill-list">${s.periods.map(p => `<span class="badge">${h(p.name || 'فترة')}: ${h(p.startTime)} - ${h(p.endTime)}${p.exitEndTime ? ' (خروج حتى ' + h(p.exitEndTime) + ')' : ''}${p.confirmRequired === false ? ' (بدون تأكيد)' : ''}${p.periodSettingsMode === 'custom' ? ' (إعدادات مخصصة)' : ''}</span>`).join('')}</div>`
                                        : '<span class="muted">—</span>'
                                },
                                { key: 'required', label: 'الساعات المطلوبة', align: 'left', render: s => {
                                    const minutes = (s.periods || []).reduce((sum, p) => {
                                        const [sh, sm] = String(p.startTime || '0:0').split(':').map(Number);
                                        const [eh, em] = String(p.endTime || '0:0').split(':').map(Number);
                                        const diff = (eh * 60 + em) - (sh * 60 + sm);
                                        return sum + (diff > 0 ? diff : diff + 1440);
                                    }, 0);
                                    return A.numFmt(minutes / 60, 1) + ' ساعة';
                                } },
                                { key: 'employees', label: 'الموظفون', align: 'left', render: s => A.numFmt((A.state.data.employees || []).filter(e => e.shiftId === s.id).length) }
                            ],
                            rows: A.state.data.workShifts,
                            actions: s => [
                                ...(A.can('organization', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'orgEdit' }] : []),
                                ...(A.can('organization', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'orgDel', class: 'btn-danger' }] : [])
                            ],
                            empty: 'لا توجد أوقات دوام'
                        });
                    const add = document.getElementById('orgAdd');
                    if (add) add.onclick = () => shiftForm(null);
                    A.bindActions({ orgEdit: id => shiftForm(A.state.data.workShifts.find(s => s.id === id)), orgDel: id => orgDelete('workShifts', id, A.state.data.workShifts.find(s => s.id === id)?.name) });
                } else {
                    pane.innerHTML = `<div class="toolbar" style="padding:0 0 12px;border:0"><span class="grow"></span>${A.can('organization', 'add') ? `<button class="btn btn-primary btn-sm" id="orgAdd">${A.icon('plus')} عطلة جديدة</button>` : ''}</div>`
                        + A.table({
                            columns: [
                                { key: 'name', label: 'المناسبة' },
                                { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                                { key: 'branchId', label: 'الفرع', render: r => r.branchId ? h(A.branchName(r.branchId)) : 'كل الفروع' },
                                { key: 'paid', label: 'مدفوعة', render: r => A.badge(r.paid === false ? 'rejected' : 'active', r.paid === false ? 'غير مدفوعة' : 'مدفوعة') }
                            ],
                            rows: (A.state.data.holidays || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')),
                            actions: r => [
                                ...(A.can('organization', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'orgEdit' }] : []),
                                ...(A.can('organization', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'orgDel', class: 'btn-danger' }] : [])
                            ],
                            empty: 'لا توجد عطلات مسجلة'
                        });
                    const add = document.getElementById('orgAdd');
                    if (add) add.onclick = () => holidayForm(null);
                    A.bindActions({ orgEdit: id => holidayForm(A.state.data.holidays.find(x => x.id === id)), orgDel: id => orgDelete('holidays', id, A.state.data.holidays.find(x => x.id === id)?.name) });
                }
            };
            bindTabs(view, [], 'branches', tab);
            tab('branches');
        }
    });

    function branchForm(branch) {
        A.formModal({
            title: branch ? 'تعديل فرع' : 'فرع جديد',
            fields: [
                { key: 'name', label: 'اسم الفرع', required: true },
                { key: 'code', label: 'الرمز' },
                { key: 'address', label: 'العنوان', full: true },
                { key: 'phone', label: 'الهاتف' },
                { key: 'managerId', label: 'مدير الفرع', type: 'select', options: A.options.employees(), placeholder: '—' },
                { key: 'latitude', label: 'خط العرض (Latitude)', type: 'number', step: 'any', help: 'موقع الفرع على الخريطة — مثال: 24.7136' },
                { key: 'longitude', label: 'خط الطول (Longitude)', type: 'number', step: 'any', help: 'مثال: 46.6753' },
                { type: 'html', html: `<div class="field full" style="margin-top:-4px">
                    <label>تحديد موقع الفرع على الخريطة</label>
                    <div id="branchMap"></div>
                    <div class="help">اسحب الخريطة أو اضغط على المكان المطلوب لتُضبط خطوط الطول والعرض تلقائيًا.</div>
                </div>` },
                { key: 'geofenceRadius', label: 'نطاق البصمة من الجوال (متر)', type: 'number', default: 150, help: 'أقصى مسافة يُسمح بها لتسجيل البصمة من الجوال.' },
                { key: 'mobilePunchEnabled', label: 'السماح بالبصمة من الجوال', type: 'checkbox', default: true },
                { key: 'active', label: 'نشط', type: 'checkbox', default: true }
            ],
            values: branch || { active: true, geofenceRadius: 150, mobilePunchEnabled: true },
            onOpen: (root, close, form) => {
                const mapHost = root.querySelector('#branchMap');
                if (!mapHost || !A.locationMap) return;
                const latInput = form.querySelector('[name="latitude"]');
                const lngInput = form.querySelector('[name="longitude"]');
                const map = A.locationMap(mapHost, {
                    lat: branch ? branch.latitude : '',
                    lng: branch ? branch.longitude : '',
                    onChange: (lat, lng) => {
                        if (latInput) latInput.value = lat.toFixed(6);
                        if (lngInput) lngInput.value = lng.toFixed(6);
                    }
                });
                const follow = () => {
                    if (map && latInput && lngInput && latInput.value !== '' && lngInput.value !== '') map.set(latInput.value, lngInput.value);
                };
                if (latInput) latInput.addEventListener('change', follow);
                if (lngInput) lngInput.addEventListener('change', follow);
            },
            onSubmit: async data => {
                if (branch) await A.put('/collections/branches/' + branch.id, data);
                else await A.post('/collections/branches', data);
                A.closeModal(); A.toast('تم حفظ الفرع'); await A.refresh();
            }
        });
    }
    function departmentForm(dept) {
        A.formModal({
            title: dept ? 'تعديل قسم' : 'قسم جديد',
            fields: [
                { key: 'name', label: 'اسم القسم', required: true },
                { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), placeholder: 'كل الفروع' },
                { key: 'managerId', label: 'مدير القسم', type: 'select', options: A.options.employees(), placeholder: '—' },
                { key: 'costCenter', label: 'مركز التكلفة' },
                { key: 'description', label: 'الوصف', type: 'textarea', full: true }
            ],
            values: dept || {},
            onSubmit: async data => {
                if (dept) await A.put('/collections/departments/' + dept.id, data);
                else await A.post('/collections/departments', data);
                A.closeModal(); A.toast('تم حفظ القسم'); await A.refresh();
            }
        });
    }
    function gradeForm(grade) {
        A.formModal({
            title: grade ? 'تعديل رتبة' : 'رتبة جديدة',
            fields: [
                { key: 'name', label: 'اسم الرتبة', required: true },
                { key: 'minSalary', label: 'الحد الأدنى للراتب', type: 'number', step: '0.01' },
                { key: 'maxSalary', label: 'الحد الأعلى للراتب', type: 'number', step: '0.01' },
                { key: 'description', label: 'الوصف', type: 'textarea', full: true }
            ],
            values: grade || {},
            onSubmit: async data => {
                if (grade) await A.put('/collections/jobGrades/' + grade.id, data);
                else await A.post('/collections/jobGrades', data);
                A.closeModal(); A.toast('تم حفظ الرتبة'); await A.refresh();
            }
        });
    }
    function holidayForm(holiday) {
        A.formModal({
            title: holiday ? 'تعديل عطلة' : 'عطلة رسمية جديدة',
            fields: [
                { key: 'name', label: 'المناسبة', required: true },
                { key: 'date', label: 'التاريخ', type: 'date', required: true },
                { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), placeholder: 'كل الفروع' },
                { key: 'paid', label: 'عطلة مدفوعة', type: 'checkbox', default: true }
            ],
            values: holiday || { paid: true },
            onSubmit: async data => {
                if (holiday) await A.put('/collections/holidays/' + holiday.id, data);
                else await A.post('/collections/holidays', data);
                A.closeModal(); A.toast('تم حفظ العطلة'); await A.refresh();
            }
        });
    }

    const shiftTimeToMinutes = value => {
        const [hh, mm] = String(value || '0:0').split(':').map(Number);
        return (hh || 0) * 60 + (mm || 0);
    };

    function shiftForm(shift) {
        const periods = JSON.parse(JSON.stringify((shift && shift.periods) || [
            { id: 'p1', name: 'الفترة الصباحية', startTime: '07:30', entryEndTime: '08:30', lateAllowedUntil: '11:00', exitStartTime: '12:55', endTime: '13:30' },
            { id: 'p2', name: 'الفترة المسائية', startTime: '14:50', entryEndTime: '15:30', lateAllowedUntil: '17:00', exitStartTime: '21:00', endTime: '23:00' }
        ]));
        // تخصيص إعدادات الدوام لكل فترة على حدة (الافتراضي: حسب إعدادات النظام)
        const shiftPsMeta = [
            { key: 'periodPunchWeightEntry', label: 'وزن بصمة الدخول %', type: 'number', step: '1' },
            { key: 'periodPunchWeightExit', label: 'وزن بصمة الخروج %', type: 'number', step: '1' },
            { key: 'periodConfirmWeight', label: 'وزن بصمة التأكيد %', type: 'number', step: '1' },
            { key: 'absentDeductionDays', label: 'أيام خصم الغياب', type: 'number', step: '0.5' },
            { key: 'workMinutesPerDay', label: 'دقائق العمل اليومية', type: 'number', step: '1' },
            { key: 'dailyWageBasis', label: 'أساس الأجر اليومي', type: 'select', options: [{ value: 'monthly_30', label: 'الراتب ÷ 30' }, { value: 'working_days', label: 'الراتب ÷ أيام العمل' }] },
            { key: 'lateDeductionMode', label: 'طريقة خصم التأخير', type: 'select', options: [{ value: 'none', label: 'بدون خصم' }, { value: 'per_minute', label: 'بالدقيقة' }, { value: 'per_hour_block', label: 'لكل ساعة أو جزء منها' }] },
            { key: 'lateDeductionMinimumMinutes', label: 'حد بدء خصم التأخير (دقيقة)', type: 'number', step: '1' },
            { key: 'lateDeductionMultiplier', label: 'معامل خصم التأخير', type: 'number', step: '0.1' },
            { key: 'earlyDeductionEnabled', label: 'خصم الانصراف المبكر', type: 'checkbox' },
            { key: 'halfDayDeductionFactor', label: 'معامل خصم نصف اليوم', type: 'number', step: '0.05' },
            { key: 'missingPunchDeductionEnabled', label: 'خصم البصمة الناقصة', type: 'checkbox' },
            { key: 'missingPunchDeductionFactor', label: 'معامل خصم البصمة الناقصة', type: 'number', step: '0.5' },
            { key: 'unpaidLeaveDeduction', label: 'خصم الإجازة غير المدفوعة', type: 'checkbox' },
            { key: 'overtimeEnabled', label: 'احتساب الوقت الإضافي', type: 'checkbox' },
            { key: 'overtimeCountEarlyArrival', label: 'احتساب الحضور المبكر إضافيًا', type: 'checkbox' },
            { key: 'overtimeCountLateDeparture', label: 'احتساب الانصراف المتأخر إضافيًا', type: 'checkbox' },
            { key: 'overtimeMinMinutes', label: 'أقل مدة للوقت الإضافي (دقيقة)', type: 'number', step: '1' },
            { key: 'overtimeMultiplier', label: 'معامل الوقت الإضافي', type: 'number', step: '0.1' },
            { key: 'overtimeHolidayMultiplier', label: 'معامل الإضافي في العطلات', type: 'number', step: '0.1' }
        ];
        const shiftPsDefaults = () => {
            const ps = A.state.data.payrollSettings || {};
            const s = A.state.data.settings || {};
            return {
                periodPunchWeightEntry: ps.periodPunchWeightEntry ?? 38,
                periodPunchWeightExit: ps.periodPunchWeightExit ?? 38,
                periodConfirmWeight: ps.periodConfirmWeight ?? 24,
                absentDeductionDays: ps.absenceDeductionDays ?? s.absentDeductionDays ?? 1,
                workMinutesPerDay: ps.workMinutesPerDay ?? 480,
                dailyWageBasis: ps.dailyWageBasis || 'monthly_30',
                lateDeductionMode: ps.lateDeductionMode || 'per_minute',
                lateDeductionMinimumMinutes: ps.lateDeductionMinimumMinutes ?? 1,
                lateDeductionMultiplier: ps.lateDeductionMultiplier ?? 1,
                earlyDeductionEnabled: ps.earlyDeductionEnabled !== false,
                halfDayDeductionFactor: ps.halfDayDeductionFactor ?? 0.5,
                missingPunchDeductionEnabled: ps.missingPunchDeductionEnabled !== false,
                missingPunchDeductionFactor: ps.missingPunchDeductionFactor ?? 1,
                unpaidLeaveDeduction: ps.unpaidLeaveDeduction !== false,
                overtimeEnabled: ps.overtimeEnabled !== false,
                overtimeCountEarlyArrival: !!ps.overtimeCountEarlyArrival,
                overtimeCountLateDeparture: ps.overtimeCountLateDeparture !== false,
                overtimeMinMinutes: ps.overtimeMinMinutes ?? 15,
                overtimeMultiplier: ps.overtimeMultiplier ?? 1.5,
                overtimeHolidayMultiplier: ps.overtimeHolidayMultiplier ?? 2
            };
        };
        const shiftPsFieldHtml = (meta, values) => {
            const val = values[meta.key];
            if (meta.type === 'checkbox') {
                return `<div class="field"><label>${meta.label}</label><label class="period-confirm" style="padding-bottom:0;height:36px"><input type="checkbox" data-ps="${meta.key}" ${val ? 'checked' : ''}><span>مفعّل</span></label></div>`;
            }
            if (meta.type === 'select') {
                return `<div class="field"><label>${meta.label}</label><select data-ps="${meta.key}">${meta.options.map(o => `<option value="${h(o.value)}" ${String(val) === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select></div>`;
            }
            return `<div class="field"><label>${meta.label}</label><input type="number" min="0" step="${meta.step || '1'}" data-ps="${meta.key}" value="${val === undefined || val === null ? '' : h(val)}"></div>`;
        };
        const optNum = p => (p === undefined || p === null ? '' : h(p));
        const rowHtml = (p, index) => {
            const mode = p.periodSettingsMode === 'custom' ? 'custom' : 'system';
            const savedPs = mode === 'custom' && p.periodSettings && typeof p.periodSettings === 'object' ? p.periodSettings : {};
            const psValues = { ...shiftPsDefaults(), ...savedPs };
            return `
            <div class="period-card" data-period="${index}">
                <div class="period-card-head">
                    <div class="field"><label>اسم الفترة</label><input data-pname value="${h(p.name || '')}" placeholder="الفترة الصباحية"></div>
                    <label class="period-confirm"><input type="checkbox" data-pconfirm ${p.confirmRequired === false ? '' : 'checked'}> تأكيد الحضور مطلوب لهذه الفترة</label>
                    <button type="button" class="btn btn-danger btn-sm" data-remove title="حذف الفترة">${A.icon('trash')}</button>
                </div>
                <div class="period-grid">
                    <div class="field"><label>بداية الدخول</label><input type="time" data-pstart value="${h(p.startTime || '08:00')}"></div>
                    <div class="field"><label>نهاية بصمة الدخول</label><input type="time" data-pentryend value="${h(p.entryEndTime || '')}"></div>
                    <div class="field"><label>نهاية التأخير المسموح به</label><input type="time" data-plateallowed value="${h(p.lateAllowedUntil || '')}"></div>
                    <div class="field"><label>بداية نافذة بصمة الخروج</label><input type="time" data-pexitstart value="${h(p.exitStartTime || '')}"></div>
                    <div class="field"><label>نهاية نافذة بصمة الخروج</label><input type="time" data-pexitend value="${h(p.exitEndTime || '')}"></div>
                    <div class="field"><label>نهاية الدوام</label><input type="time" data-pend value="${h(p.endTime || '17:00')}"></div>
                </div>
                <div class="period-grid" data-confirmbox style="${p.confirmRequired === false ? 'display:none' : ''}">
                    <div class="field"><label>بداية بصمة التأكيد</label><input type="time" data-pconfirmstart value="${h(p.confirmStartTime || '')}"></div>
                    <div class="field"><label>نهاية بصمة التأكيد</label><input type="time" data-pconfirmend value="${h(p.confirmEndTime || '')}"></div>
                    <div class="field"><label>سماح نهاية بصمة التأكيد (دقيقة)</label><input type="number" min="0" data-pconfirmgrace value="${optNum(p.confirmGraceMinutes)}" placeholder="0"></div>
                </div>
                <div class="period-grid">
                    <div class="field"><label>سماح التأخير بعد نهاية التأخير المسموح به (دقيقة)</label><input type="number" min="0" data-pgrace value="${optNum(p.graceMinutes)}" placeholder="افتراضي"></div>
                    <div class="field"><label>سماح الخروج (دقيقة)</label><input type="number" min="0" data-pearly value="${optNum(p.earlyGraceMinutes)}" placeholder="افتراضي"></div>
                    <div class="field"><label>حد الغياب (دقيقة تأخير)</label><input type="number" min="0" data-pabsence value="${optNum(p.absenceAfterMinutes)}" placeholder="معطّل"></div>
                </div>
                <div style="border-top:1px dashed var(--line);margin-top:10px;padding-top:10px">
                    <div class="period-grid">
                        <div class="field" style="grid-column:1/-1;max-width:360px"><label>إعدادات الدوام في الفترة</label>
                            <select data-psmode>
                                <option value="system" ${mode === 'system' ? 'selected' : ''}>حسب إعدادات النظام (افتراضي)</option>
                                <option value="custom" ${mode === 'custom' ? 'selected' : ''}>تخصيص هذه الفترة</option>
                            </select>
                        </div>
                    </div>
                    <div class="period-grid" data-psbox style="${mode === 'custom' ? '' : 'display:none'}">
                        ${shiftPsMeta.map(meta => shiftPsFieldHtml(meta, psValues)).join('')}
                    </div>
                </div>
            </div>`;
        };
        const modal = A.rawModal({
            title: shift ? 'تعديل دوام' : 'دوام جديد',
            size: 'lg',
            body: `<div class="split">
                       <div class="field"><label>اسم الدوام</label><input id="shiftName" value="${h(shift ? shift.name : '')}" placeholder="الدوام الرسمي"></div>
                       <div class="field"><label>تزميز مجموعات الدوام</label><input id="shiftGroup" value="${h(shift ? shift.groupName || '' : '')}" placeholder="مثال: تأكيد حضور بيت الفقيه"></div>
                   </div>
                   <div class="section-title">فترات الدوام</div>
                   <div id="periodsBox">${periods.map(rowHtml).join('')}</div>
                   <button type="button" class="btn btn-sm" id="addPeriod">${A.icon('plus')} إضافة فترة</button>
                   <div class="alert mt">${A.icon('clock')}<div>بداية الدخول: أول وقت تُقبل فيه بصمة الحضور. نهاية بصمة الدخول: آخر وقت يُعدّ الدخول بعده متأخرًا. نهاية التأخير المسموح به: أقصى وقت يُقبل فيه الدخول المتأخر، وتُحتسب دقائق التأخير من نهاية بصمة الدخول حتى هذه النهاية. سماح التأخير بعد نهاية التأخير المسموح به: دقائق إضافية تُقبل بعدها؛ وبعد انتهائها يُعدّ الموظف غائبًا عن الفترة ويُطبّق خصم الغياب حسب نسبة الفترة. بداية/نهاية بصمة التأكيد: نافذة البصمة التي تُثبت أن الموظف حاضر في الفترة؛ وزن بصمة التأكيد لا يُحتسب إذا لم تُسجَّل داخل النافذة أو بعد نهاية بصمتها بمقدار «سماح نهاية بصمة التأكيد»، وينقص بتناسب التأخر داخل السماح. بداية/نهاية نافذة بصمة الخروج: المدة التي تُقبل فيها بصمة الانصراف، وقد تمتد بعد منتصف الليل (مثال: 21:00 حتى 04:50). نهاية الدوام: وقت انتهاء العمل المحتسب، ويُقاس عليه الانصراف المبكر وساعات العمل المطلوبة — فلا تضع فيه نهاية نافذة الخروج وإلا صار كل من ينصرف في موعده منصرفًا مبكرًا. لكل فترة قسم «إعدادات الدوام في الفترة»: الافتراضي «حسب إعدادات النظام»، ويمكن اختيار «تخصيص هذه الفترة» لضبط أوزان بصمات الفترة (دخول/خروج/تأكيد) وقواعد التأخير والغياب والخصومات والوقت الإضافي لهذه الفترة وحدها. ترك الحقول فارغة يستخدم الإعداد العام. إعدادات تأكيد الحضور لكل موظف تُضبط من ملف الموظف.</div></div>`,
            footer: `<button class="btn btn-primary" id="saveShift">حفظ الدوام</button><button class="btn" data-close>إلغاء</button>`
        });
        const box = modal.querySelector('#periodsBox');
        const bindRemove = () => box.querySelectorAll('[data-remove]').forEach(btn => {
            btn.onclick = () => { if (box.children.length > 1) btn.closest('[data-period]').remove(); };
        });
        // حقول بصمة التأكيد تظهر فقط عند تفعيل «تأكيد الحضور مطلوب لهذه الفترة»
        const bindConfirm = () => box.querySelectorAll('[data-period]').forEach(card => {
            const check = card.querySelector('[data-pconfirm]');
            const grid = card.querySelector('[data-confirmbox]');
            if (!check || !grid) return;
            check.onchange = () => { grid.style.display = check.checked ? '' : 'none'; };
        });
        // إظهار/إخفاء حقول التخصيص حسب الوضع المختار لكل فترة
        const bindPeriodSettings = () => box.querySelectorAll('[data-period]').forEach(card => {
            const modeSel = card.querySelector('[data-psmode]');
            const psBox = card.querySelector('[data-psbox]');
            if (!modeSel || !psBox) return;
            const sync = () => {
                const custom = modeSel.value === 'custom';
                psBox.style.display = custom ? '' : 'none';
                psBox.querySelectorAll('[data-ps]').forEach(el => { el.disabled = !custom; });
            };
            modeSel.onchange = sync;
            sync();
        });
        const collectPeriodSettings = row => {
            const modeSel = row.querySelector('[data-psmode]');
            const mode = modeSel && modeSel.value === 'custom' ? 'custom' : 'system';
            const periodSettings = {};
            if (mode === 'custom') {
                row.querySelectorAll('[data-ps]').forEach(el => {
                    const key = el.getAttribute('data-ps');
                    const meta = shiftPsMeta.find(item => item.key === key);
                    if (!meta) return;
                    if (meta.type === 'checkbox') periodSettings[key] = !!el.checked;
                    else if (meta.type === 'select') { if (el.value) periodSettings[key] = el.value; }
                    else if (el.value !== '' && el.value !== null) periodSettings[key] = A.num(el.value);
                });
            }
            return { periodSettingsMode: mode, periodSettings };
        };
        bindRemove();
        bindConfirm();
        bindPeriodSettings();
        modal.querySelector('#addPeriod').onclick = () => {
            const div = document.createElement('div');
            div.innerHTML = rowHtml({ name: '', startTime: '08:00', entryEndTime: '08:30', lateAllowedUntil: '11:00', exitStartTime: '12:55', endTime: '17:00' }, Date.now());
            box.appendChild(div.firstElementChild);
            bindRemove();
            bindConfirm();
            bindPeriodSettings();
        };
        modal.querySelector('#saveShift').onclick = async () => {
            const name = modal.querySelector('#shiftName').value.trim();
            const groupName = modal.querySelector('#shiftGroup').value.trim();
            if (!name) return A.toast('اسم الدوام مطلوب', 'error');
            const rows = Array.from(box.querySelectorAll('[data-period]')).map((row, i) => ({
                id: 'p' + (i + 1), name: row.querySelector('[data-pname]').value || 'فترة',
                startTime: row.querySelector('[data-pstart]').value,
                entryEndTime: row.querySelector('[data-pentryend]').value,
                lateAllowedUntil: row.querySelector('[data-plateallowed]').value,
                exitStartTime: row.querySelector('[data-pexitstart]').value,
                exitEndTime: row.querySelector('[data-pexitend]').value,
                endTime: row.querySelector('[data-pend]').value,
                confirmStartTime: row.querySelector('[data-pconfirmstart]').value,
                confirmEndTime: row.querySelector('[data-pconfirmend]').value,
                confirmGraceMinutes: row.querySelector('[data-pconfirmgrace]').value === '' ? '' : A.num(row.querySelector('[data-pconfirmgrace]').value),
                graceMinutes: row.querySelector('[data-pgrace]').value === '' ? '' : A.num(row.querySelector('[data-pgrace]').value),
                earlyGraceMinutes: row.querySelector('[data-pearly]').value === '' ? '' : A.num(row.querySelector('[data-pearly]').value),
                absenceAfterMinutes: row.querySelector('[data-pabsence]').value === '' ? '' : A.num(row.querySelector('[data-pabsence]').value),
                confirmRequired: !!row.querySelector('[data-pconfirm]').checked,
                ...collectPeriodSettings(row)
            }));
            if (!rows.length) return A.toast('أضف فترة واحدة على الأقل', 'error');
            for (let i = 0; i < rows.length; i += 1) {
                const row = rows[i];
                const label = `الفترة ${i + 1}`;
                if (!row.startTime || !row.endTime) return A.toast(`${label}: حدد بداية الدخول ونهاية الدوام`, 'error');
                const overnight = shiftTimeToMinutes(row.endTime) <= shiftTimeToMinutes(row.startTime);
                if (overnight) continue;
                if (row.entryEndTime && shiftTimeToMinutes(row.entryEndTime) < shiftTimeToMinutes(row.startTime)) return A.toast(`${label}: نهاية بصمة الدخول قبل بداية الدخول`, 'error');
                if (row.lateAllowedUntil && row.entryEndTime && shiftTimeToMinutes(row.lateAllowedUntil) < shiftTimeToMinutes(row.entryEndTime)) return A.toast(`${label}: نهاية التأخير المسموح به قبل نهاية بصمة الدخول`, 'error');
                if (row.exitStartTime && shiftTimeToMinutes(row.exitStartTime) > shiftTimeToMinutes(row.endTime)) return A.toast(`${label}: بداية بصمة الخروج بعد نهاية الدوام`, 'error');
                if (!overnight && row.exitStartTime && row.exitEndTime) {
                    const es = shiftTimeToMinutes(row.exitStartTime), ee = shiftTimeToMinutes(row.exitEndTime), en = shiftTimeToMinutes(row.endTime);
                    if (ee > es && ee < en) return A.toast(`${label}: نهاية نافذة بصمة الخروج قبل نهاية الدوام`, 'error');
                }
                if (row.confirmStartTime && row.confirmEndTime && shiftTimeToMinutes(row.confirmEndTime) < shiftTimeToMinutes(row.confirmStartTime)) return A.toast(`${label}: نهاية بصمة التأكيد قبل بدايتها`, 'error');
            }
            try {
                if (shift) await A.put('/collections/workShifts/' + shift.id, { name, groupName, periods: rows });
                else await A.post('/collections/workShifts', { name, groupName, periods: rows });
                modal.close(); A.toast('تم حفظ الدوام'); await A.refresh();
            } catch (err) { A.toast(err.message, 'error'); }
        };
    }

    async function orgDelete(collection, id, name) {
        if (!(await A.confirm({ title: 'تأكيد الحذف', message: `هل تريد حذف «${h(name || '')}»؟`, danger: true, confirmLabel: 'حذف' }))) return;
        try { await A.del(`/collections/${collection}/${id}`); A.toast('تم الحذف'); await A.refresh(); }
        catch (err) { A.toast(err.message, 'error'); }
    }

    // ═══════════════════════════════════════════════════════════
    // الحضور والبصمة
    // ═══════════════════════════════════════════════════════════
    function openCorrectionModal(empId, date, onDone) {
        A.formModal({
            title: 'معالجة ذكية للبصمة والحضور',
            size: 'lg',
            gridClass: 'form-grid-3',
            fields: [
                { key: 'scopeType', label: 'نوع المعالجة', type: 'select', required: true, options: [
                    { value: 'employee', label: 'موظف واحد' },
                    { value: 'branch', label: 'فرع / كل الفروع' }
                ] },
                { key: 'empId', label: 'الموظف', type: 'select', options: [{ value: '', label: 'اختر موظفًا' }, ...A.options.employees()], placeholder: 'اختر موظفًا' },
                { key: 'branchId', label: 'الفرع', type: 'select', options: [{ value: '', label: 'كل الفروع' }, ...A.options.branches()] },
                { key: 'from', label: 'من تاريخ', type: 'date', required: true },
                { key: 'to', label: 'إلى تاريخ', type: 'date', required: true },
                { type: 'html', html: '<div id="processingShiftTable"><div class="small muted">اختر موظفًا أو فرعًا لعرض الدوام والفترات.</div></div>' },
                { key: 'status', label: 'حالة المعالجة', type: 'select', required: true, options: [
                    { value: 'present', label: 'حاضر — إلغاء دقائق التأخير' },
                    { value: 'late', label: 'حاضر — احتساب دقائق التأخير والخصم' },
                    { value: 'half_day', label: 'نصف يوم' },
                    { value: 'absent', label: 'غياب' },
                    { value: 'leave', label: 'إجازة' },
                    { value: 'remote', label: 'عمل عن بعد' },
                    { value: 'task', label: 'مهمة عمل' },
                    { value: 'missing_punch', label: 'بصمة ناقصة / يحتاج مراجعة' },
                    { value: 'weekend', label: 'عطلة أسبوعية' },
                    { value: 'holiday', label: 'عطلة رسمية' }
                ] },
                { key: 'lateAction', label: 'معالجة التأخير', type: 'select', options: [
                    { value: 'deduct', label: 'احتساب خصم التأخير' },
                    { value: 'excuse', label: 'إلغاء / إعفاء التأخير' },
                    { value: 'convert', label: 'تحويل التأخير إلى رصيد إجازة' }
                ] },
                { key: 'leaveTypeId', label: 'نوع الإجازة', type: 'select', options: A.options.leaves(), placeholder: 'حسب الإعداد الافتراضي للموظف عند التحويل' },
                { key: 'lateConversionLeaveTypeId', label: 'الإجازة المستلمة لتحويل التأخير', type: 'select', options: A.options.leaves(), placeholder: 'افتراضي الموظف ثم إعدادات النظام' },
                { key: 'taskId', label: 'المهمة', type: 'select', options: (A.state.data.tasks || []).map(t => ({ value: t.id, label: t.title || t.taskCode || t.id })) },
                { key: 'checkIn', label: 'وقت الحضور', type: 'time' },
                { key: 'checkOut', label: 'وقت الانصراف', type: 'time' },
                { key: 'dayPortion', label: 'نسبة اليوم', type: 'select', options: [{ value: '1', label: 'يوم كامل' }, { value: '0.5', label: 'نصف يوم' }, { value: '0.25', label: 'ربع يوم' }] },
                { key: 'reason', label: 'سبب المعالجة', type: 'textarea', full: true, help: 'سيتم إنشاء المعالجة وتدقيقها وفحصها مع الدوام والفترات وبصمات اليوم.' }
            ],
            values: {
                scopeType: 'employee', empId: empId || '', branchId: '', from: date || A.today(), to: date || A.today(),
                periodName: '', status: 'present', lateAction: 'excuse', dayPortion: '1',
                checkIn: '', checkOut: ''
            },
            submitLabel: 'معاينة ثم تنفيذ المعالجة',
            onOpen: (root, close, form) => {
                const scopeEl = form.querySelector('[name="scopeType"]');
                const empEl = form.querySelector('[name="empId"]');
                const branchEl = form.querySelector('[name="branchId"]');
                const fromEl = form.querySelector('[name="from"]');
                const toEl = form.querySelector('[name="to"]');
                const tableBox = form.querySelector('#processingShiftTable');
                const checkInEl = form.querySelector('[name="checkIn"]');
                const checkOutEl = form.querySelector('[name="checkOut"]');
                let selectedPeriod = '';

                const hideField = el => {
                    if (!el) return;
                    const box = el.closest('.field');
                    if (box) box.classList.toggle('hidden', true);
                };
                const showField = el => {
                    if (!el) return;
                    const box = el.closest('.field');
                    if (box) box.classList.toggle('hidden', false);
                };

                const refreshScope = () => {
                    const employeeMode = scopeEl && scopeEl.value === 'employee';
                    if (employeeMode) {
                        showField(empEl); hideField(branchEl);
                        if (branchEl) branchEl.value = '';
                    } else {
                        hideField(empEl); showField(branchEl);
                        if (empEl) empEl.value = '';
                    }
                    refreshShiftPreview();
                };

                const refreshShiftPreview = async () => {
                    if (!tableBox) return;
                    const employeeMode = scopeEl && scopeEl.value === 'employee';
                    const employeeId = employeeMode && empEl ? empEl.value : '';
                    const branchId = !employeeMode && branchEl ? branchEl.value : '';
                    if (checkInEl) checkInEl.value = '';
                    if (checkOutEl) checkOutEl.value = '';
                    if (employeeMode && !employeeId) {
                        tableBox.innerHTML = '<div class="small muted">اختر موظفًا لعرض دوام الموظف وفترات الدوام.</div>';
                        selectedPeriod = '';
                        return;
                    }
                    tableBox.innerHTML = '<div class="small muted">جارٍ عرض الدوام والفترات…</div>';
                    try {
                        const preview = await A.post('/attendance/processing-preview', {
                            scopeType: employeeMode ? 'employee' : 'branch',
                            employeeId,
                            branchId,
                            from: fromEl ? fromEl.value : A.today(),
                            to: toEl ? toEl.value : A.today()
                        });
                        const rows = preview.data || [];
                        if (!rows.length) {
                            tableBox.innerHTML = '<div class="small muted">لا توجد أيام مطابقة للفترة المحددة.</div>';
                            selectedPeriod = '';
                            return;
                        }
                        const uniquePeriods = new Map();
                        for (const row of rows) {
                            for (const period of (row.shiftPeriods || [])) {
                                const name = period.name || 'فترة';
                                if (!uniquePeriods.has(name)) uniquePeriods.set(name, period);
                            }
                        }
                        const periodOptions = ['كل الفترات', ...Array.from(uniquePeriods.keys())]
                            .map(name => `<label class="period-choice"><input type="radio" name="processingPeriodChoice" value="${h(name === 'كل الفترات' ? '' : name)}" ${!selectedPeriod && name === 'كل الفترات' ? 'checked' : (selectedPeriod === name ? 'checked' : '')}> ${h(name)}</label>`).join('');
                        const grouped = new Map();
                        for (const row of rows) {
                            const key = `${row.empId}|${row.shiftName || 'بدون دوام'}`;
                            if (!grouped.has(key)) grouped.set(key, { employeeName: row.employeeName, shiftName: row.shiftName || 'بدون دوام', periods: row.shiftPeriods || [], status: row.status, count: 0, presentDays: 0, absentDays: 0, shiftCheckIn: row.shiftCheckIn || '', shiftCheckOut: row.shiftCheckOut || '' });
                            const item = grouped.get(key);
                            item.count += 1;
                            if (['present', 'late', 'remote', 'task', 'half_day'].includes(row.status)) item.presentDays += 1;
                            if (row.status === 'absent') item.absentDays += 1;
                        }
                        const firstTimes = rows.find(r => r.shiftCheckIn || r.shiftCheckOut);
                        if (checkInEl && firstTimes && firstTimes.shiftCheckIn) checkInEl.value = firstTimes.shiftCheckIn;
                        if (checkOutEl && firstTimes && firstTimes.shiftCheckOut) checkOutEl.value = firstTimes.shiftCheckOut;
                        const tableRows = Array.from(grouped.values()).map(item => `
                            <tr><td>${h(item.employeeName)}</td><td>${h(item.shiftName)}</td><td>${(item.periods || []).map(p => `<span class="badge" style="margin:2px">${h(p.name || 'فترة')}: ${h(p.statusLabel || (p.in || p.out ? 'حاضر' : '—'))}</span>`).join('') || '—'}</td><td>${item.presentDays}</td><td>${item.absentDays}</td><td>${item.count}</td></tr>`).join('');
                        tableBox.innerHTML = `<div class="processing-period-box"><div class="toolbar" style="padding:0 0 8px;border:0"><strong>جدول الدوام والفترات</strong><span class="grow"></span><span class="small muted">${rows.length} يومًا معروضًا</span></div><div class="table-wrap"><table class="data"><thead><tr><th>الموظف</th><th>الدوام</th><th>الفترات والحالات</th><th>حضور</th><th>غياب</th><th>الأيام</th></tr></thead><tbody>${tableRows}</tbody></table></div><div class="period-choice-row"><strong>تطبيق المعالجة على:</strong>${periodOptions}</div></div>`;
                        tableBox.querySelectorAll('[name="processingPeriodChoice"]').forEach(radio => {
                            radio.onchange = () => { selectedPeriod = radio.value; };
                        });
                        tableBox.dataset.selectedPeriod = selectedPeriod;
                    } catch (err) {
                        tableBox.innerHTML = `<div class="alert danger"><div>${h(err.message || 'تعذر تحميل جدول الدوام')}</div></div>`;
                    }
                };

                if (scopeEl) scopeEl.onchange = refreshScope;
                if (empEl) empEl.onchange = refreshShiftPreview;
                if (branchEl) branchEl.onchange = refreshShiftPreview;
                if (fromEl) fromEl.onchange = refreshShiftPreview;
                if (toEl) toEl.onchange = refreshShiftPreview;
                refreshScope();
            },
            onSubmit: async (data, { form }) => {
                const scopeEmployee = data.scopeType === 'employee';
                if (scopeEmployee && !data.empId) throw new Error('اختر موظفًا للمعالجة أو اختر نوع المعالجة «فرع / كل الفروع»');
                const preview = await A.post('/attendance/processing-preview', {
                    scopeType: data.scopeType,
                    employeeId: scopeEmployee ? data.empId : '',
                    branchId: data.branchId || '',
                    from: data.from,
                    to: data.to
                });
                const previewRows = preview.data || [];
                if (!previewRows.length) throw new Error('لا توجد أيام حضور مطابقة للفترة المحددة');
                const checkedPeriod = form && form.querySelector('[name="processingPeriodChoice"]:checked');
                const periodName = checkedPeriod ? checkedPeriod.value : '';
                const periodLabel = periodName ? `، الفترة: ${periodName}` : '، جميع فترات الدوام';
                const scopeLabel = scopeEmployee ? `الموظف: ${A.employeeName(data.empId)}` : (data.branchId ? `الفرع: ${A.branchName(data.branchId)}` : 'كل الفروع');
                const yes = await A.confirm({
                    title: 'تأكيد المعالجة المجمعة',
                    message: `${scopeLabel}<br>من ${A.date(data.from)} إلى ${A.date(data.to)}${periodLabel}<br>عدد الأيام المرصودة: ${previewRows.length}<br>هل تريد تنفيذ المعالجة؟`
                });
                if (!yes) return;
                await A.post('/attendance/corrections/batch', {
                    ...data,
                    employeeId: scopeEmployee ? data.empId : '',
                    branchId: data.branchId || '',
                    periodName,
                    lateConversionLeaveTypeId: data.lateConversionLeaveTypeId || data.leaveTypeId || ''
                });
                A.closeModal(); A.toast('تمت المعالجة المجمعة بنجاح'); if (onDone) onDone();
            }
        });
    }

    A.registerModule('attendance', {
        render: async view => {
            view.innerHTML = `<div class="card">
                ${tabsBar([{ id: 'daily', label: 'سجل الحضور' }, { id: 'punches', label: 'البصمات الخام' }, { id: 'corrections', label: 'معالجات البصمات' }, { id: 'devices', label: 'أجهزة البصمة' }], 'daily')}
                <div class="tab-pane" id="attPane"></div>
            </div>`;
            const pane = document.getElementById('attPane');
            const filters = { from: A.monthStart(), to: A.today(), employeeId: '', status: '', branchId: '', shiftId: '' };

            // نتائج التبويبات تُحفظ بعد أول تحميل: العودة إلى أي تبويب تعرضه فورًا،
            // وبيانات التبويبات الأخرى تُحمّل في الخلفية بعد فتح الشاشة.
            const store = { daily: new Map(), punches: null, corrections: null, devices: null };
            const dailyPending = new Map();
            let pendingPunches = null;
            let pendingCorrections = null;
            let pendingDevices = null;
            let paintSeq = 0;
            const startPaint = () => ++paintSeq;
            const paint = (token, html) => { if (token === paintSeq) pane.innerHTML = html; };
            const paintError = (token, err) => {
                if (token === paintSeq) pane.innerHTML = `<div class="alert danger">${A.icon('alert')}<div>${h(err.message || 'تعذر تحميل البيانات')}</div></div>`;
            };
            const dailyQuery = () => `/attendance/daily?from=${filters.from}&to=${filters.to}${filters.employeeId ? '&employeeId=' + filters.employeeId : ''}${filters.status ? '&status=' + filters.status : ''}${filters.branchId ? '&branchId=' + filters.branchId : ''}${filters.shiftId ? '&shiftId=' + filters.shiftId : ''}`;
            const loadDaily = (url, force = false) => {
                if (force) store.daily.delete(url);
                if (store.daily.has(url)) return Promise.resolve();
                if (!dailyPending.has(url)) {
                    dailyPending.set(url, A.get(url)
                        .then(res => { store.daily.set(url, res.data || []); })
                        .finally(() => { dailyPending.delete(url); }));
                }
                return dailyPending.get(url);
            };
            const loadPunches = (force = false) => {
                if (force) { store.punches = null; pendingPunches = null; }
                if (store.punches) return Promise.resolve();
                if (!pendingPunches) {
                    pendingPunches = A.get('/collections/attendanceRecords')
                        .then(res => { store.punches = res.data || []; })
                        .finally(() => { pendingPunches = null; });
                }
                return pendingPunches;
            };
            const loadCorrections = (force = false) => {
                if (force) { store.corrections = null; pendingCorrections = null; }
                if (store.corrections) return Promise.resolve();
                if (!pendingCorrections) {
                    pendingCorrections = A.get('/attendance/corrections')
                        .then(res => { store.corrections = res.data || []; })
                        .finally(() => { pendingCorrections = null; });
                }
                return pendingCorrections;
            };
            const loadDevices = (force = false) => {
                if (force) { store.devices = null; pendingDevices = null; }
                if (store.devices) return Promise.resolve();
                if (!pendingDevices) {
                    pendingDevices = A.get('/collections/fingerprintDevices')
                        .then(res => { store.devices = res.data || []; })
                        .finally(() => { pendingDevices = null; });
                }
                return pendingDevices;
            };

            const renderDaily = async (force = false) => {
                const token = startPaint();
                const url = dailyQuery();
                if (!store.daily.has(url)) paint(token, A.loading());
                try { await loadDaily(url, force); } catch (err) { paintError(token, err); return; }
                if (token !== paintSeq) return;
                const rows = store.daily.get(url) || [];
                const periodCols = A.periodColumns(rows);
                const summary = {
                    present: rows.filter(r => ['present', 'late', 'missing_punch'].includes(r.status)).length,
                    absent: rows.filter(r => r.status === 'absent').length,
                    late: rows.filter(r => r.lateMinutes > 0).length,
                    ot: rows.reduce((s, r) => s + A.num(r.overtimeMinutes), 0),
                    early: rows.reduce((s, r) => s + A.num(r.earlyMinutes), 0)
                };
                const dailyBase = [
                    { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                    { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName)}</strong><br><span class="small muted">${h(A.deptName(r.departmentId))}</span>` },
                    { key: 'shiftName', label: 'الدوام', render: r => r.shiftName ? h(r.shiftName) : '—' }
                ];
                const dailyTail = [
                    { key: 'checkIn', label: 'الحضور', render: r => r.checkIn || '—' },
                    { key: 'checkOut', label: 'الانصراف', render: r => r.checkOut || '—' },
                    { key: 'lateMinutes', label: 'تأخير', align: 'left', render: r => r.lateMinutes ? `<span class="badge warning">${r.lateMinutes} د</span>` : '—' },
                    { key: 'earlyMinutes', label: 'انصراف مبكر', align: 'left', render: r => r.earlyMinutes ? `${r.earlyMinutes} د` : '—' },
                    { key: 'overtimeMinutes', label: 'إضافي', align: 'left', render: r => r.overtimeMinutes ? `<span class="badge success">${r.overtimeMinutes} د</span>` : '—' },
                    // [تعديل 2026-12-25] إظهار حالة كل فترة (غياب/حضور/تأخير) تحت حالة اليوم
                    { key: 'status', label: 'الحالة', render: r => A.badge(r.status) + (r.convertedToLeave ? ' <span class="badge purple">محوّل لإجازة</span>' : '') + (() => {
                        const slots = r.shiftPeriods || [];
                        if (!slots.length || ['correction', 'leave', 'followup'].includes(r.source)) return '';
                        const parts = slots.map(p => `${p.name || 'فترة'}: ${p.statusLabel || (p.in || p.out ? 'حاضر' : '—')}`);
                        return `<div class="small muted">${h(parts.join(' • '))}</div>`;
                    })() },
                    { key: 'source', label: 'المصدر', render: r => r.source === 'correction' ? 'تصحيح' : r.source === 'leave' ? 'إجازة' : r.source === 'fingerprint' ? 'بصمة' : r.source === 'mobile' ? 'جوال' : 'النظام' }
                ];
                const dailyCols = [...dailyBase, ...periodCols, ...dailyTail];
                const dayIndex = {};
                dailyCols.forEach((c, i) => { dayIndex[c.key] = i; });
                // صف الإجمالي في tfoot: يبقى ثابتًا أسفل الجدول ولا يتأثر بترتيب أي عمود
                const dailyFooter = dailyCols.map((c, i) => ({ content: i === 0 ? 'الإجمالي' : '', align: c.align === 'left' ? 'left' : '' }));
                dailyFooter[dayIndex.lateMinutes] = { content: A.numFmt(rows.reduce((s, r) => s + A.num(r.lateMinutes), 0)), align: 'left' };
                dailyFooter[dayIndex.earlyMinutes] = { content: A.numFmt(summary.early), align: 'left' };
                dailyFooter[dayIndex.overtimeMinutes] = { content: A.numFmt(summary.ot), align: 'left' };
                dailyFooter.push({ content: '' });
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <input type="date" id="attFrom" value="${filters.from}"><span class="small muted">إلى</span><input type="date" id="attTo" value="${filters.to}">
                        <select id="attBranch"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${filters.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <select id="attEmp"><option value="">كل الموظفين</option>${A.options.employees(filters.branchId).map(o => `<option value="${h(o.value)}" ${filters.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <select id="attStatus"><option value="">كل الحالات</option>${['present', 'late', 'absent', 'leave', 'half_day', 'missing_punch'].map(s => `<option value="${s}" ${filters.status === s ? 'selected' : ''}>${A.statusLabel(s)}</option>`).join('')}</select>
                        <select id="attShift"><option value="">كل الدوامات</option>${A.options.shifts().map(o => `<option value="${h(o.value)}" ${filters.shiftId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                        <span class="grow"></span>
                        <button class="btn btn-sm" id="attExcel">${A.icon('download')} Excel</button>
                        <button class="btn btn-sm" id="attCsv">${A.icon('download')} CSV</button>
                        <button class="btn btn-sm" id="attPdf">${A.icon('print')} طباعة / PDF</button>
                        ${A.can('attendance', 'edit') ? `<button class="btn btn-primary" id="attProcess">${A.icon('refresh')} معالجة الفترة</button><button class="btn" id="attConvert">${A.icon('exchange')} تحويل التأخير</button><button class="btn" id="attCorrect">${A.icon('plus')} معالجة بصمة</button>` : ''}
                    </div>
                    <div class="grid grid-4 mb">
                        ${kpiCard({ label: 'حضور', value: A.numFmt(summary.present), icon: 'checkCircle' })}
                        ${kpiCard({ label: 'غياب', value: A.numFmt(summary.absent), icon: 'alert', tone: 'danger' })}
                        ${kpiCard({ label: 'مرات التأخير', value: A.numFmt(summary.late), icon: 'clock', tone: 'warn' })}
                        ${kpiCard({ label: 'دقائق الإضافي', value: A.numFmt(summary.ot), icon: 'plus', tone: 'info' })}
                    </div>
                    ${A.table({
                        columns: dailyCols,
                        rows,
                        footer: dailyFooter,
                        actions: r => A.can('attendance', 'edit') ? [
                            { title: 'اعتبارها حاضر', icon: 'check', action: 'markPresent' },
                            { title: 'نصف يوم', icon: 'clock', action: 'markHalf' },
                            { title: 'معالجة', icon: 'edit', action: 'correct' }
                        ] : [],
                        empty: 'لا توجد سجلات حضور للفترة المحددة — اضغط «معالجة الفترة» لاحتسابها من البصمات'
                    })}`;
                const apply = () => {
                    filters.from = document.getElementById('attFrom').value;
                    filters.to = document.getElementById('attTo').value;
                    const branch = document.getElementById('attBranch').value;
                    const branchChanged = branch !== filters.branchId;
                    filters.branchId = branch;
                    // تغيير الفرع يصفّر الموظف: القائمة تعرض موظفي الفرع فقط
                    filters.employeeId = branchChanged ? '' : document.getElementById('attEmp').value;
                    filters.status = document.getElementById('attStatus').value;
                    filters.shiftId = document.getElementById('attShift').value;
                    renderDaily();
                };
                ['attFrom', 'attTo', 'attBranch', 'attEmp', 'attStatus', 'attShift'].forEach(id => { const el = document.getElementById(id); if (el) el.onchange = apply; });
                const processBtn = document.getElementById('attProcess');
                if (processBtn) processBtn.onclick = async () => {
                    try {
                        const result = await A.post('/attendance/process', { from: filters.from, to: filters.to });
                        A.toast(`تمت معالجة ${result.summary.days} يوم حضور`);
                        renderDaily(true);
                    } catch (err) { A.toast(err.message, 'error'); }
                };
                const convertBtn = document.getElementById('attConvert');
                if (convertBtn) convertBtn.onclick = async () => {
                    const parts = filters.from.split('-');
                    const yes = await A.confirm({ title: 'تحويل التأخير إلى إجازات', message: `سيتم احتساب التأخير المتراكم لشهر ${A.monthName(parts[1])} ${parts[0]} وتحويل ما يتجاوز الحد المعتمد في سياسة الإجازات إلى رصيد إجازة للموظف. هل تريد المتابعة؟` });
                    if (!yes) return;
                    try {
                        const result = await A.post('/attendance/late-conversion/run', { year: parts[0], month: parts[1] });
                        A.toast(result.message);
                        renderDaily(true);
                    } catch (err) { A.toast(err.message, 'error'); }
                };
                const correctBtn = document.getElementById('attCorrect');
                if (correctBtn) correctBtn.onclick = () => openCorrectionModal('', A.today(), () => renderDaily(true));
                A.bindActions({
                    markPresent: id => quickCorrection(id, rows, 'present', () => renderDaily(true)),
                    markHalf: id => quickCorrection(id, rows, 'half_day', () => renderDaily(true)),
                    correct: id => { const row = rows.find(r => r.id === id); openCorrectionModal(row.empId, row.date, () => renderDaily(true)); }
                });
                const printAttendance = () => A.printTable({
                    title: 'سجل الحضور',
                    subtitle: `${A.date(filters.from)} إلى ${A.date(filters.to)}`,
                    landscape: true,
                    filters: [
                        filters.branchId ? { label: 'الفرع', value: A.branchName(filters.branchId) } : null,
                        filters.employeeId ? { label: 'الموظف', value: A.employeeName(filters.employeeId) } : null,
                        filters.status ? { label: 'الحالة', value: A.statusLabel(filters.status) } : null,
                        filters.shiftId ? { label: 'الدوام', value: A.shiftName(filters.shiftId) } : null
                    ].filter(Boolean),
                    columns: [...dailyBase, ...dailyTail],
                    rows
                });
                const exportAttendance = format => A.downloadPost(
                    '/attendance/export',
                    { kind: 'daily', filters, format },
                    `attendance-daily.${format === 'csv' ? 'csv' : 'xlsx'}`
                ).catch(err => A.toast(err.message, 'error'));
                document.getElementById('attExcel').onclick = () => exportAttendance('xlsx');
                document.getElementById('attCsv').onclick = () => exportAttendance('csv');
                document.getElementById('attPdf').onclick = printAttendance;
            };

            const quickCorrection = async (id, rows, status, refresh) => {
                const row = rows.find(r => r.id === id);
                if (!row) return;
                const yes = await A.confirm({ title: status === 'present' ? 'اعتبار اليوم حاضرًا' : 'اعتبار اليوم نصف يوم', message: `الموظف: ${h(row.employeeName)} — التاريخ: ${A.date(row.date)}<br>سيتم إنشاء معالجة معتمدة وتحديث الحضور والراتب.` });
                if (!yes) return;
                try {
                    await A.post('/attendance/corrections', {
                        empId: row.empId, date: row.date, status,
                        checkIn: row.checkIn || '08:00', checkOut: row.checkOut || '17:00',
                        dayPortion: status === 'half_day' ? 0.5 : 1,
                        reason: 'معالجة سريعة من شاشة الحضور'
                    });
                    A.toast('تمت المعالجة'); refresh();
                } catch (err) { A.toast(err.message, 'error'); }
            };

            const renderPunches = async (force = false) => {
                const token = startPaint();
                if (!store.punches) paint(token, A.loading());
                try { await loadPunches(force); } catch (err) { paintError(token, err); return; }
                if (token !== paintSeq) return;
                const from = filters.from; const to = filters.to;
                const rows = store.punches.filter(r => {
                    const d = String(r.date || r.checkIn || r.punchTime || '').slice(0, 10);
                    return d >= from && d <= to;
                }).map(r => {
                    const emp = A.employeeById(r.empId) || {};
                    return {
                        ...r, empName: emp.name || r.employeeName || r.empId,
                        time: r.checkIn ? String(r.checkIn).slice(-8, -3) || String(r.checkIn) : (r.punchTime ? String(r.punchTime).slice(-8, -3) : ''),
                        typeLabel: r.checkOut ? 'دخول/خروج' : r.punchType === 1 ? 'خروج' : 'دخول'
                    };
                }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
                const punchCols = [
                    { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                    { key: 'empName', label: 'الموظف' },
                    { key: 'shiftName', label: 'الدوام', render: r => h(A.shiftName((A.employeeById(r.empId) || {}).shiftId)) },
                    { key: 'checkIn', label: 'الحضور', render: r => r.checkIn ? String(r.checkIn).replace('T', ' ').slice(0, 16) : '—' },
                    { key: 'checkOut', label: 'الانصراف', render: r => r.checkOut ? String(r.checkOut).replace('T', ' ').slice(0, 16) : '—' },
                    { key: 'typeLabel', label: 'النوع' },
                    { key: 'source', label: 'المصدر', render: r => A.badge(r.source === 'fingerprint' ? 'info' : r.source === 'mobile' ? 'success' : '', r.source === 'fingerprint' ? 'جهاز بصمة' : r.source === 'mobile' ? 'جوال' : r.source || 'يدوي') },
                    { key: 'deviceId', label: 'الجهاز', render: r => h(r.deviceId || '—') }
                ];
                const punchFooter = punchCols.map((c, i) => ({ content: i === 0 ? 'الإجمالي' : '', align: '' }));
                punchFooter[1] = { content: `${A.numFmt(rows.length)} بصمة`, align: '' };
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <input type="date" id="pFrom" value="${from}"><span class="small muted">إلى</span><input type="date" id="pTo" value="${to}">
                        <span class="grow"></span>
                        <span class="badge">${A.numFmt(rows.length)} بصمة</span>
                        <button class="btn btn-sm" id="pExcel">${A.icon('download')} Excel</button>
                        <button class="btn btn-sm" id="pCsv">${A.icon('download')} CSV</button>
                        <button class="btn btn-sm" id="pPdf">${A.icon('print')} طباعة / PDF</button>
                        <button class="btn" id="pRefresh">${A.icon('refresh')} تحديث</button>
                    </div>
                    ${A.table({
                        columns: punchCols, rows, footer: punchFooter, empty: 'لا توجد بصمات في الفترة المحددة'
                    })}`;
                const exportPunches = format => A.downloadPost(
                    '/attendance/export',
                    { kind: 'punches', filters: { from, to }, format },
                    `attendance-punches.${format === 'csv' ? 'csv' : 'xlsx'}`
                ).catch(err => A.toast(err.message, 'error'));
                const printPunches = () => A.printTable({
                    title: 'سجل البصمات الخام',
                    subtitle: `${A.date(from)} إلى ${A.date(to)}`,
                    landscape: true,
                    columns: punchCols,
                    rows
                });
                document.getElementById('pExcel').onclick = () => exportPunches('xlsx');
                document.getElementById('pCsv').onclick = () => exportPunches('csv');
                document.getElementById('pPdf').onclick = printPunches;
                document.getElementById('pRefresh').onclick = () => renderPunches(true);
                ['pFrom', 'pTo'].forEach(id => { document.getElementById(id).onchange = () => { filters.from = document.getElementById('pFrom').value; filters.to = document.getElementById('pTo').value; renderPunches(); }; });
            };

            const renderCorrections = async (force = false) => {
                const token = startPaint();
                if (!store.corrections) paint(token, A.loading());
                try { await loadCorrections(force); } catch (err) { paintError(token, err); return; }
                if (token !== paintSeq) return;
                const rows = store.corrections;
                pane.innerHTML = `
                    <div class="card card-pad mb">
                        <div class="toolbar" style="padding:0 0 12px;border:0">
                            <strong>${A.icon('refresh')} المعالجة الذكية للبصمات</strong>
                            <span class="grow"></span>
                            ${A.can('attendance', 'edit') ? `<button class="btn btn-primary" id="cAdd">${A.icon('plus')} معالجة موظف / فرع</button>` : ''}
                        </div>
                        <div class="toolbar" style="padding:0;border:0">
                            <input type="date" id="corrFrom" value="${filters.from}"><span class="small muted">إلى</span><input type="date" id="corrTo" value="${filters.to}">
                            <select id="corrBranch"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${filters.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                            <select id="corrEmp"><option value="">كل الموظفين</option>${A.options.employees(filters.branchId).map(o => `<option value="${h(o.value)}" ${filters.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                            <button class="btn btn-sm" id="corrPreview">${A.icon('eye')} معاينة فترات الموظفين</button>
                        </div>
                        <div id="corrPreviewBox" class="mt"></div>
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                            { key: 'employeeName', label: 'الموظف', render: r => h(r.employeeName || A.employeeName(r.empId)) },
                            { key: 'status', label: 'المعالجة', render: r => A.badge(r.status === 'present' ? 'present' : r.status === 'absent' ? 'absent' : r.status === 'leave' ? 'leave' : r.status === 'half_day' ? 'half_day' : r.status === 'remote' ? 'remote' : r.status === 'task' ? 'task' : 'present') },
                            { key: 'periodName', label: 'الفترة', render: r => h(r.periodName || 'كل الفترات') },
                            { key: 'lateAction', label: 'التأخير', render: r => r.lateAction === 'convert' ? 'تحويل لإجازة' : r.lateAction === 'excuse' ? 'إلغاء التأخير' : r.lateAction === 'deduct' ? 'احتساب الخصم' : '—' },
                            { key: 'checkIn', label: 'الحضور', render: r => r.checkIn || '—' },
                            { key: 'checkOut', label: 'الانصراف', render: r => r.checkOut || '—' },
                            { key: 'reason', label: 'السبب', render: r => h(r.reason || '—') },
                            { key: 'approvalStatus', label: 'الاعتماد', render: r => A.badge(r.approvalStatus === 'approved' ? 'approved' : r.approvalStatus === 'rejected' ? 'rejected' : 'pending') },
                            { key: 'requestedBy', label: 'بواسطة', render: r => h(r.requestedBy || '—') }
                        ],
                        rows,
                        actions: r => A.can('attendance', 'edit') ? [
                            ...(r.approvalStatus !== 'approved' ? [{ title: 'اعتماد', icon: 'check', action: 'approve' }] : []),
                            ...(r.approvalStatus !== 'rejected' ? [{ title: 'رفض', icon: 'xCircle', action: 'reject' }] : []),
                            { title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }
                        ] : [],
                        empty: 'لا توجد معالجات بصمات'
                    })}`;
                const add = document.getElementById('cAdd');
                if (add) add.onclick = () => openCorrectionModal('', A.today(), () => renderCorrections(true));
                const previewBtn = document.getElementById('corrPreview');
                if (previewBtn) previewBtn.onclick = async () => {
                    const frm = document.getElementById('corrFrom').value;
                    const to = document.getElementById('corrTo').value;
                    const branchId = document.getElementById('corrBranch').value;
                    const employeeId = document.getElementById('corrEmp').value;
                    const box = document.getElementById('corrPreviewBox');
                    if (!box) return;
                    box.innerHTML = A.loading();
                    try {
                        const preview = await A.post('/attendance/processing-preview', {
                            scopeType: employeeId ? 'employee' : 'branch',
                            employeeId: employeeId || '', branchId: branchId || '', from: frm, to: to
                        });
                        const rows = preview.data || [];
                        if (!rows.length) { box.innerHTML = '<div class="empty">لا توجد بيانات حضور للفترة المحددة</div>'; return; }
                        const cols = [
                            { key: 'date', label: 'التاريخ', render: r => A.date(r.date) },
                            { key: 'employeeName', label: 'الموظف' },
                            { key: 'shiftName', label: 'الدوام', render: r => h(r.shiftName || '—') },
                            { key: 'periods', label: 'فترات الدوام والحالة', render: r => (r.shiftPeriods || []).length
                                ? (r.shiftPeriods || []).map(p => `<span class="badge ${p.status === 'present' ? 'success' : p.status === 'late' ? 'warning' : ''}" style="margin:2px">${h(p.name || 'فترة')}: ${h(p.statusLabel || (p.in || p.out ? 'حاضر' : '—'))}</span>`).join('')
                                : '<span class="muted">لا توجد فترات</span>' },
                            { key: 'lateMinutes', label: 'التأخير', render: r => r.lateMinutes ? `${A.numFmt(r.lateMinutes)} د` : '—' },
                            { key: 'earlyMinutes', label: 'المبكر', render: r => r.earlyMinutes ? `${A.numFmt(r.earlyMinutes)} د` : '—' },
                            { key: 'status', label: 'حالة اليوم', render: r => A.badge(r.status) }
                        ];
                        box.innerHTML = A.table({ columns: cols, rows, empty: 'لا توجد بيانات' });
                    } catch (err) { box.innerHTML = `<div class="alert danger"><div>${h(err.message)}</div></div>`; }
                };
                A.bindActions({
                    approve: async id => { await A.put(`/attendance/corrections/${id}/approve`); A.toast('تم الاعتماد'); renderCorrections(true); },
                    reject: async id => { await A.put(`/attendance/corrections/${id}/reject`, { reason: 'رفض من شاشة الحضور' }); A.toast('تم الرفض'); renderCorrections(true); },
                    del: async id => {
                        if (!(await A.confirm({ title: 'حذف معالجة', message: 'سيتم حذف المعالجة وإعادة احتساب اليوم.', danger: true, confirmLabel: 'حذف' }))) return;
                        await A.del('/attendance/corrections/' + id); A.toast('تم الحذف'); renderCorrections(true);
                    }
                });
            };

            // ── إضافة 2026-12-14: استيراد بصمات بفترة وموظف محددين + مزامنة فورية ──
            const dayOffset = days => {
                const d = new Date(); d.setDate(d.getDate() - days);
                return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            };
            const importPresets = { month: 'من بداية الشهر إلى اليوم', year: 'من بداية السنة إلى اليوم', last30: 'آخر 30 يومًا', today: 'اليوم فقط', custom: 'فترة مخصصة' };
            const presetRange = key => ({
                month: [A.monthStart(), A.today()],
                year: [A.today().slice(0, 4) + '-01-01', A.today()],
                last30: [dayOffset(29), A.today()],
                today: [A.today(), A.today()]
            })[key] || null;
            const pullDevice = (id, body) => A.post(`/fingerprint/devices/${id}/pull`, body || {});
            const pullResult = res => (res && res.data) || {};

            // ── إضافة 2026-12-14: انتظار سحب طويل يعمل في الخلفية بلا تعليق الشاشة ──
            const waitForDevice = async (id, resultEl) => {
                for (let attempt = 0; attempt < 200; attempt++) {
                    await new Promise(done => setTimeout(done, 3000));
                    if (resultEl && !resultEl.isConnected) return null;
                    try {
                        const res = await A.get('/collections/fingerprintDevices');
                        const row = (res.data || []).find(d => d.id === id);
                        if (row && !row.pullRunning) { store.devices = null; return row; }
                    } catch (err) { /* أعد المحاولة في الدورة التالية */ }
                    if (resultEl) resultEl.innerHTML = 'جارٍ السحب من الجهاز… يمكنك متابعة العمل في شاشة أخرى.';
                }
                return null;
            };

            const importDialog = device => {
                const branchEmployees = A.options.employees(device.branchId);
                const employeeOptions = branchEmployees.length ? branchEmployees : A.options.employees();
                const modal = A.rawModal({
                    title: 'استيراد بصمات — ' + (device.name || device.deviceIp), size: 'md',
                    body: `<div class="form-grid">
                        <div class="field full"><label>الفترة</label><select id="impPreset">${Object.entries(importPresets).map(([v, l]) => `<option value="${v}" ${v === 'month' ? 'selected' : ''}>${h(l)}</option>`).join('')}</select></div>
                        <div class="field"><label>من تاريخ</label><input type="date" id="impFrom" value="${A.monthStart()}"></div>
                        <div class="field"><label>إلى تاريخ</label><input type="date" id="impTo" value="${A.today()}"></div>
                        <div class="field full"><label>الموظف (اختياري)</label><select id="impEmp"><option value="">كل الموظفين</option>${employeeOptions.map(o => `<option value="${h(o.value)}">${h(o.label)}</option>`).join('')}</select><div class="help">قائمة موظفي فرع الجهاز فقط: ${h(A.branchName(device.branchId) || 'كل الفروع')}</div></div>
                        <div class="full small muted" id="impResult">يُقرأ من الجهاز ويُضاف الجديد فقط — لا تكرار.</div>
                    </div>`,
                    footer: `<button class="btn btn-primary" id="impGo">${A.icon('download')} سحب البصمات</button><button class="btn" data-close>إغلاق</button>`
                });
                const from = modal.querySelector('#impFrom');
                const to = modal.querySelector('#impTo');
                const resultEl = modal.querySelector('#impResult');
                const go = modal.querySelector('#impGo');
                modal.querySelector('#impPreset').onchange = event => {
                    const range = presetRange(event.target.value);
                    if (range) { from.value = range[0]; to.value = range[1]; }
                };
                go.onclick = async () => {
                    if (!from.value || !to.value) { resultEl.innerHTML = '<span style="color:var(--danger)">حدّد التاريخين</span>'; return; }
                    go.disabled = true;
                    resultEl.innerHTML = 'جارٍ القراءة من الجهاز… الفترة الطويلة قد تستغرق دقائق.';
                    try {
                        const background = from.value !== to.value;
                        const r = await pullDevice(device.id, { fromDate: from.value, toDate: to.value,
                            employee: modal.querySelector('#impEmp').value, background });
                        if (pullResult(r).queued) {
                            resultEl.innerHTML = `<div class="alert success">${h(r.message || 'بدأ السحب')}</div>`;
                            A.toast('بدأ السحب في الخلفية — يمكنك متابعة العمل');
                            const row = await waitForDevice(device.id, resultEl);
                            if (!row) { resultEl.innerHTML = '<div class="alert danger">لم تنته العملية بعد — راجع عمود آخر سحب في الجدول.</div>'; return; }
                            resultEl.innerHTML = `<div class="alert ${row.lastPullStatus === 'error' ? 'danger' : 'success'}">${h(row.lastPullMessage || 'انتهى السحب')}</div>`;
                        } else {
                            const d = pullResult(r);
                            resultEl.innerHTML = `<div class="alert success">${h(r.message || 'تم السحب')}</div><div class="small muted">فُحصت ${A.numFmt(d.total)} • جديد ${A.numFmt(d.added)} • متجاهل ${A.numFmt(d.skipped)}</div>`;
                        }
                        store.punches = null; store.daily.clear();
                        loadDevices(true); renderDevices(true);
                    } catch (err) { resultEl.innerHTML = `<div class="alert danger">${h(err.message)}</div>`; }
                    finally { go.disabled = false; }
                };
            };

            // مزامنة فورية: أثناء فتح الشاشة يُسأل الجهاز كل 12 ثانية عن بصمات جديدة
            let liveTimer = null;
            const stopLiveSync = () => { if (liveTimer) clearInterval(liveTimer); liveTimer = null; };
            const startLiveSync = (rows, pane) => {
                stopLiveSync();
                const devices = (rows || []).filter(d => d.syncMode === 'direct' && d.enabled !== false && d.liveSync !== false && !d.pullRunning);
                if (!devices.length) return;
                liveTimer = setInterval(async () => {
                    if (!pane.isConnected) { stopLiveSync(); return; }
                    let added = 0;
                    for (const d of devices) {
                        try { added += A.num(pullResult(await pullDevice(d.id)).added); } catch (err) { /* صامت: يظهر الخطأ في عمود الحالة */ }
                    }
                    if (added) {
                        A.toast(`وصلت ${A.numFmt(added)} بصمة جديدة`);
                        store.punches = null; store.daily.clear();
                        loadDevices(true); renderDevices(true);
                    }
                }, 12000);
            };

            const renderDevices = async (force = false) => {
                const token = startPaint();
                if (!store.devices) paint(token, A.loading());
                try { await loadDevices(force); } catch (err) { paintError(token, err); return; }
                if (token !== paintSeq) return;
                const rows = store.devices;
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <div class="alert" style="flex:1">${A.icon('router')}<div><strong>طريقتان للربط:</strong> (١) تطبيق الوسيط في الفرع يدفع البصمات إلى النظام كما هو معمول الآن، أو (٢) السحب المباشر: يقرأ السيرفر البصمات من الجهاز عبر عنوان IP محلي/ثابت أو VPN والمنفذ 4370. اختر الطريقة داخل بيانات كل جهاز.</div></div>
                        <button class="btn btn-primary" id="devAdd">${A.icon('plus')} جهاز</button>
                    </div>
                    ${A.table({
                        /* ───── الكود الأصلي (معطّل) — أعمد البيان القديمة ─────
                        columns: [
                            { key: 'name', label: 'الجهاز', render: d => `<strong>${h(d.name || d.deviceIp)}</strong><br><span class="small muted">${h(d.deviceType || '')}</span>` },
                            { key: 'branchName', label: 'الفرع', render: d => h(A.branchName(d.branchId)) },
                            { key: 'deviceIp', label: 'IP', render: d => `<span dir="ltr">${h(d.deviceIp)}:${h(d.devicePort || 4370)}</span>` },
                            { key: 'status', label: 'الحالة', render: d => A.badge(d.status === 'online' ? 'active' : 'inactive', d.status === 'online' ? 'متصل' : 'غير متصل') },
                            { key: 'lastSeen', label: 'آخر اتصال', render: d => d.lastSeen ? A.dateTime(d.lastSeen) : '—' },
                            { key: 'totalRecords', label: 'سجلات', align: 'left', render: d => A.numFmt(d.totalRecords) }
                        ],
                        rows,
                        actions: d => [
                            { title: 'اختبار', icon: 'refresh', action: 'test' },
                            { title: 'تعديل', icon: 'edit', action: 'edit' },
                            { title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }
                        ],
                        empty: 'لم تُسجّل أجهزة بصمة بعد'
                        ───── نهاية الكود الأصلي ───── */
                        // ── إضافة 2026-12-14: أعمدة الطريقتين والاتصال المباشر ──
                        columns: [
                            { key: 'name', label: 'الجهاز', render: d => `<strong>${h(d.name || d.deviceIp)}</strong><br><span class="small muted">${h(d.deviceType || '')}</span>` },
                            { key: 'branchName', label: 'الفرع', render: d => h(A.branchName(d.branchId)) },
                            { key: 'syncMode', label: 'طريقة الربط', render: d => d.syncMode === 'direct'
                                ? `${A.badge('info', 'سحب مباشر')}${d.liveSync !== false ? ' <span class="small muted">فوري</span>' : ''}`
                                : A.badge('', 'وسيط الفرع') },
                            { key: 'address', label: 'العنوان', render: d => `<span dir="ltr">${h(d.remoteHost || d.deviceIp)}:${h(d.remotePort || d.devicePort || 4370)}</span>` },
                            { key: 'status', label: 'الحالة', render: d => A.badge(d.status === 'online' ? 'active' : 'inactive', d.status === 'online' ? 'متصل' : 'غير متصل') },
                            { key: 'lastPullAt', label: 'آخر سحب', render: d => d.lastPullAt ? A.dateTime(d.lastPullAt) : (d.lastSeen ? A.dateTime(d.lastSeen) : '—') },
                            { key: 'totalRecords', label: 'سجلات', align: 'left', render: d => A.numFmt(d.totalRecords) }
                        ],
                        rows,
                        actions: d => [
                            { title: 'اختبار الاتصال', icon: 'refresh', action: 'test' },
                            ...(d.syncMode === 'direct' ? [
                                { title: 'سحب البصمات الآن', icon: 'download', action: 'pull' },
                                { title: 'استيراد بفترة أو موظف', icon: 'filter', action: 'import' }
                            ] : []),
                            { title: 'تعديل', icon: 'edit', action: 'edit' },
                            { title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }
                        ],
                        empty: 'لم تُسجّل أجهزة بصمة بعد'
                    })}`;
                const add = document.getElementById('devAdd');
                if (add) add.onclick = () => deviceForm(null);
                A.bindActions({
                    // ── إضافة 2026-12-14: سحب فوري للبصمات من الجهاز عبر السيرفر ──
                    pull: async id => {
                        try {
                            const r = await pullDevice(id);
                            A.toast(r.message || 'تم السحب');
                            store.punches = null; store.daily.clear();
                            renderDevices(true);
                        } catch (err) { A.toast(err.message, 'error'); }
                    },
                    import: id => importDialog(rows.find(d => d.id === id)),
                    test: async id => { try { const r = await A.post(`/fingerprint/devices/${id}/test`); A.toast(r.data.message); } catch (err) { A.toast(err.message, 'error'); } },
                    edit: id => deviceForm(rows.find(d => d.id === id)),
                    del: async id => {
                        if (!(await A.confirm({ title: 'حذف جهاز', message: 'هل تريد حذف جهاز البصمة؟', danger: true, confirmLabel: 'حذف' }))) return;
                        await A.del('/collections/fingerprintDevices/' + id); A.toast('تم الحذف'); renderDevices(true);
                    }
                });
                startLiveSync(rows, pane);
            };
            /* ───── الكود الأصلي لنموذج الجهاز (معطّل) — محفوظ للرجوع إليه ─────
            const deviceForm = device => A.formModal({
                title: device ? 'تعديل جهاز' : 'جهاز بصمة جديد',
                fields: [
                    { key: 'name', label: 'اسم الجهاز', required: true },
                    { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), required: true },
                    { key: 'deviceIp', label: 'عنوان IP', required: true },
                    { key: 'devicePort', label: 'المنفذ', type: 'number', default: 4370 },
                    { key: 'deviceType', label: 'النوع', type: 'select', options: ['zkteco', 'hikvision', 'anviz', 'suprema', 'other'].map(v => ({ value: v, label: v })) },
                    { key: 'syncMode', label: 'طريقة المزامنة', type: 'select', options: [{ value: 'push', label: 'Push تلقائي' }, { value: 'manual', label: 'يدوي' }] },
                    { key: 'enabled', label: 'مفعّل', type: 'checkbox', default: true }
                ],
                values: device || { deviceType: 'zkteco', devicePort: 4370, syncMode: 'push', enabled: true },
                onSubmit: async data => {
                    if (device) await A.put('/collections/fingerprintDevices/' + device.id, data);
                    else await A.post('/collections/fingerprintDevices', { ...data, status: 'offline' });
                    A.closeModal(); A.toast('تم حفظ الجهاز'); renderDevices(true);
                }
            });
            ───── نهاية الكود الأصلي ───── */

            // ── إضافة 2026-12-14: نموذج الجهاز يدعم طريقتين للربط ──
            const deviceForm = device => A.formModal({
                title: device ? 'تعديل جهاز' : 'جهاز بصمة جديد',
                fields: [
                    { key: 'name', label: 'اسم الجهاز', required: true },
                    { key: 'branchId', label: 'الفرع', type: 'select', options: A.options.branches(), required: true },
                    { key: 'deviceType', label: 'النوع', type: 'select', options: ['zkteco', 'hikvision', 'anviz', 'suprema', 'other'].map(v => ({ value: v, label: v })) },
                    { key: 'syncMode', label: 'طريقة الربط بالنظام', type: 'select', options: [
                        { value: 'push', label: '١) تطبيق الوسيط في الفرع (الطريقة الحالية)' },
                        { value: 'direct', label: '٢) سحب مباشر من السيرفر (بدون وسيط)' }
                    ], help: 'الطريقة الحالية تبقى تعمل كما هي. اختر السحب المباشر لربط الجهاز بنفسه عبر الشبكة.' },
                    { key: 'deviceIp', label: 'عنوان IP المحلي للجهاز', help: 'مثال: 192.168.0.14' },
                    { key: 'devicePort', label: 'منفذ الجهاز المحلي', type: 'number', default: 4370 },
                    { key: 'remoteHost', label: 'عنوان VPN أو IP الثابت (اختياري)', help: 'إن كان الفرع بعيدًا: عنوان الجهاز عبر VPN أو عنوان الفرع الثابت' },
                    { key: 'remotePort', label: 'منفذ IP الثابت / تمرير المنفذ (اختياري)', type: 'number' },
                    { key: 'devicePassword', label: 'كلمة مرور الاتصال بالجهاز (Comm Key)', help: 'اتركها فارغة إن لم يكن للجهاز كلمة مرور' },
                    { key: 'transport', label: 'نوع النقل', type: 'select', options: [{ value: 'udp', label: 'UDP (الأكثر شيوعًا)' }, { value: 'tcp', label: 'TCP' }] },
                    { key: 'pullEnabled', label: 'سحب تلقائي مجدول', type: 'checkbox', default: true },
                    { key: 'liveSync', label: 'مزامنة فورية (تظهر البصمة خلال دقيقة)', type: 'checkbox', default: true },
                    { key: 'enabled', label: 'مفعّل', type: 'checkbox', default: true },
                    { type: 'section', label: 'استيراد بصمات سابقة', icon: 'download' },
                    { type: 'html', html: '<div class="small muted">يُستورد مرة واحدة عند الحفظ. الافتراضي من بداية الشهر إلى اليوم — غيّره لأي فترة أطول.</div>' },
                    { key: 'importFrom', label: 'من تاريخ', type: 'date', default: A.monthStart() },
                    { key: 'importTo', label: 'إلى تاريخ', type: 'date', default: A.today() },
                    { key: 'importEmployee', label: 'موظف محدد (اختياري)', type: 'select', placeholder: 'كل الموظفين', options: A.options.employees(device ? device.branchId : '') }
                ],
                values: device || { deviceType: 'zkteco', devicePort: 4370, syncMode: 'push', transport: 'udp',
                    pullEnabled: true, liveSync: true, enabled: true },
                onSubmit: async (data, { close }) => {
                    const payload = { ...data, devicePort: A.num(data.devicePort) || 4370, remotePort: A.num(data.remotePort) || 0 };
                    const range = { from: data.importFrom, to: data.importTo, employee: data.importEmployee };
                    ['importFrom', 'importTo', 'importEmployee'].forEach(key => delete payload[key]);
                    let savedId = device ? device.id : '';
                    if (device) await A.put('/collections/fingerprintDevices/' + device.id, payload);
                    else {
                        const res = await A.post('/collections/fingerprintDevices', { ...payload, status: 'offline' });
                        savedId = ((res && res.data) || {}).id || '';
                    }
                    close();
                    A.toast('تم حفظ الجهاز');
                    renderDevices(true);
                    if (payload.syncMode === 'direct' && savedId && range.from && range.to) {
                        A.toast('جارٍ استيراد البصمات…', 'warning');
                        try {
                            // الفترة الطويلة تعمل في الخلفية حتى لا تتجمد الشاشة
                            const r = await pullDevice(savedId, { fromDate: range.from, toDate: range.to,
                                employee: range.employee, background: range.from !== range.to });
                            A.toast(r.message || 'تم الاستيراد');
                            store.punches = null; store.daily.clear();
                            renderDevices(true);
                        } catch (err) { A.toast(err.message, 'error'); }
                    }
                }
            });

            bindTabs(view, [], 'daily', id => {
                stopLiveSync();
                if (id === 'daily') renderDaily();
                else if (id === 'punches') renderPunches();
                else if (id === 'corrections') renderCorrections();
                else renderDevices();
            });
            await renderDaily();
            // تحميل مسبق صامت لبقية التبويبات بعد ظهور الشاشة حتى تُفتح فورًا
            setTimeout(() => {
                loadPunches().catch(() => {});
                loadCorrections().catch(() => {});
                loadDevices().catch(() => {});
            }, 150);
        }
    });

    // ═══════════════════════════════════════════════════════════
    // الإجازات
    // ═══════════════════════════════════════════════════════════
    function openLeaveRequestModal(empId, onDone, request = null) {
        A.formModal({
            title: request ? 'تعديل طلب الإجازة' : 'طلب إجازة',
            size: 'lg',
            gridClass: 'form-grid-3',
            fields: [
                { key: 'employeeId', label: 'الموظف', type: 'select', options: A.options.employees(), required: true },
                { key: 'leaveTypeId', label: 'نوع الإجازة', type: 'select', options: A.options.leaves(), required: true },
                { key: 'fromDate', label: 'من تاريخ', type: 'date', required: true },
                { key: 'toDate', label: 'إلى تاريخ', type: 'date', required: true },
                { key: 'dayPortion', label: 'المدة', type: 'select', options: [{ value: '1', label: 'يوم كامل' }, { value: '0.5', label: 'نصف يوم' }] },
                { key: 'fromTime', label: 'من وقت', type: 'time' },
                { key: 'toTime', label: 'إلى وقت', type: 'time' },
                { type: 'html', html: '<div id="leaveHoursPreview" class="leave-hours-preview"></div>' },
                { key: 'reason', label: 'السبب / ملاحظات', type: 'textarea', full: true }
            ],
            values: request ? {
                employeeId: request.employeeId,
                leaveTypeId: request.leaveTypeId,
                fromDate: request.fromDate,
                toDate: request.toDate,
                dayPortion: String(request.dayPortion || 1),
                fromTime: request.fromTime || '', toTime: request.toTime || '',
                reason: request.reason || ''
            } : { employeeId: empId, fromDate: A.today(), toDate: A.today(), dayPortion: '1', fromTime: '', toTime: '', reason: '' },
            submitLabel: request ? 'حفظ التعديل وتحديث المتعلقات' : 'إرسال الطلب',
            onOpen: (root, close, form) => {
                const empEl = form.querySelector('[name="employeeId"]');
                const typeEl = form.querySelector('[name="leaveTypeId"]');
                const fromTimeEl = form.querySelector('[name="fromTime"]');
                const toTimeEl = form.querySelector('[name="toTime"]');
                const preview = form.querySelector('#leaveHoursPreview');

                // يحدد الإجازة الجزئية/الساعية حتى لو غاب unitMode أو اختلف اسم النوع في قاعدة الإنتاج.
                const isPartialLeaveType = type => {
                    if (!type) return false;
                    const mode = String(type.unitMode || type.leaveUnit || '').trim().toLowerCase();
                    if (['hours', 'partial_hours', 'time', 'hourly', 'partial'].includes(mode)) return true;
                    const category = String(type.leaveCategory || '').trim().toLowerCase();
                    if (category === 'annual_short' || category.includes('short') || category.includes('partial') || category.includes('hour')) return true;
                    const name = String(type.name || '');
                    return /(^|\s)(قصير|قصيرة|جزئي|جزئية)(?=$|\s)|بالساعات|short|partial/i.test(name);
                };
                const setTimeFieldsVisible = visible => {
                    [fromTimeEl, toTimeEl].forEach(el => {
                        if (!el) return;
                        const field = el.closest('.field') || el.parentElement;
                        if (!field) return;
                        field.classList.toggle('hidden', !visible);
                        field.style.display = visible ? '' : 'none';
                    });
                };
                const refresh = () => {
                    const type = (A.state.data.leaveTypes || []).find(t => String(t.id) === String(typeEl ? typeEl.value : '')) || {};
                    const emp = empEl ? A.employeeById(empEl.value) : null;
                    const partial = isPartialLeaveType(type);
                    setTimeFieldsVisible(partial);
                    if (partial) {
                        const shift = emp ? (A.state.data.workShifts || []).find(s => s.id === emp.shiftId) : null;
                        const periods = shift && Array.isArray(shift.periods) ? shift.periods : [];
                        if (fromTimeEl && !fromTimeEl.value) {
                            fromTimeEl.value = (periods[0] && periods[0].startTime) || '08:00';
                        }
                        if (toTimeEl && !toTimeEl.value) {
                            toTimeEl.value = (periods[0] && periods[0].endTime) || '17:00';
                        }
                    }
                    if (!partial) {
                        if (preview) preview.innerHTML = '';
                        return;
                    }
                    const start = fromTimeEl ? fromTimeEl.value : '';
                    const end = toTimeEl ? toTimeEl.value : '';
                    let minutes = 0;
                    if (start && end) {
                        const [sh, sm] = start.split(':').map(Number);
                        const [eh, em] = end.split(':').map(Number);
                        let diff = (eh * 60 + em) - (sh * 60 + sm);
                        if (diff < 0) diff += 1440;
                        minutes = diff;
                    }
                    const workMinutes = emp && emp.effectivePayrollSettings && emp.effectivePayrollSettings.workMinutesPerDay
                        ? A.num(emp.effectivePayrollSettings.workMinutesPerDay)
                        : A.num((A.state.data.payrollSettings || {}).workMinutesPerDay, 480);
                    const workHours = workMinutes / 60 || 8;
                    const hours = minutes / 60;
                    const days = workHours ? hours / workHours : 0;
                    if (preview) preview.innerHTML = minutes
                        ? `<div class="alert info"><div>المدة: <strong>${hours.toFixed(2)} ساعة</strong> (${A.numFmt(minutes)} دقيقة) — تقابل <strong>${days.toFixed(3)} يومًا من الدوام</strong> وفق دوام الموظف (${workHours} ساعة/يوم).</div></div>`
                        : '<div class="small muted">اختر وقت البداية والنهاية لعرض الساعات والأيام المستهلكة.</div>';
                };
                // مستمع على مستوى النموذج يضمن التحديث مع القوائم المخصصة القابلة للبحث (تطلق change).
                form.addEventListener('change', refresh);
                form.addEventListener('input', e => {
                    const name = e.target && e.target.name;
                    if (name === 'fromTime' || name === 'toTime') refresh();
                });
                refresh();
                setTimeout(refresh, 0);
            },
            onSubmit: async data => {
                const result = request
                    ? await A.put(`/leaves/requests/${request.id}`, data)
                    : await A.post('/leaves/requests', data);
                A.closeModal(); A.toast(result.message); if (onDone) onDone();
            }
        });
    }

    // واجهة موحّدة تُستخدم في الخدمة الذاتية وطلبات الإجازات الإدارية.
    A.openLeaveRequestModal = openLeaveRequestModal;

    A.registerModule('leaves', {
        render: async view => {
            view.innerHTML = `<div class="card">
                ${tabsBar([{ id: 'requests', label: 'طلبات الإجازات' }, { id: 'balances', label: 'الأرصدة' }, { id: 'types', label: 'أنواع الإجازات' }, { id: 'policy', label: 'السياسات والاستحقاق' }], 'requests')}
                <div class="tab-pane" id="leavePane"></div>
            </div>`;
            const pane = document.getElementById('leavePane');

            // [إضافة 2026-12-30] فلاتر واجهة الإجازات (الطلبات والأرصدة): الموظف/نوع الإجازة/الفرع + نطاق التاريخ للطلبات
            const currentYear = new Date().getFullYear();
            const leaveFilters = {
                requests: { employeeId: '', leaveTypeId: '', branchId: '', from: `${currentYear}-01-01`, to: A.today() },
                balances: { employeeId: '', leaveTypeId: '', branchId: '' }
            };
            const leaveEmployeeOptions = branchId => (A.state.data.employees || [])
                .filter(e => !branchId || e.branchId === branchId)
                .map(e => ({ value: e.id, label: `${e.employeeNumber ? e.employeeNumber + ' — ' : ''}${e.name}${e.status === 'terminated' ? ' (منتهي الخدمة)' : ''}` }));
            const leaveCommonFiltered = (rows, f) => rows.filter(r => {
                if (f.employeeId && r.employeeId !== f.employeeId) return false;
                if (f.leaveTypeId && r.leaveTypeId !== f.leaveTypeId) return false;
                if (f.branchId) {
                    const emp = A.employeeById(r.employeeId);
                    if (!emp || emp.branchId !== f.branchId) return false;
                }
                return true;
            });
            const leaveFilterToolbar = (prefix, f, withDates) => `
                <select id="${prefix}Branch" title="الفرع"><option value="">كل الفروع</option>${A.options.branches().map(o => `<option value="${h(o.value)}" ${f.branchId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                <select id="${prefix}Emp" title="الموظف"><option value="">كل الموظفين</option>${leaveEmployeeOptions(f.branchId).map(o => `<option value="${h(o.value)}" ${f.employeeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                <select id="${prefix}Type" title="نوع الإجازة"><option value="">كل أنواع الإجازات</option>${A.options.leaves().map(o => `<option value="${h(o.value)}" ${f.leaveTypeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select>
                ${withDates ? `<label class="small muted">من تاريخ</label><input type="date" id="${prefix}From" value="${h(f.from)}" title="من تاريخ">
                <label class="small muted">إلى تاريخ</label><input type="date" id="${prefix}To" value="${h(f.to)}" title="إلى تاريخ">` : ''}`;
            const bindLeaveFilterToolbar = (prefix, f, apply, withDates) => {
                const branchEl = document.getElementById(prefix + 'Branch');
                if (branchEl) branchEl.onchange = () => {
                    const branch = branchEl.value;
                    const branchChanged = branch !== f.branchId;
                    f.branchId = branch;
                    if (branchChanged) f.employeeId = '';
                    apply();
                };
                const empEl = document.getElementById(prefix + 'Emp');
                if (empEl) empEl.onchange = () => { f.employeeId = empEl.value; apply(); };
                const typeEl = document.getElementById(prefix + 'Type');
                if (typeEl) typeEl.onchange = () => { f.leaveTypeId = typeEl.value; apply(); };
                if (withDates) {
                    const fromEl = document.getElementById(prefix + 'From');
                    const toEl = document.getElementById(prefix + 'To');
                    if (fromEl) fromEl.onchange = () => { f.from = fromEl.value; apply(); };
                    if (toEl) toEl.onchange = () => { f.to = toEl.value; apply(); };
                }
            };

            const renderRequests = async () => {
                const f = leaveFilters.requests;
                const result = await A.get('/collections/leaveRequests');
                const allRows = (result.data || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                let rows = leaveCommonFiltered(allRows, f);
                if (f.from || f.to) {
                    rows = rows.filter(r => {
                        const start = String(r.fromDate || r.createdAt || '').slice(0, 10);
                        const end = String(r.toDate || r.fromDate || r.createdAt || '').slice(0, 10);
                        if (!start && !end) return false;
                        if (f.from && end && end < f.from) return false;
                        if (f.to && start && start > f.to) return false;
                        return true;
                    });
                }
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        ${leaveFilterToolbar('lr', f, true)}
                        <span class="grow"></span>
                        ${A.can('leaves', 'add') ? `<button class="btn btn-primary" id="leaveAdd">${A.icon('plus')} طلب إجازة</button>` : ''}
                    </div>
                    <div class="small muted" style="padding:0 0 10px">${A.numFmt(rows.filter(r => r.status === 'pending').length)} طلب معلق من ${A.numFmt(rows.length)} طلب${rows.length !== allRows.length ? ` (عرض ${A.numFmt(rows.length)} من أصل ${A.numFmt(allRows.length)})` : ''}</div>
                    ${A.table({
                        columns: [
                            { key: 'employeeId', label: 'الموظف', render: r => `<strong>${h(A.employeeName(r.employeeId))}</strong><br><span class="small muted">${h(A.deptName((A.employeeById(r.employeeId) || {}).departmentId))}</span>` },
                            { key: 'leaveTypeId', label: 'النوع', render: r => h(A.leaveTypeName(r.leaveTypeId)) },
                            { key: 'fromDate', label: 'من', render: r => A.date(r.fromDate) },
                            { key: 'toDate', label: 'إلى', render: r => A.date(r.toDate) },
                            { key: 'days', label: 'الأيام', align: 'left', render: r => A.numFmt(r.days, 1) },
                            { key: 'deductedHours', label: 'الساعات المستهلكة', align: 'left', render: r => r.deductedHours !== undefined ? `${A.numFmt(r.deductedHours, 2)} س` : '—' },
                            { key: 'fromTime', label: 'وقت البداية', render: r => r.fromTime || '—' },
                            { key: 'toTime', label: 'وقت النهاية', render: r => r.toTime || '—' },
                            { key: 'status', label: 'الحالة', render: r => A.badge(r.status) },
                            { key: 'reason', label: 'السبب', render: r => h(r.reason || '—') }
                        ],
                        rows,
                        actions: r => [
                            ...(r.status !== 'cancelled' && A.can('leaves', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                            ...(r.status === 'pending' && A.can('leaves', 'edit') ? [{ title: 'اعتماد', icon: 'check', action: 'approve' }, { title: 'رفض', icon: 'xCircle', action: 'reject', class: 'btn-danger' }] : []),
                            ...(r.status === 'approved' && A.can('leaves', 'edit') ? [{ title: 'إلغاء', icon: 'x', action: 'cancel' }] : []),
                            ...(A.can('leaves', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لا توجد طلبات إجازة'
                    })}`;
                bindLeaveFilterToolbar('lr', f, renderRequests, true);
                const add = document.getElementById('leaveAdd');
                if (add) add.onclick = () => openLeaveRequestModal((A.options.employees()[0] || {}).value, renderRequests);
                A.bindActions({
                    edit: id => {
                        const request = allRows.find(r => r.id === id);
                        if (request) openLeaveRequestModal(request.employeeId, renderRequests, request);
                    },
                    approve: async id => {
                        try { const r = await A.put(`/leaves/requests/${id}/approve`); A.toast(r.message); renderRequests(); } catch (err) { A.toast(err.message, 'error'); }
                    },
                    reject: async id => {
                        const reason = await promptReason('سبب رفض الإجازة');
                        if (reason === null) return;
                        try { await A.put(`/leaves/requests/${id}/reject`, { reason }); A.toast('تم رفض الطلب'); renderRequests(); } catch (err) { A.toast(err.message, 'error'); }
                    },
                    cancel: async id => {
                        if (!(await A.confirm({ title: 'إلغاء إجازة معتمدة', message: 'سيتم إرجاع الأيام إلى رصيد الموظف وحذفها من الحضور.', danger: true, confirmLabel: 'إلغاء الإجازة' }))) return;
                        try { await A.put(`/leaves/requests/${id}/cancel`); A.toast('تم إلغاء الإجازة وإرجاع الرصيد'); renderRequests(); } catch (err) { A.toast(err.message, 'error'); }
                    },
                    del: async id => {
                        if (!(await A.confirm({ title: 'حذف الطلب', message: 'هل تريد حذف طلب الإجازة نهائيًا؟', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/leaves/requests/' + id); A.toast('تم الحذف وتحديث الرصيد والحضور'); renderRequests(); } catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderBalances = async () => {
                const year = new Date().getFullYear();
                const f = leaveFilters.balances;
                const result = await A.get('/leaves/balances?year=' + year);
                const allRows = result.data || [];
                const rows = leaveCommonFiltered(allRows, f);
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        ${leaveFilterToolbar('lb', f, false)}
                        <span class="grow"></span>
                        ${A.can('leaves', 'edit') ? `<button class="btn" id="accrualBtn">${A.icon('refresh')} استحقاق الشهر</button><button class="btn" id="carryBtn">${A.icon('exchange')} ترحيل سنوي</button><button class="btn btn-primary" id="adjustBtn">${A.icon('edit')} تسوية رصيد</button>` : ''}
                    </div>
                    <div class="small muted" style="padding:0 0 10px">سنة ${year} — رصيد = الاستحقاق + المتراكم + المرحّل ± التسويات − المستخدم − المحوّل${rows.length !== allRows.length ? ` — عرض ${A.numFmt(rows.length)} من أصل ${A.numFmt(allRows.length)} رصيد` : ` — ${A.numFmt(allRows.length)} رصيد`}</div>
                    ${A.table({
                        columns: [
                            { key: 'employeeName', label: 'الموظف', render: r => `<strong>${h(r.employeeName)}</strong><br><span class="small muted">${h(r.employeeNumber || '')}</span>` },
                            { key: 'leaveTypeName', label: 'نوع الإجازة' },
                            { key: 'entitlement', label: 'الاستحقاق', align: 'left', render: r => A.numFmt(r.entitlement, 1) },
                            { key: 'accrued', label: 'المتراكم', align: 'left', render: r => A.numFmt(r.accrued, 1) },
                            { key: 'carried', label: 'المرحّل', align: 'left', render: r => A.numFmt(r.carried, 1) },
                            { key: 'adjusted', label: 'تسويات', align: 'left', render: r => A.numFmt(r.adjusted, 1) },
                            { key: 'used', label: 'المستخدم', align: 'left', render: r => A.numFmt(r.used, 1) },
                            { key: 'converted', label: 'محوّل من التأخير', align: 'left', render: r => `<span class="badge purple">${A.numFmt(r.converted, 1)}</span>` },
                            { key: 'entitlementHours', label: 'الرصيد بالساعات', align: 'left', render: r => A.numFmt(r.entitlementHours, 2) },
                            { key: 'usedHours', label: 'المستهلك بالساعات', align: 'left', render: r => A.numFmt(r.usedHours, 2) },
                            { key: 'balanceHours', label: 'المتبقي بالساعات', align: 'left', render: r => `<strong>${A.numFmt(r.balanceHours, 2)}</strong>` },
                            { key: 'balance', label: 'الرصيد بالأيام', align: 'left', render: r => `<strong>${A.numFmt(r.balance, 1)}</strong>` }
                        ],
                        rows,
                        empty: 'لا توجد أرصدة مطابقة للفلاتر — اضغط «استحقاق الشهر» لإنشائها'
                    })}`;
                bindLeaveFilterToolbar('lb', f, renderBalances, false);
                const accrue = document.getElementById('accrualBtn');
                if (accrue) accrue.onclick = async () => {
                    const now = new Date();
                    try { const r = await A.post('/leaves/accrue', { year: now.getFullYear(), month: now.getMonth() + 1 }); A.toast(r.message); renderBalances(); } catch (err) { A.toast(err.message, 'error'); }
                };
                const carry = document.getElementById('carryBtn');
                if (carry) carry.onclick = async () => {
                    const y = new Date().getFullYear();
                    if (!(await A.confirm({ title: 'ترحيل الأرصدة', message: `سيتم ترحيل الأرصدة المتبقية من ${y - 1} إلى ${y} حسب حدود الترحيل في سياسة الإجازات.` }))) return;
                    try { const r = await A.post('/leaves/carry-over', { fromYear: y - 1, toYear: y }); A.toast(r.message); renderBalances(); } catch (err) { A.toast(err.message, 'error'); }
                };
                const adjust = document.getElementById('adjustBtn');
                if (adjust) adjust.onclick = () => {
                    const employeeRows = (A.state.data.employees || []).filter(e => e.status !== 'terminated');
                    A.formModal({
                        title: 'تسوية رصيد إجازات',
                        size: 'lg',
                        gridClass: 'form-grid-3',
                        fields: [
                            { key: 'allEmployees', label: 'نطاق التسوية', type: 'checkbox', text: 'كل الموظفين (افتراضي)', full: true },
                            { type: 'html', html: `<div id="leaveAdjustEmployeeBox" class="leave-adjust-employee-box hidden"><div class="toolbar" style="padding:0 0 8px;border:0"><strong>اختر الموظف أو الموظفين</strong><span class="grow"></span><label class="small"><input type="checkbox" id="leaveAdjustSelectAll"> تحديد الكل</label></div><div class="leave-adjust-list">${employeeRows.map(e => `<label><input type="checkbox" name="leaveAdjustEmployee" value="${h(e.id)}"> ${h(e.name)} <span class="small muted">${h(e.employeeNumber || '')}</span></label>`).join('')}</div></div>` },
                            { key: 'leaveTypeId', label: 'نوع الإجازة', type: 'select', options: [{ value: '', label: 'اختر نوع الإجازة' }, ...A.options.leaves()], required: true },
                            { key: 'days', label: 'عدد الأيام (+ إضافة / − خصم)', type: 'number', step: '0.5', required: true },
                            { key: 'reason', label: 'سبب التسوية', type: 'textarea', full: true }
                        ],
                        values: { allEmployees: true, leaveTypeId: '', days: 1, reason: '' },
                        onOpen: (root, close, form) => {
                            const allEl = form.querySelector('[name="allEmployees"]');
                            const box = form.querySelector('#leaveAdjustEmployeeBox');
                            const selectAll = form.querySelector('#leaveAdjustSelectAll');
                            const refreshScope = () => {
                                const all = allEl ? allEl.checked : true;
                                if (box) box.classList.toggle('hidden', all);
                            };
                            if (allEl) allEl.onchange = refreshScope;
                            if (selectAll) selectAll.onchange = () => {
                                form.querySelectorAll('[name="leaveAdjustEmployee"]').forEach(el => { el.checked = selectAll.checked; });
                            };
                            refreshScope();
                        },
                        onSubmit: async (data, { form }) => {
                            const allEmployees = !!data.allEmployees;
                            const employeeIds = allEmployees ? [] : Array.from(form.querySelectorAll('[name="leaveAdjustEmployee"]:checked')).map(el => el.value);
                            if (!allEmployees && !employeeIds.length) throw new Error('اختر موظفًا واحدًا أو أكثر، أو فعّل «كل الموظفين»');
                            const r = await A.post('/leaves/adjust', { ...data, allEmployees, employeeIds, year });
                            A.closeModal(); A.toast(r.message); renderBalances();
                        }
                    });
                };
            };

            const renderTypes = async () => {
                const rows = A.state.data.leaveTypes || [];
                pane.innerHTML = `
                    <div class="toolbar" style="padding:0 0 14px;border:0">
                        <span class="small muted">الاستحقاق والترحيل والدفع لكل نوع إجازة</span><span class="grow"></span>
                        ${A.can('leaves', 'add') ? `<button class="btn btn-primary" id="typeAdd">${A.icon('plus')} نوع إجازة</button>` : ''}
                    </div>
                    ${A.table({
                        columns: [
                            { key: 'name', label: 'النوع', render: t => `<span class="badge" style="background:${h(t.color || '#0d9488')}22;color:${h(t.color || '#0d9488')}">${h(t.name)}</span>` },
                            { key: 'daysPerYear', label: 'أيام/سنة', align: 'left' },
                            { key: 'accrual', label: 'الاستحقاق', render: t => t.accrual === 'monthly' ? 'شهري' : t.accrual === 'manual' ? 'يدوي' : 'سنوي' },
                            { key: 'isPaid', label: 'مدفوعة', render: t => A.badge(t.isPaid !== false ? 'active' : 'rejected', t.isPaid !== false ? 'مدفوعة' : 'غير مدفوعة') },
                            { key: 'isCarryOver', label: 'الترحيل', render: t => t.isCarryOver ? `حتى ${A.numFmt(t.maxCarryOver)} يوم` : 'لا يترحّل' },
                            { key: 'requiresApproval', label: 'الاعتماد', render: t => t.requiresApproval !== false ? 'مطلوب' : 'تلقائي' }
                        ],
                        rows,
                        actions: t => [
                            ...(A.can('leaves', 'edit') ? [{ title: 'تعديل', icon: 'edit', action: 'edit' }] : []),
                            ...(A.can('leaves', 'delete') ? [{ title: 'حذف', icon: 'trash', action: 'del', class: 'btn-danger' }] : [])
                        ],
                        empty: 'لا توجد أنواع إجازات'
                    })}`;
                const add = document.getElementById('typeAdd');
                if (add) add.onclick = () => leaveTypeForm(null, renderTypes);
                A.bindActions({
                    edit: id => leaveTypeForm(rows.find(t => t.id === id), renderTypes),
                    del: async id => {
                        if (!(await A.confirm({ title: 'حذف نوع إجازة', message: 'لن يمكن حذف نوع مرتبط بطلبات معلقة.', danger: true, confirmLabel: 'حذف' }))) return;
                        try { await A.del('/collections/leaveTypes/' + id); A.toast('تم الحذف'); await A.refresh(); renderTypes(); } catch (err) { A.toast(err.message, 'error'); }
                    }
                });
            };

            const renderPolicy = async () => {
                const policy = A.state.data.leavePolicy || {};
                const lc = policy.lateConversion || {};
                pane.innerHTML = `
                    <form id="policyForm" class="form-grid">
                        <div class="form-section full"><h4>${A.icon('palmtree')} قواعد الإجازات</h4></div>
                        <div class="field"><label>طريقة الاستحقاق</label><select id="p_accrualMode">
                            <option value="monthly" ${policy.accrualMode === 'monthly' ? 'selected' : ''}>شهري (1/12 سنويًا)</option>
                            <option value="annual" ${policy.accrualMode === 'annual' ? 'selected' : ''}>سنوي دفعة واحدة</option>
                            <option value="manual" ${policy.accrualMode === 'manual' ? 'selected' : ''}>يدوي</option>
                        </select></div>
                        <div class="field"><label>احتساب أيام العمل فقط</label><label class="switch"><input type="checkbox" id="p_workingDaysOnly" ${policy.workingDaysOnly !== false ? 'checked' : ''}> استثناء العطلات الأسبوعية والرسمية</label></div>
                        <div class="field"><label>السماح برصيد سالب</label><label class="switch"><input type="checkbox" id="p_allowNegativeBalance" ${policy.allowNegativeBalance ? 'checked' : ''}> السماح</label></div>
                        <div class="field"><label>الحد الأقصى للرصيد السالب</label><input type="number" step="0.5" id="p_maxNegativeDays" value="${policy.maxNegativeDays || 0}"></div>
                        <div class="field"><label>ترحيل الأرصدة</label><label class="switch"><input type="checkbox" id="p_carryOverEnabled" ${policy.carryOverEnabled !== false ? 'checked' : ''}> تفعيل الترحيل السنوي</label></div>
                        <div class="field"><label>حد الترحيل الافتراضي (يوم)</label><input type="number" id="p_maxCarryOverDays" value="${policy.maxCarryOverDays || 0}"></div>
                        <div class="field"><label>دعم نصف اليوم</label><label class="switch"><input type="checkbox" id="p_halfDayEnabled" ${policy.halfDayEnabled !== false ? 'checked' : ''}> متاح</label></div>
                        <div class="field"><label>أقصى مدة طلب (يوم)</label><input type="number" id="p_maxRequestDays" value="${policy.maxRequestDays || 90}"></div>

                        <div class="form-section full"><h4>${A.icon('exchange')} تحويل ساعات التأخير إلى إجازات</h4></div>
                        <div class="form-section full" style="border:0;padding:0;margin:-6px 0 6px"><div class="alert">${A.icon('clock')}<div>عند تجاوز حد التأخير الشهري تُخصم الساعات من رصيد الإجازة المحدد للموظف (أو النوع الافتراضي) بدل الخصم المالي. تُعاد الحسابات تلقائيًا عند تشغيل التحويل لكل شهر.</div></div></div>
                        <div class="field"><label>تفعيل التحويل</label><label class="switch"><input type="checkbox" id="p_lc_enabled" ${lc.enabled !== false ? 'checked' : ''}> مفعّل</label></div>
                        <div class="field"><label>حد التأخير قبل التحويل (دقيقة/شهر)</label><input type="number" id="p_lc_threshold" value="${lc.thresholdMinutes || 120}"></div>
                        <div class="field"><label>أقل تأخير يومي قابل للتحويل (دقيقة)</label><input type="number" id="p_lc_minDaily" value="${lc.minDailyLateMinutes || 0}"><div class="help">0 = أي تأخير. الأيام الأقل من هذا الحد لا تُحوَّل.</div></div>
                        <div class="field"><label>ما يُحوَّل</label><select id="p_lc_mode">
                            <option value="excess" ${lc.mode !== 'all' ? 'selected' : ''}>الزائد عن الحد فقط</option>
                            <option value="all" ${lc.mode === 'all' ? 'selected' : ''}>كل دقائق التأخير</option>
                        </select></div>
                        <div class="field"><label>نوع الإجازة الافتراضي</label><select id="p_lc_leaveTypeId"><option value="">اختر تلقائيًا (الإجازة السنوية)</option>${A.options.leaves().map(o => `<option value="${h(o.value)}" ${lc.leaveTypeId === o.value ? 'selected' : ''}>${h(o.label)}</option>`).join('')}</select></div>
                        <div class="field"><label>سقف التحويل (ساعة/شهر)</label><input type="number" id="p_lc_maxHours" value="${lc.maxHoursPerMonth || 0}" help="0 = بدون سقف"></div>
                        <div class="field"><label>عدم الخصم المالي بعد التحويل</label><label class="switch"><input type="checkbox" id="p_lc_skipMoney" ${lc.skipMoneyDeduction !== false ? 'checked' : ''}> نعم</label></div>
                        <div class="field"><label>السماح بتخصيص نوع لكل موظف</label><label class="switch"><input type="checkbox" id="p_lc_employeeOverride" ${lc.employeeOverride !== false ? 'checked' : ''}> نعم</label></div>
                        <div class="field"><label>احتساب الانصراف المبكر ضمن التحويل</label><label class="switch"><input type="checkbox" id="p_lc_countEarly" ${lc.countEarlyDeparture !== false ? 'checked' : ''}> نعم</label></div>
                        <div class="full mt"><button type="submit" class="btn btn-primary">${A.icon('check')} حفظ سياسة الإجازات</button></div>
                    </form>`;
                document.getElementById('policyForm').onsubmit = async e => {
                    e.preventDefault();
                    const leavePolicy = {
                        accrualMode: val('p_accrualMode'), workingDaysOnly: checked('p_workingDaysOnly'),
                        allowNegativeBalance: checked('p_allowNegativeBalance'), maxNegativeDays: A.num(val('p_maxNegativeDays')),
                        carryOverEnabled: checked('p_carryOverEnabled'), maxCarryOverDays: A.num(val('p_maxCarryOverDays')),
                        halfDayEnabled: checked('p_halfDayEnabled'), maxRequestDays: A.num(val('p_maxRequestDays')),
                        lateConversion: {
                            enabled: checked('p_lc_enabled'), thresholdMinutes: A.num(val('p_lc_threshold')),
                            minDailyLateMinutes: A.num(val('p_lc_minDaily')),
                            mode: val('p_lc_mode'), leaveTypeId: val('p_lc_leaveTypeId'),
                            maxHoursPerMonth: A.num(val('p_lc_maxHours')),
                            skipMoneyDeduction: checked('p_lc_skipMoney'), employeeOverride: checked('p_lc_employeeOverride'),
                            countEarlyDeparture: checked('p_lc_countEarly')
                        }
                    };
                    try { await A.put('/payroll/settings', { leavePolicy }); A.toast('تم حفظ سياسة الإجازات'); await A.refresh(); renderPolicy(); }
                    catch (err) { A.toast(err.message, 'error'); }
                };
                const val = id => document.getElementById(id).value;
                const checked = id => document.getElementById(id).checked;
            };

            bindTabs(view, [], 'requests', id => {
                if (id === 'requests') renderRequests();
                else if (id === 'balances') renderBalances();
                else if (id === 'types') renderTypes();
                else renderPolicy();
            });
            renderRequests();
        }
    });

    function leaveTypeForm(type, onDone) {
        A.formModal({
            title: type ? 'تعديل نوع إجازة' : 'نوع إجازة جديد',
            fields: [
                { key: 'name', label: 'اسم النوع', required: true },
                { key: 'parentLeaveTypeId', label: 'الإجازة الرئيسية (للأنواع الفرعية)', type: 'select', options: [{ value: '', label: 'لا يوجد — نوع رئيسي مستقل' }, ...(A.state.data.leaveTypes || []).filter(t => t.id !== (type ? type.id : '')).map(t => ({ value: t.id, label: t.name }))] },
                { key: 'unitMode', label: 'وحدة الخصم', type: 'select', options: [{ value: 'full_day', label: 'يوم كامل وأجزاء يوم بالنسب' }, { value: 'partial_hours', label: 'ساعات ودقائق' }], required: true },
                { key: 'hoursPerWorkingDay', label: 'ساعات دوام اليوم لهذا النوع', type: 'number', step: '0.25', help: 'اتركه 0 لاستخدام ساعات الدوام الفعلية للموظف', placeholder: '0 = حسب إعدادات الموظف' },
                { key: 'deductFromParent', label: 'خصم رصيد النوع الرئيسي', type: 'checkbox', text: 'مفعّل للأنواع الفرعية' },
                { key: 'daysPerYear', label: 'الأيام المستحقة سنويًا', type: 'number', step: '0.5', required: true },
                { key: 'accrual', label: 'طريقة الاستحقاق', type: 'select', options: [{ value: 'monthly', label: 'شهري' }, { value: 'annual', label: 'سنوي' }, { value: 'manual', label: 'يدوي' }] },
                { key: 'isPaid', label: 'إجازة مدفوعة', type: 'checkbox', default: true },
                { key: 'isCarryOver', label: 'قابلة للترحيل', type: 'checkbox', default: true },
                { key: 'maxCarryOver', label: 'حد الترحيل (يوم)', type: 'number' },
                { key: 'countWeekends', label: 'احتساب عطلات الأسبوع', type: 'checkbox' },
                { key: 'requiresApproval', label: 'تحتاج اعتماد', type: 'checkbox', default: true },
                { key: 'gender', label: 'مخصصة لجنس', type: 'select', options: [{ value: '', label: 'للجميع' }, { value: 'female', label: 'إناث' }, { value: 'male', label: 'ذكور' }] },
                { key: 'color', label: 'اللون', type: 'color', default: '#0d9488' },
                { key: 'description', label: 'الوصف', type: 'textarea', full: true }
            ],
            values: type || { parentLeaveTypeId: '', unitMode: 'full_day', hoursPerWorkingDay: 0, deductFromParent: false, daysPerYear: 21, accrual: 'monthly', isPaid: true, isCarryOver: true, requiresApproval: true, color: '#0d9488' },
            onSubmit: async data => {
                data.daysPerYear = A.num(data.daysPerYear);
                data.hoursPerWorkingDay = A.num(data.hoursPerWorkingDay);
                data.deductFromParent = !!data.deductFromParent;
                if (type) await A.put('/collections/leaveTypes/' + type.id, data);
                else await A.post('/collections/leaveTypes', data);
                A.closeModal(); A.toast('تم حفظ نوع الإجازة'); await A.refresh(); if (onDone) onDone();
            }
        });
    }

    function promptReason(title) {
        return new Promise(resolve => {
            const modal = A.rawModal({
                title,
                body: `<div class="field"><label>السبب</label><textarea id="reasonInput" rows="3" placeholder="اكتب السبب..."></textarea></div>`,
                footer: `<button class="btn btn-primary" id="reasonOk">تأكيد</button><button class="btn" data-close>إلغاء</button>`
            });
            modal.querySelector('#reasonOk').onclick = () => { const value = modal.querySelector('#reasonInput').value; modal.close(); resolve(value); };
            modal.querySelector('[data-close]').onclick = () => { modal.close(); resolve(null); };
        });
    }

    // رابط عام لعرض كشف الراتب من أي مكان (يُعرّف في وحدة الرواتب)
    A.viewPayslip = A.viewPayslip || function () { A.toast('وحدة الرواتب غير محمّلة', 'error'); };
})();
