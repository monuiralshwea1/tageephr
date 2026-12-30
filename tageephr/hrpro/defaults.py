"""بيانات ومجموعات نظام Tageep HRMS (منقولة من hrpro/src/defaults.js)."""
from __future__ import annotations

import json

import frappe

COLLECTIONS = [
	"settings", "branches", "departments", "jobGrades", "users", "employees",
	"absences", "dailyFollowUps", "dailyExtras", "dailyAdvances",
	"archivedReports", "sentReports", "holidays", "workShifts",
	"leaveTypes", "contracts", "allowanceTypes", "deductionTypes",
	"employeeAllowances", "employeeDeductions", "incentives",
	"insuranceRecords", "advances", "advancePayments", "loans", "loanPayments",
	"payrollPeriods", "payslips", "attendanceRecords", "fingerprintDevices",
	"leaveRequests", "journalEntries", "salaryPayments",
	"attendanceDaily", "attendanceCorrections", "leaveBalances", "leaveLedger",
	"lateConversions", "notifications", "auditLog", "reportTemplates",
	"employeeDocuments", "payrollSettings", "leavePolicy", "documentTypes",
	"eosSettlements", "approvalRequests",
	"tasks", "taskComments", "dailyWorks", "selfRequests", "taskTypes", "taskAssignments",
	"employeeTransfers", "employeePromotions", "fingerprintCommands",
	"selfCredentials",
	"accounts", "vouchers", "currencies", "parties",
	"archiveItems", "archiveCategories",
	# [إضافة 2026-12-26] مجموعات نافذة الملاحظات (توثيق وقائع الموظفين بالأدلة)
	"notes", "noteTypes", "noteLog", "noteMessages", "noteAlerts",
	# [إضافة 2026-12-26] مجموعات المخالفات والمتغيرات المالية والتعميمات وأنواع الحوافز
	"violations", "violationDegrees", "financialVariables", "variableTypes",
	"circulars", "circularTypes", "incentiveTypes", "controlLog", "controlMessages",
]

MODULES = {
	"dashboard": "لوحة المعلومات",
	"employees": "الموظفون",
	"organization": "المؤسسة والفروع",
	"attendance": "الحضور والبصمة",
	"leaves": "الإجازات",
	"tasks": "المهام والطلبات",
	"payroll": "الرواتب",
	"compensation": "المستحقات والخصومات",
	"reports": "التقارير",
	"notifications": "الإشعارات",
	"users": "المستخدمون والصلاحيات",
	"settings": "الإعدادات",
	"audit": "سجل التدقيق",
	"self": "الخدمة الذاتية",
	"accounts": "إدارة الحسابات",
	"archive": "الأرشيف الإلكتروني",
	# [إضافة 2026-12-26] نافذة الملاحظات — لا تُمنح ضمنيًا لأي دور، تُمنح من مصفوفة صلاحيات المستخدمين
	"notes": "الملاحظات",
	# [إضافة 2026-12-26] تبويبات المخالفات والمتغيرات المالية والتعميمات — لا تُمنح ضمنيًا لأي دور
	"violations": "المخالفات",
	"variables": "المتغيرات المالية",
	"circulars": "التعميمات",
}

ROLE_PRESETS = {
	"admin": {"label": "مدير النظام", "modules": "all", "branchScoped": False},
	"hr_manager": {"label": "مدير الموارد البشرية", "branchScoped": False, "modules": {
		"dashboard": "all", "employees": "all", "organization": "all", "attendance": "all",
		"leaves": "all", "tasks": "all", "payroll": "all", "compensation": "all",
		"reports": "all", "notifications": "all", "audit": "view", "self": "all",
		"accounts": "view", "archive": "all"}},
	"hr_officer": {"label": "أخصائي موارد بشرية", "branchScoped": True, "modules": {
		"dashboard": "view", "employees": "all", "organization": "view", "attendance": "all",
		"leaves": "all", "tasks": "all", "payroll": "view", "compensation": "all",
		"reports": "view", "notifications": "all", "self": "all", "archive": "all"}},
	"branch_manager": {"label": "مدير فرع", "branchScoped": True, "modules": {
		"dashboard": "view", "employees": "view", "organization": "view", "attendance": "edit",
		"leaves": "edit", "tasks": "all", "reports": "view", "notifications": "all", "self": "all",
		"archive": "view"}},
	"accountant": {"label": "محاسب", "branchScoped": False, "modules": {
		"dashboard": "view", "tasks": "view", "payroll": "all", "compensation": "all",
		"reports": "view", "notifications": "all", "self": "all", "accounts": "all", "archive": "all"}},
	"auditor": {"label": "مراجع", "branchScoped": False, "modules": {
		"dashboard": "view", "employees": "view", "attendance": "view", "leaves": "view",
		"tasks": "view", "payroll": "view", "compensation": "view", "reports": "view",
		"audit": "view", "notifications": "view", "self": "view", "accounts": "view",
		"archive": "view"}},
	"employee": {"label": "موظف (خدمة ذاتية)", "branchScoped": True, "selfOnly": True,
	             "modules": {"self": "all", "notifications": "view"}},
}

LEVELS = {"none": 0, "view": 1, "add": 2, "edit": 3, "delete": 4, "all": 5}

DEFAULT_SETTINGS = {
	"companyName": "الشركة", "companyNameEn": "", "logo": "", "taxNumber": "", "crNumber": "",
	"address": "", "phone": "", "email": "",
	"weeklyOffDays": ["5"], "operationalDayStart": "06:00", "attendanceStartDate": "",
	"timezone": "Asia/Riyadh", "currency": "ر.ي", "currencyCode": "YER", "language": "ar",
	"dateFormat": "YYYY-MM-DD", "fiscalYearStartMonth": 1,
	"gosiEmployeeRate": 11, "gosiEmployerRate": 11.75,
	"socialInsuranceSalaryCap": 45000, "socialInsuranceSalaryFloor": 0,
	"gracePeriodMinutes": 15, "earlyDepartureGraceMinutes": 15, "lateAbsenceMinutes": 0,
	"themeColor": "#0d9488", "sidebarColor": "#0070CC",
	"lateArrivalDeduction": 0, "earlyDepartureDeduction": 0, "absentDeductionDays": 1,
	"taxRate": 0, "taxExemptLimit": 0, "taxCalcMethod": "net",
	"printerPaperSize": "A4", "printHeaderImage": "", "printHeaderHeight": 170,
	"printHrManagerName": "", "printDirectorName": "",
	"printFontFamily": '"Segoe UI", Tahoma, sans-serif', "printFontSize": 12,
	"payslipFooterNote": "", "allowEmployeeSelfService": True,
	# تخصيصات واجهة الخدمة الذاتية — افتراضيًا تكون البطاقات والأقسام الحساسة مخفية.
	"selfServiceCustomization": {
		"showBaseSalary": False, "showLeaveBalance": False,
		"showAttendance": False, "showTasks": False, "showDailyWorks": False,
		"showAdvances": False, "showRequests": False,
		"showPayslips": False, "showLeaveBalances": False,
		"showLeaves": False, "showNotes": False, "showCirculars": False,
		"showPunch": True, "showLeaveRequestButton": True,
		"showAdvanceRequestButton": True, "showComplaintButton": True,
	},
	"fingerprintDevice": {"type": "none", "ip": "", "port": 4370, "user": "", "pass": "", "syncMode": "manual"},
	"notifications": {"enabled": True, "lateMinutes": 30, "missingPunch": True,
	                  "contractExpiryDays": 60, "documentExpiryDays": 60, "lowLeaveBalanceDays": 3,
	                  "pendingLeaveDays": 2, "deviceOfflineHours": 24},
}

DEFAULT_PAYROLL_SETTINGS = {
	"payslipMode": "auto", "autoGenerateDay": 25, "workMinutesPerDay": 480,
	"dailyWageBasis": "monthly_30", "lateDeductionMode": "per_minute",
	"lateDeductionMultiplier": 1, "lateDeductionMinimumMinutes": 1,
	"earlyDeductionEnabled": True, "halfDayDeductionFactor": 0.5,
	"missingPunchDeductionEnabled": True, "missingPunchDeductionFactor": 1,
	"periodPunchWeightEntry": 38, "periodPunchWeightExit": 38, "periodConfirmWeight": 24,
	"unpaidLeaveDeduction": True, "absenceDeductionDays": 1,
	"overtimeEnabled": True, "overtimeCountEarlyArrival": False,
	"overtimeCountLateDeparture": True, "overtimeMultiplier": 1.5,
	"overtimeHolidayMultiplier": 2, "overtimeMinMinutes": 15,
	"overtimeRequiresApproval": False, "gosiEnabled": True,
	"gosiBaseIncludesAllowances": True, "taxEnabled": False, "taxMode": "flat",
	"taxBrackets": [], "maxDeductionPercentOfGross": 0, "advanceMaxPercentOfSalary": 30,
	"loanRespectRemaining": True, "eosEnabled": True, "eosFirstFiveYearsDays": 21,
	"eosAfterFiveYearsDays": 30, "eosBasis": "last_salary", "journalEntriesEnabled": True,
	"roundingMode": "round2", "skipLateDeductionForConvertedLeave": True,
	"payslipShowEmployerContributions": True, "manualPayslipRequiresApproval": True,
}

DEFAULT_LEAVE_POLICY = {
	"accrualMode": "monthly", "allowNegativeBalance": False, "maxNegativeDays": 0,
	"carryOverEnabled": True, "maxCarryOverDays": 30, "workingDaysOnly": True,
	"halfDayEnabled": True, "minRequestDays": 0.5, "maxRequestDays": 90,
	"requireApproval": True, "approvalLevels": 1, "allowCancelApproved": True,
	"lateConversion": {
		"enabled": True, "thresholdMinutes": 120, "minDailyLateMinutes": 0,
		"mode": "excess", "leaveTypeId": "", "maxHoursPerMonth": 0,
		"skipMoneyDeduction": True, "employeeOverride": True, "countEarlyDeparture": True,
	},
}

DEFAULT_LEAVE_TYPES = [
	{"id": "lt_annual", "name": "إجازة سنوية", "daysPerYear": 30, "leaveCategory": "annual", "unitMode": "full_day", "parentLeaveTypeId": "", "deductFromParent": False, "hoursPerWorkingDay": 0, "isPaid": True, "isCarryOver": True, "maxCarryOver": 30, "accrual": "monthly", "color": "#2563eb", "requiresApproval": True, "countWeekends": False, "description": "الإجازة السنوية المستحقة نظامًا — 30 يومًا و300 ساعة عند دوام 10 ساعات"},
	{"id": "lt_annual_short", "name": "إجازة سنوية قصيرة", "daysPerYear": 0, "leaveCategory": "annual_short", "unitMode": "partial_hours", "parentLeaveTypeId": "lt_annual", "deductFromParent": True, "hoursPerWorkingDay": 0, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "manual", "color": "#7c3aed", "requiresApproval": True, "countWeekends": False, "minMinutes": 15, "maxMinutes": 600, "description": "إجازة فرعية من الرصيد السنوي تُخصم بالساعات والدقائق"},
	{"id": "lt_sick", "name": "إجازة مرضية", "daysPerYear": 30, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#dc2626", "requiresApproval": True, "countWeekends": False, "description": "إجازة مرضية بموجب تقرير طبي"},
	{"id": "lt_emergency", "name": "إجازة طارئة", "daysPerYear": 5, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#f59e0b", "requiresApproval": True, "countWeekends": False, "description": "ظروف طارئة"},
	{"id": "lt_maternity", "name": "إجازة أمومة", "daysPerYear": 70, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#db2777", "requiresApproval": True, "countWeekends": False, "gender": "female", "description": "إجازة وضع نظامية"},
	{"id": "lt_paternity", "name": "إجازة أبوة", "daysPerYear": 3, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#0891b2", "requiresApproval": True, "countWeekends": False, "gender": "male", "description": "إجازة مولود جديد"},
	{"id": "lt_hajj", "name": "إجازة حج", "daysPerYear": 10, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#16a34a", "requiresApproval": True, "countWeekends": False, "description": "إجازة حج مرة واحدة"},
	{"id": "lt_unpaid", "name": "إجازة بدون راتب", "daysPerYear": 0, "isPaid": False, "isCarryOver": False, "maxCarryOver": 0, "accrual": "manual", "color": "#64748b", "requiresApproval": True, "countWeekends": True, "description": "إجازة غير مدفوعة"},
	{"id": "lt_marriage", "name": "إجازة زواج", "daysPerYear": 5, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#7c3aed", "requiresApproval": True, "countWeekends": False, "description": "إجازة زواج"},
	{"id": "lt_death", "name": "إجازة وفاة", "daysPerYear": 5, "isPaid": True, "isCarryOver": False, "maxCarryOver": 0, "accrual": "annual", "color": "#334155", "requiresApproval": True, "countWeekends": False, "description": "وفاة أحد الأقارب من الدرجة الأولى"},
]

DEFAULT_ARCHIVE_CATEGORIES = [
	{"id": "arc_contracts", "name": "عقود واتفاقيات", "color": "#0d9488", "description": "عقود العمل والاتفاقيات والملاحق"},
	{"id": "arc_ids", "name": "هويات ومستندات رسمية", "color": "#2563eb", "description": "الهويات والإقامات وجوازات السفر"},
	{"id": "arc_vouchers", "name": "سندات وقيود محاسبية", "color": "#f59e0b", "description": "سندات القبض والصرف والقيود"},
	{"id": "arc_invoices", "name": "فواتير ومستخلصات", "color": "#dc2626", "description": "فواتير الموردين والمستخلصات"},
	{"id": "arc_certificates", "name": "شهادات وخطابات", "color": "#7c3aed", "description": "الشهادات العلمية وخطابات التعريف"},
	{"id": "arc_correspondence", "name": "مراسلات إدارية", "color": "#0891b2", "description": "الخطابات والمراسلات الصادرة والواردة"},
	{"id": "arc_other", "name": "ملفات أخرى", "color": "#64748b", "description": "ملفات غير مصنفة"},
]

DEFAULT_DOCUMENT_TYPES = [
	{"id": "dt_id", "name": "الهوية الوطنية", "hasExpiry": True, "required": True},
	{"id": "dt_iqama", "name": "الإقامة", "hasExpiry": True, "required": True},
	{"id": "dt_passport", "name": "جواز السفر", "hasExpiry": True, "required": False},
	{"id": "dt_contract", "name": "عقد العمل", "hasExpiry": True, "required": True},
	{"id": "dt_certificate", "name": "الشهادة العلمية", "hasExpiry": False, "required": False},
	{"id": "dt_medical", "name": "التأمين الطبي", "hasExpiry": True, "required": False},
	{"id": "dt_bank", "name": "شهادة الآيبان البنكي", "hasExpiry": False, "required": False},
]


# [إضافة 2026-12-26] إعدادات نافذة الملاحظات الافتراضية (قابلة للتعديل من شاشة الأنواع والإعدادات)
DEFAULT_NOTE_SETTINGS = {
	"repetitionThreshold": 3,        # عدد التكرارات التي تصدر عندها التنبيهات
	"repetitionWindowDays": 0,       # 0 = كل الفترات، أو نافذة بالأيام من آخر ملاحظة
	"qualityErrorThreshold": 3,      # حد أخطاء الإدخال لتنبيه جودة الإدخال
	"qualityErrorRate": 30,          # نسبة الأخطاء من إجمالي الإدخالات (%) لتنبيه جودة الإدخال
	"smsSenderName": "TShahathiEx", # اسم المرسل المعتمد لرسائل الملاحظات
	"gatewayConnected": False,       # بوابة SMS/واتس قيد التطوير — لا تُرسل رسائل الآن
}

# [إضافة 2026-12-26] الأنواع الجاهزة الـ26 + «ملاحظة أخرى جديدة» (27 نوعًا)
# requiresEvidence: الدليل إلزامي في هذه الأنواع، وقابل للتعديل من الإعدادات
# requiresAmount: يُظهر حقل المبلغ ويطلبه (للمالية العجز/الزيادة/الفروقات)
DEFAULT_NOTE_TYPES = [
	{"id": "nt_01", "name": "ملاحظة إيجابية", "description": "شغل ممتاز، أمانة، مساعدة عميل", "polarity": "positive", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 1, "default": True},
	{"id": "nt_02", "name": "ملاحظة سلبية سلوكية", "description": "رفع صوت، مشكلة مع عميل أو موظف", "polarity": "negative", "requiresEvidence": True, "requiresAmount": False, "active": True, "order": 2, "default": True},
	{"id": "nt_03", "name": "ملاحظة تأخير دوام", "description": "وصول الموظف متأخراً", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 3, "default": True},
	{"id": "nt_04", "name": "ملاحظة تأخير عمليات بيع وشراء", "description": "تأخر تنفيذ العملية أو تسعيرها", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 4, "default": True},
	{"id": "nt_05", "name": "ملاحظة غياب", "description": "غياب بدون إذن أو عذر", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 5, "default": True},
	{"id": "nt_06", "name": "ملاحظة أداء", "description": "ضعف العمل أو البطء أو الأخطاء المتكررة", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 6, "default": True},
	{"id": "nt_07", "name": "ملاحظة عدم الالتزام بتوجيهات الإدارة", "description": "عدم تنفيذ توجيهات الإدارة", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 7, "default": True},
	{"id": "nt_08", "name": "ملاحظة إهمال", "description": "ترك الصندوق مفتوحاً أو نسيان الأوراق وغيرها", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 8, "default": True},
	{"id": "nt_09", "name": "ملاحظة تسريب معلومات", "description": "كشف أرصدة أو أسعار أو معلومات عميل", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 9, "default": True},
	{"id": "nt_10", "name": "ملاحظة تزوير أو تلاعب بالقيود", "description": "تغيير قيد أو توقيع أو رقم", "polarity": "negative", "requiresEvidence": True, "requiresAmount": False, "active": True, "order": 10, "default": True},
	{"id": "nt_11", "name": "ملاحظة سرقة أو اختلاس", "description": "أخذ أموال من الصندوق أو العميل", "polarity": "negative", "requiresEvidence": True, "requiresAmount": False, "active": True, "order": 11, "default": True},
	{"id": "nt_12", "name": "ملاحظة قبول هدايا أو أموال من العملاء", "description": "قبول هدية أو مبلغ من عميل", "polarity": "negative", "requiresEvidence": True, "requiresAmount": False, "active": True, "order": 12, "default": True},
	{"id": "nt_13", "name": "ملاحظة استلام وتسليم", "description": "خطأ أو تأخير في استلام وتسليم الصندوق", "polarity": "negative", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 13, "default": True},
	{"id": "nt_14", "name": "ملاحظة تدريب", "description": "يحتاج تدريباً أو أنهى تدريباً", "polarity": "neutral", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 14, "default": True},
	{"id": "nt_15", "name": "ملاحظة مالية عجز", "description": "الصندوق ناقص مع تسجيل المبلغ", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 15, "default": True},
	{"id": "nt_16", "name": "ملاحظة مالية زيادة", "description": "الصندوق زائد مع تسجيل المبلغ", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 16, "default": True},
	{"id": "nt_17", "name": "ملاحظة مالية مطابقة", "description": "الجرد مطابق ولا يوجد فرق", "polarity": "financial", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 17, "default": True},
	{"id": "nt_18", "name": "ملاحظة مالية لم يجرد ووقع", "description": "وقّع على الجرد دون أن يجرد فعلياً", "polarity": "financial", "requiresEvidence": True, "requiresAmount": False, "active": True, "order": 18, "default": True},
	{"id": "nt_19", "name": "ملاحظة مالية جرد ووقع", "description": "جرد بنفسه ووقّع", "polarity": "financial", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 19, "default": True},
	{"id": "nt_20", "name": "ملاحظة مالية عدم إظهار فروقات الحوالات", "description": "وجود فرق حوالة ولم يُظهره", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 20, "default": True},
	{"id": "nt_21", "name": "ملاحظة خطأ في الإيداع أو الصرف للعميل", "description": "إيداع أو صرف مبلغ للعميل بالخطأ", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 21, "default": True},
	{"id": "nt_22", "name": "ملاحظة خطأ في إرجاع الأموال", "description": "إرجاع مبلغ زائد أو ناقص للعميل", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 22, "default": True},
	{"id": "nt_23", "name": "ملاحظة جرد مفاجئ", "description": "توثيق أخطاء القائم بالجرد أو عدم وجود أخطاء", "polarity": "neutral", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 23, "default": True},
	{"id": "nt_24", "name": "ملاحظة أخذ فروقات عمليات البيع والشراء لنفسه", "description": "أخذ فرق السعر أو العملية لنفسه", "polarity": "financial", "requiresEvidence": True, "requiresAmount": True, "active": True, "order": 24, "default": True},
	{"id": "nt_25", "name": "ملاحظة موظف", "description": "بداية عمل، ضمانة، عقد، مخالصة، إجازة أخذها كاملة أو باعها أو أخذ جزءاً وباع جزءاً", "polarity": "neutral", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 25, "default": True},
	{"id": "nt_26", "name": "ملاحظة شكر وتقدير ومكافأة", "description": "للموظف الممتاز والأمين وصاحب العمل الجيد ومساعدة العملاء والجرد المطابق", "polarity": "positive", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 26, "default": True},
	{"id": "nt_other", "name": "ملاحظة أخرى جديدة", "description": "لأي واقعة غير موجودة في القائمة", "polarity": "neutral", "requiresEvidence": False, "requiresAmount": False, "active": True, "order": 27, "default": True},
]


# [إضافة 2026-12-26] الإعدادات والأنواع الافتراضية للمخالفات والمتغيرات المالية والتعميمات والحوافز
DEFAULT_CONTROL_SETTINGS = {
	"smsSenderName": "TShahathiEx",
	"gatewayConnected": False,
}

DEFAULT_VIOLATION_DEGREES = [
	{"id": "vd_1", "name": "لفت نظر", "order": 1, "active": True, "deduction": False, "suspension": False, "warning": False},
	{"id": "vd_2", "name": "تنبيه شفهي", "order": 2, "active": True, "deduction": False, "suspension": False, "warning": False},
	{"id": "vd_3", "name": "تنبيه كتابي", "order": 3, "active": True, "deduction": False, "suspension": False, "warning": False},
	{"id": "vd_4", "name": "خصم مالي", "order": 4, "active": True, "deduction": True, "suspension": False, "warning": False},
	{"id": "vd_5", "name": "إيقاف عن العمل", "order": 5, "active": True, "deduction": False, "suspension": True, "warning": False},
	{"id": "vd_6", "name": "تحقيق", "order": 6, "active": True, "deduction": False, "suspension": False, "warning": False},
	{"id": "vd_7", "name": "إنذار نهائي", "order": 7, "active": True, "deduction": False, "suspension": False, "warning": True},
	{"id": "vd_8", "name": "فصل", "order": 8, "active": True, "deduction": False, "suspension": False, "warning": False},
]

DEFAULT_VARIABLE_TYPES = [
	{"id": "vt_violation", "name": "خصم مخالفة", "direction": "deduction", "linkKind": "violation", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 1},
	{"id": "vt_shortage", "name": "خصم عجز", "direction": "deduction", "linkKind": "note", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 2},
	{"id": "vt_absence", "name": "خصم غياب", "direction": "deduction", "linkKind": "note", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 3},
	{"id": "vt_late", "name": "خصم تأخير", "direction": "deduction", "linkKind": "note", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 4},
	{"id": "vt_reward", "name": "إضافة مكافأة", "direction": "addition", "linkKind": "either", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 5},
	{"id": "vt_extra_work", "name": "إضافة عمل إضافي", "direction": "addition", "linkKind": "either", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 6},
	{"id": "vt_advance", "name": "سلفة", "direction": "deduction", "linkKind": "either", "isAdvance": True, "allowDirectionFlip": False, "active": True, "order": 7},
	{"id": "vt_refund", "name": "استرداد مبلغ", "direction": "addition", "linkKind": "either", "isAdvance": False, "allowDirectionFlip": True, "active": True, "order": 8},
	{"id": "vt_leave_sale", "name": "بيع إجازة", "direction": "addition", "linkKind": "note", "isAdvance": False, "allowDirectionFlip": False, "active": True, "order": 9},
]

DEFAULT_CIRCULAR_TYPES = [
	{"id": "ct_admin", "name": "إداري", "prefix": "تعميم إداري", "active": True, "order": 1},
	{"id": "ct_financial", "name": "مالي", "prefix": "تعميم مالي", "active": True, "order": 2},
]

DEFAULT_INCENTIVE_TYPES = [
	{"id": "it_reward", "name": "مكافأة وشكر وتقدير", "confidential": False, "active": True, "order": 1},
	{"id": "it_transfers", "name": "حافز حوالات", "confidential": False, "active": True, "order": 2},
	{"id": "it_trading", "name": "حافز بيع وشراء", "confidential": False, "active": True, "order": 3},
	{"id": "it_secret", "name": "حافز خاص سري", "confidential": True, "active": True, "order": 4},
	{"id": "it_extra", "name": "عمل إضافي", "confidential": False, "active": True, "order": 5},
	{"id": "it_leave_sale", "name": "بيع إجازة", "confidential": False, "active": True, "order": 6},
	{"id": "it_refund", "name": "استرداد مبلغ", "confidential": False, "active": True, "order": 7},
]


def defaults_clone() -> dict:
	from .utils import today_iso

	branch = {"id": "b1", "name": "المركز الرئيسي", "code": "HQ", "address": "", "phone": "",
	          "managerId": "", "active": True, "createdAt": today_iso() + "T00:00:00.000Z"}
	state = {key: [] for key in COLLECTIONS}
	state["settings"] = json.loads(json.dumps(DEFAULT_SETTINGS))
	state["settings"]["attendanceStartDate"] = today_iso()
	state["payrollSettings"] = json.loads(json.dumps(DEFAULT_PAYROLL_SETTINGS))
	state["leavePolicy"] = json.loads(json.dumps(DEFAULT_LEAVE_POLICY))
	state["leaveTypes"] = json.loads(json.dumps(DEFAULT_LEAVE_TYPES))
	state["documentTypes"] = json.loads(json.dumps(DEFAULT_DOCUMENT_TYPES))
	state["branches"] = [branch]
	state["users"] = []
	from .accounting import default_accounts, ensure_currencies

	state["accounts"] = default_accounts()
	state["vouchers"] = []
	state["currencies"] = []
	state["parties"] = []
	state["archiveItems"] = []
	state["archiveCategories"] = json.loads(json.dumps(DEFAULT_ARCHIVE_CATEGORIES))
	ensure_currencies(state)
	return state
