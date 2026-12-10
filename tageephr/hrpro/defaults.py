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
	{"id": "lt_annual", "name": "إجازة سنوية", "daysPerYear": 21, "isPaid": True, "isCarryOver": True, "maxCarryOver": 30, "accrual": "monthly", "color": "#2563eb", "requiresApproval": True, "countWeekends": False, "description": "الإجازة السنوية المستحقة نظامًا"},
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
