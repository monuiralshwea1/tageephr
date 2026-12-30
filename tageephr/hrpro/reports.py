"""تقارير نظام Tageep HRMS — منقولة من hrpro/src/reports.js."""
from __future__ import annotations

import math
from datetime import datetime

from .engine import (LEAVE_STATUS_LABELS, attach_shift_periods, attendance_for, attendance_summary_for_employee,
                     employee_calculation_basis, employee_payroll_settings, employee_total_salary,
                     ensure_balance, employee_wage_summary, late_deduction_amount, payroll_rates, period_slots,
                     punch_minutes_index, shift_periods)
from .utils import date_only, month_range, num, round2, today_iso, working_dates

REPORT_CATALOG = [
	{"id": "daily_attendance", "name": "تقرير الحضور اليومي", "category": "daily", "icon": "calendar", "description": "حضور وانصراف الموظفين في يوم محدد مع التأخير والإضافي"},
	{"id": "monthly_attendance", "name": "ملخص الحضور الشهري", "category": "monthly", "icon": "chart", "description": "أيام الحضور والغياب والتأخير والإجازات لكل موظف خلال الشهر"},
	{"id": "late_report", "name": "تقرير التأخيرات", "category": "monthly", "icon": "clock", "description": "دقائق التأخير والانصراف المبكر مع الخصم المالي المحسوب"},
	{"id": "absence_report", "name": "تقرير الغياب", "category": "monthly", "icon": "user-x", "description": "أيام الغياب بدون إجازة حسب الموظف والقسم"},
	{"id": "missing_punches", "name": "البصمات الناقصة", "category": "fingerprint", "icon": "alert", "description": "السجلات التي تنقصها بصمة دخول أو خروج"},
	{"id": "raw_punches", "name": "سجلات البصمة الخام", "category": "fingerprint", "icon": "fingerprint", "description": "كل بصمة كما وردت من الأجهزة مع مصدرها وجهازها"},
	{"id": "device_status", "name": "حالة أجهزة البصمة", "category": "fingerprint", "icon": "router", "description": "الأجهزة المسجلة وآخر مزامنة وعدد السجلات"},
	{"id": "fingerprint_sheet", "name": "كشف البصمة للموظفين", "category": "fingerprint", "icon": "fingerprint", "description": "كشف بصمة يومي لكل موظف: الدوام والفترات والحضور والانصراف والتأخير لكل فترة"},
	{"id": "employee_monthly_periods", "name": "التقرير الشهري للموظف بالفترات", "category": "monthly", "icon": "calendar", "description": "كل يوم لكل موظف مع فترات الدوام والحضور والانصراف وتأخير كل فترة"},
	{"id": "duty_report", "name": "تقرير الدوام اليومي", "category": "daily", "icon": "clock", "description": "تقرير دوام الموظفين مع كل البصمات والأحداث والملاحظات وخصم التأخير"},
	{"id": "attendance_compliance", "name": "الالتزام بالدوام", "category": "monthly", "icon": "check", "description": "نسبة الحضور والالتزام لكل موظف"},
	{"id": "overtime_report", "name": "تقرير العمل الإضافي", "category": "monthly", "icon": "plus", "description": "دقائق الإضافي وقيمتها المالية"},
	{"id": "leave_balances", "name": "أرصدة الإجازات", "category": "leaves", "icon": "palmtree", "description": "الأرصدة المستحقة والمستخدمة والمتبقية لكل نوع إجازة"},
	{"id": "leave_requests", "name": "سجل طلبات الإجازات", "category": "leaves", "icon": "list", "description": "الطلبات وحالتها وفترتها وعدد أيامها"},
	{"id": "leave_liability", "name": "التزام الإجازات المالي", "category": "leaves", "icon": "money", "description": "قيمة الأرصدة غير المستخدمة المستحقة ماليًا"},
	{"id": "late_conversions", "name": "تحويل التأخير إلى إجازات", "category": "leaves", "icon": "exchange", "description": "ساعات التأخير التي تم تحويلها إلى إجازات شهريًا"},
	{"id": "payroll_summary", "name": "ملخص الرواتب", "category": "payroll", "icon": "wallet", "description": "إجمالي الرواتب والخصومات والصافي حسب الفترة والفرع"},
	{"id": "payslip_register", "name": "كشف الرواتب التفصيلي", "category": "payroll", "icon": "receipt", "description": "تفصيل كل كشف راتب ببنوده"},
	{"id": "salary_deductions", "name": "تقرير خصومات الرواتب وصافي الراتب", "category": "payroll", "icon": "money", "description": "دقائق التأخير وأيام الغياب (الخام والفعّال حسب المعاملات) وبنود الخصومات وصافي الراتب لكل كشف"},
	{"id": "department_report", "name": "تقرير الأقسام", "category": "organization", "icon": "building", "description": "عدد الموظفين وتكلفة الرواتب لكل قسم"},
	{"id": "employee_list", "name": "كشف الموظفين", "category": "organization", "icon": "users", "description": "بيانات الموظفين الكاملة مع الفرع والقسم والراتب"},
	{"id": "contract_expiry", "name": "العقود والمستندات المنتهية", "category": "organization", "icon": "file", "description": "العقود والمستندات القريبة من الانتهاء"},
	{"id": "advances_loans", "name": "السلف والقروض", "category": "payroll", "icon": "credit", "description": "الأرصدة المتبقية والأقساط الشهرية"},
	{"id": "audit_log", "name": "سجل التدقيق", "category": "security", "icon": "shield", "description": "من قام بأي تعديل ومتى ومن أي جهاز"},
	{"id": "tasks_report", "name": "تقرير المهام والإنجاز", "category": "tasks", "icon": "check", "description": "المهام المسندة للموظفين مع نسب الإنجاز والاستحقاق والمتأخرات"},
	{"id": "daily_works", "name": "تقرير الأعمال اليومية", "category": "tasks", "icon": "checkCircle", "description": "الأعمال اليومية المسندة للموظفين وحالتها واعتماد المدير وملاحظاته"},
	{"id": "daily_works_monthly", "name": "ملخص الأعمال اليومية الشهري", "category": "tasks", "icon": "chart", "description": "عدد الأعمال المنجزة والجزئية والمعلقة والمرفوضة لكل موظف خلال الفترة"},
	{"id": "daily_works_aggregate", "name": "التقرير الإجمالي بالمهام", "category": "tasks", "icon": "chart", "description": "إجمالي عدد مرات تنفيذ كل مهمة لكل موظف خلال الفترة، مع الإرسال والتعقيبات"},
	{"id": "self_requests", "name": "تقرير طلبات الموظفين", "category": "tasks", "icon": "list", "description": "طلبات السلف والشكاوى والمقترحات المقدمة من الخدمة الذاتية وحالتها"},
]

CATEGORY_LABELS = {
	"daily": "التقارير اليومية", "monthly": "التقارير الشهرية", "fingerprint": "تقارير البصمة",
	"leaves": "تقارير الإجازات", "payroll": "تقارير الرواتب", "organization": "تقارير المؤسسة",
	"security": "تقارير الأمان", "tasks": "تقارير المهام والطلبات",
}

STATUS_LABELS = dict(LEAVE_STATUS_LABELS)
STATUS_LABELS.update({"not_tracked": "غير متابع"})
SOURCE_LABELS = {"system": "النظام", "fingerprint": "بصمة", "correction": "معالجة", "leave": "إجازة", "followup": "تعقيب"}
LEAVE_REQUEST_STATUS = {"pending": "معلّق", "approved": "معتمد", "rejected": "مرفوض", "cancelled": "ملغي"}
TASK_STATUS_LABELS = {"new": "جديدة", "in_progress": "قيد التنفيذ", "on_hold": "معلّقة", "completed": "مكتملة", "cancelled": "ملغاة"}
DAILY_WORK_STATUS_LABELS = {"assigned": "مسند", "accepted": "وافق عليه الموظف", "in_progress": "قيد التنفيذ",
                           "completed": "بانتظار المراجعة", "not_done": "لم تتم", "approved": "مقبول",
                           "rejected": "مرفوض", "cancelled": "ملغى"}
DAILY_WORK_SOURCE_LABELS = {"assignment": "مهمة يومية", "additional": "مهمة إضافية"}
DAILY_WORK_RESULT_LABELS = {"done": "تمت", "not_done": "لم تتم"}
DAILY_WORK_PRIORITY_LABELS = {"low": "منخفضة", "normal": "عادية", "high": "عالية", "urgent": "عاجلة"}
DAILY_WORK_OPEN = ("assigned", "accepted", "in_progress")
REQUEST_TYPE_LABELS = {"leave": "طلب إجازة", "advance": "طلب سلفة", "complaint": "شكوى / ملاحظة", "other": "طلب عام"}


def column(key, label, type="text"):
	return {"key": key, "label": label, "type": type}


COLUMNS = {
	"daily_attendance": [column("date", "التاريخ", "date"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                     column("branchName", "الفرع"), column("departmentName", "القسم"), column("checkIn", "الحضور"),
	                     column("checkOut", "الانصراف"), column("workedMinutes", "دقائق العمل", "number"),
	                     column("lateMinutes", "التأخير (دقيقة)", "number"), column("earlyMinutes", "انصراف مبكر", "number"),
	                     column("overtimeMinutes", "الإضافي", "number"), column("statusLabel", "الحالة"),
	                     column("sourceLabel", "المصدر"), column("notes", "ملاحظات")],
	"monthly_attendance": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"), column("branchName", "الفرع"),
	                       column("departmentName", "القسم"), column("workingDays", "أيام العمل", "number"),
	                       column("presentDays", "حضور", "number"), column("absentDays", "غياب", "number"),
	                       column("halfDays", "نصف يوم", "number"), column("paidLeaveDays", "إجازة مدفوعة", "number"),
	                       column("unpaidLeaveDays", "إجازة غير مدفوعة", "number"), column("lateDays", "مرات التأخير", "number"),
	                       column("lateMinutes", "دقائق التأخير", "number"), column("overtimeMinutes", "دقائق الإضافي", "number"),
	                       column("compliance", "نسبة الالتزام %", "number")],
	"late_report": [column("date", "التاريخ", "date"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                column("departmentName", "القسم"), column("checkIn", "وقت الحضور"), column("shiftStart", "بداية الدوام"),
	                column("lateMinutes", "دقائق التأخير", "number"), column("earlyMinutes", "انصراف مبكر", "number"),
	                column("lateDeduction", "الخصم المالي", "money"), column("convertedToLeave", "محوّل إلى إجازة")],
	"absence_report": [column("date", "التاريخ", "date"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                   column("branchName", "الفرع"), column("departmentName", "القسم"), column("dayPortion", "الأيام", "number"),
	                   column("deduction", "قيمة الخصم", "money"), column("notes", "ملاحظات")],
	"missing_punches": [column("date", "التاريخ", "date"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                    column("checkIn", "الحضور"), column("checkOut", "الانصراف"), column("branchName", "الفرع"), column("notes", "الملاحظة")],
	"raw_punches": [column("date", "التاريخ", "date"), column("time", "الوقت"), column("employeeId", "معرّف البصمة"),
	                column("employeeName", "الموظف"), column("punchTypeLabel", "النوع"), column("source", "المصدر"),
	                column("deviceId", "الجهاز / IP"), column("branchName", "الفرع")],
	"device_status": [column("name", "الجهاز"), column("branchName", "الفرع"), column("deviceIp", "IP"),
	                  column("devicePort", "المنفذ"), column("deviceType", "النوع"), column("status", "الحالة"),
	                  column("lastSeen", "آخر اتصال", "datetime"), column("lastSyncAt", "آخر مزامنة", "datetime"),
	                  column("totalRecords", "عدد السجلات", "number")],
	"attendance_compliance": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"), column("departmentName", "القسم"),
	                          column("workingDays", "أيام العمل", "number"), column("presentDays", "حضور", "number"),
	                          column("absentDays", "غياب", "number"), column("lateDays", "تأخير", "number"),
	                          column("compliance", "نسبة الالتزام %", "number")],
	"overtime_report": [column("date", "التاريخ", "date"), column("employeeName", "الموظف"), column("departmentName", "القسم"),
	                    column("overtimeMinutes", "دقائق الإضافي", "number"), column("statusLabel", "نوع اليوم"),
	                    column("amount", "القيمة التقديرية", "money")],
	"leave_balances": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"), column("departmentName", "القسم"),
	                   column("leaveType", "نوع الإجازة"), column("entitlement", "الاستحقاق", "number"),
	                   column("accrued", "المستحق المتراكم", "number"), column("carried", "المرحّل", "number"),
	                   column("adjusted", "التسويات", "number"), column("used", "المستخدم", "number"),
	                   column("converted", "محوّل من التأخير", "number"),
	                   column("entitlementHours", "الرصيد بالساعات", "number"),
	                   column("usedHours", "المستهلك بالساعات", "number"),
	                   column("balanceHours", "المتبقي بالساعات", "number"),
	                   column("balance", "الرصيد المتبقي بالأيام", "number")],
	"leave_requests": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"), column("leaveType", "نوع الإجازة"),
	                   column("fromDate", "من", "date"), column("toDate", "إلى", "date"), column("days", "الأيام", "number"),
	                   column("deductedHours", "الساعات المستهلكة", "number"), column("deductedMinutes", "الدقائق المستهلكة", "number"),
	                   column("fromTime", "من وقت"), column("toTime", "إلى وقت"),
	                   column("statusLabel", "الحالة"), column("approvedBy", "اعتُمد بواسطة"), column("reason", "السبب")],
	"leave_liability": [column("employeeName", "الموظف"), column("leaveType", "نوع الإجازة"),
	                    column("balance", "الرصيد المتبقي بالأيام", "number"),
	                    column("balanceHours", "الرصيد المتبقي بالساعات", "number"), column("dailyWage", "الأجر اليومي", "money"),
	                    column("liability", "الالتزام المالي", "money")],
	"late_conversions": [column("year", "السنة"), column("monthName", "الشهر"), column("employeeName", "الموظف"),
	                     column("lateMinutes", "دقائق التأخير", "number"), column("convertedMinutes", "الدقائق المحوّلة", "number"),
	                     column("days", "أيام الإجازة", "number"), column("leaveTypeName", "نوع الإجازة")],
	"payroll_summary": [column("period", "الفترة"), column("branchName", "الفرع"), column("employeeNumber", "الرقم"),
	                    column("employeeName", "الموظف"), column("grossSalary", "الإجمالي", "money"),
	                    column("totalDeductionsAll", "الخصومات", "money"), column("netSalary", "الصافي", "money"),
	                    column("statusLabel", "الحالة")],
	"payslip_register": [column("month", "الشهر"), column("year", "السنة"), column("employeeNumber", "الرقم"),
	                     column("employeeName", "الموظف"), column("branchName", "الفرع"), column("baseSalary", "الراتب الأساسي", "money"),
	                     column("totalAllowances", "البدلات", "money"),
	                     # [إضافة 2026-12-28] إجمالي الراتب وطريقة الاحتساب والأجور
	                     column("totalSalary", "إجمالي الراتب", "money"),
	                     column("calculationBasisLabel", "طريقة الاحتساب"),
	                     column("dailyWage", "الأجر اليومي", "money"), column("hourlyWage", "الأجر بالساعة", "money"),
	                     column("overtimeAmount", "الإضافي", "money"),
	                     column("absenceDeduction", "خصم الغياب", "money"), column("lateDeduction", "خصم التأخير", "money"),
	                     column("gosiEmployeeShare", "التأمينات", "money"), column("netSalary", "الصافي", "money")],
	"salary_deductions": [
		column("period", "الفترة"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
		column("branchName", "الفرع"), column("departmentName", "القسم"), column("statusLabel", "الحالة"),
		# [إضافة 2026-12-28] إجمالي الراتب وطريقة الاحتساب والأجور
		column("totalSalary", "إجمالي الراتب", "money"),
		column("calculationBasisLabel", "طريقة الاحتساب"),
		column("dailyWage", "الأجر اليومي", "money"), column("hourlyWage", "الأجر بالساعة", "money"),
		column("lateMinutes", "دقائق التأخير", "number"),
		column("effectiveLateMinutes", "دقائق التأخير الفعّالة", "number"),
		column("lateDeduction", "خصم التأخير", "money"),
		column("earlyMinutes", "دقائق الانصراف المبكر", "number"),
		column("earlyDeduction", "خصم الانصراف المبكر", "money"),
		column("absentDays", "أيام الغياب", "number"),
		column("effectiveAbsentDays", "أيام الغياب الفعّالة", "number"),
		column("absenceDeduction", "خصم الغياب", "money"),
		column("halfDays", "أيام نصف يوم", "number"),
		column("halfDayDeduction", "خصم نصف اليوم", "money"),
		column("unpaidLeaveDeduction", "خصم إجازة غير مدفوعة", "money"),
		column("missingPunchDeduction", "خصم بصمات ناقصة", "money"),
		column("gosiEmployeeShare", "التأمينات (حصة الموظف)", "money"),
		column("advanceDeduction", "خصم السلف", "money"),
		column("loanDeduction", "خصم القروض", "money"),
		column("tax", "الضريبة", "money"),
		column("otherDeductions", "خصومات أخرى", "money"),
		column("grossSalary", "إجمالي المستحقات", "money"),
		column("totalDeductionsAll", "إجمالي الخصومات", "money"),
		column("netSalary", "صافي الراتب", "money"),
	],
	"fingerprint_sheet": [column("date", "التاريخ", "date"), column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                     column("branchName", "الفرع"),
	                     column("checkIn", "أول بصمة"), column("checkOut", "آخر بصمة"),
	                     column("lateMinutes", "تأخير اليوم (دقيقة)", "number"), column("earlyMinutes", "انصراف مبكر (دقيقة)", "number"),
	                     column("statusLabel", "الحالة")],
	"employee_monthly_periods": [column("date", "التاريخ", "date"), column("dayName", "اليوم"), column("employeeNumber", "الرقم"),
	                             column("employeeName", "الموظف"), column("branchName", "الفرع"), column("shiftName", "الدوام"),
	                             column("periodName", "الفترة"), column("periodIn", "الحضور"), column("periodOut", "الانصراف"),
	                             column("periodConfirm", "بصمة التأكيد"),
	                             # [إضافة 2026-12-25] عمود حالة الفترة لكل صف
	                             column("periodStatus", "حالة الفترة"),
	                             column("periodLate", "تأخير الفترة", "number"), column("periodEarly", "انصراف مبكر", "number"),
	                             column("lateMinutes", "تأخير اليوم", "number"), column("statusLabel", "الحالة")],
	"duty_report": [column("date", "التاريخ", "date"), column("dayName", "اليوم"), column("employeeNumber", "الرقم"),
	                column("employeeName", "الموظف"), column("branchName", "الفرع"),
	                column("punches", "الأحداث"), column("checkIn", "الحضور"), column("checkOut", "الانصراف"),
	                column("lateMinutes", "دقائق التأخير", "number"), column("earlyMinutes", "انصراف مبكر", "number"),
	                column("deduction", "المبلغ المخصوم", "money"), column("statusLabel", "الحالة"), column("notes", "ملاحظة")],
	"department_report": [column("departmentName", "القسم"), column("branchName", "الفرع"),
	                      column("employees", "عدد الموظفين", "number"), column("totalSalaries", "إجمالي الرواتب", "money"),
	                      column("averageSalary", "متوسط الراتب", "money")],
	"employee_list": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"), column("branchName", "الفرع"),
	                  column("departmentName", "القسم"), column("jobTitle", "المسمى الوظيفي"),
	                  column("joinDate", "تاريخ التعيين", "date"), column("baseSalary", "الراتب الأساسي", "money"),
	                  # [إضافة 2026-12-28] إجمالي الراتب وطريقة الاحتساب والأجور
	                  column("totalSalary", "إجمالي الراتب", "money"),
	                  column("calculationBasisLabel", "طريقة الاحتساب"),
	                  column("dailyWage", "الأجر اليومي", "money"), column("hourlyWage", "الأجر بالساعة", "money"),
	                  column("statusLabel", "الحالة"), column("phone", "الهاتف")],
	"contract_expiry": [column("type", "النوع"), column("employeeName", "الموظف"), column("title", "العنوان"),
	                    column("endDate", "تاريخ الانتهاء", "date"), column("daysLeft", "الأيام المتبقية", "number")],
	"advances_loans": [column("kind", "النوع"), column("employeeName", "الموظف"), column("totalAmount", "الإجمالي", "money"),
	                   column("remainingAmount", "المتبقي", "money"), column("monthly", "القسط الشهري", "money"),
	                   column("statusLabel", "الحالة")],
	"audit_log": [column("at", "التاريخ", "datetime"), column("userName", "المستخدم"), column("action", "الإجراء"),
	              column("module", "الوحدة"), column("details", "التفاصيل"), column("ip", "IP")],
	"tasks_report": [column("title", "المهمة"), column("employeeName", "الموظف"), column("assignedTo", "المسند إليه"),
	                 column("dueDate", "تاريخ الاستحقاق", "date"), column("progress", "الإنجاز %", "number"),
	                 column("statusLabel", "الحالة"), column("overdue", "متأخرة")],
	"self_requests": [column("createdAt", "التاريخ", "datetime"), column("employeeName", "الموظف"), column("typeLabel", "النوع"),
	                  column("subject", "الموضوع"), column("amount", "المبلغ", "money"), column("statusLabel", "الحالة")],
	"daily_works": [column("workDate", "التاريخ", "date"), column("assignmentNo", "رمز التكليف"), column("entryNo", "رقم القيد"),
	                column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                column("branchName", "الفرع"), column("departmentName", "القسم"),
	                column("taskCode", "رمز المهمة"), column("title", "العمل المكلف به"),
	                column("sourceLabel", "المصدر"), column("assignedBy", "مسند من"), column("priorityLabel", "الأولوية"),
	                column("startTime", "البداية"), column("endTime", "النهاية"),
	                column("resultLabel", "النتيجة"), column("pledgeLabel", "التعهد على البصمة"),
	                column("punchedLabel", "بصم اليوم"), column("submittedLabel", "الإرسال", "datetime"),
	                column("statusLabel", "الحالة"), column("progress", "نسبة الإنجاز %", "number"),
	                column("employeeNote", "ملاحظة الموظف"), column("managerNote", "تعقيب الإدارة"),
	                column("reply", "رد الموظف"), column("commentsCount", "عدد التعقيبات", "number")],
	"daily_works_aggregate": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                          column("branchName", "الفرع"), column("taskCode", "رمز المهمة"),
	                          column("taskName", "اسم المهمة"), column("sourceLabel", "المصدر"),
	                          column("assignmentsCount", "عدد التكاليف", "number"),
	                          column("assignmentNos", "رموز التكاليف"),
	                          column("total", "إجمالي المهمة", "number"), column("done", "تمت", "number"),
	                          column("notDone", "لم تتم", "number"), column("notSent", "لم يرسل", "number"),
	                          column("withComments", "عليها تعقيبات", "number")],
	"daily_works_monthly": [column("employeeNumber", "الرقم"), column("employeeName", "الموظف"),
	                        column("branchName", "الفرع"), column("departmentName", "القسم"),
	                        column("total", "إجمالي الأعمال", "number"), column("approved", "مقبولة", "number"),
	                        column("completed", "بانتظار المراجعة", "number"), column("inProgress", "قيد التنفيذ", "number"),
	                        column("assignedOnly", "لم تبدأ", "number"), column("partial", "منجزة جزئيًا", "number"),
	                        column("rejected", "مرفوضة", "number"), column("overdue", "متأخرة", "number"),
	                        column("completionRate", "نسبة الإنجاز %", "number")],
}

PS_STATUS = {"draft": "مسودّة", "approved": "معتمد", "paid": "مدفوع"}
EMP_STATUS = {"active": "على رأس العمل", "terminated": "منتهي الخدمة", "on_leave": "إجازة"}
MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
WEEKDAYS_AR = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
PERIOD_REPORTS = ("daily_attendance", "late_report", "absence_report", "missing_punches", "overtime_report",
                  "fingerprint_sheet", "duty_report")

CONFIRM_SUFFIX = "_confirm"


def base_report_id(report_id):
	"""معرّف التقرير الأصلي لتقارير «مع التأكيد» (تحذف اللاحقة _confirm)."""
	report_id = report_id or ""
	return report_id[:-len(CONFIRM_SUFFIX)] if report_id.endswith(CONFIRM_SUFFIX) else report_id


def is_confirm_report(report_id):
	return (report_id or "").endswith(CONFIRM_SUFFIX)


# أعمدة إضافية لبعض تقارير «مع التأكيد» التي لا تعرض فترات الدوام
CONFIRM_EXTRA_COLUMNS = {
	"monthly_attendance": [column("confirmMissingDays", "أيام نقص التأكيد", "number"),
	                       column("confirmLateMinutes", "دقائق تأخر التأكيد", "number")],
}


def _register_confirm_reports():
	"""نسخة «مع التأكيد» من تقارير الحضور وفترات الدوام، بأعمدة بصمة التأكيد."""
	for base in list(PERIOD_REPORTS) + list(CONFIRM_EXTRA_COLUMNS):
		entry = next((r for r in REPORT_CATALOG if r["id"] == base), None)
		new_id = base + CONFIRM_SUFFIX
		if not entry or any(r["id"] == new_id for r in REPORT_CATALOG):
			continue
		REPORT_CATALOG.insert(REPORT_CATALOG.index(entry) + 1, {
			"id": new_id,
			"name": "%s مع التأكيد" % entry["name"],
			"category": entry["category"],
			"icon": entry.get("icon") or "calendar",
			"description": "%s — مع أعمدة بصمة التأكيد" % (entry.get("description") or ""),
		})
		COLUMNS.setdefault(new_id, list(COLUMNS.get(base, [])) + list(CONFIRM_EXTRA_COLUMNS.get(base, [])))


_register_confirm_reports()


def weekday_name(day):
	try:
		return WEEKDAYS_AR[datetime.strptime(day, "%Y-%m-%d").weekday()]
	except Exception:
		return ""


def report_late_deduction(state, employee, row):
	"""خصم التأخير/الانصراف المبكر المعروض في التقارير بنفس قواعد الرواتب وإعدادات الموظف الفعّالة."""
	ps = employee_payroll_settings(state, employee)
	if row.get("convertedToLeave") and ps.get("skipLateDeductionForConvertedLeave") is not False:
		return 0.0
	day = date_only(row.get("date")) or None
	amount = late_deduction_amount(state, employee, row.get("lateMinutes"), day=day, ps=ps)
	if ps.get("earlyDeductionEnabled") is not False:
		amount += late_deduction_amount(state, employee, row.get("earlyMinutes"), minimum=0, day=day, ps=ps)
	return round2(amount)


def employee_basis_label(employee):
	return "على إجمالي الراتب" if employee_calculation_basis(employee) == "gross" else "على الراتب الأساسي"


def slip_wage_info(state, slip, employee):
	"""أجور الكشف المخزّنة، أو المحسوبة للكشوف القديمة (التي سبقت حقول الإجمالي وطريقة الاحتساب).

	الكشوف القديمة حُسبت على الراتب الأساسي فقط؛ لذا تُعرض بطريقة «على الراتب الأساسي»
	مع اشتقاق الأجر بالساعة من اليومي ودقائق العمل بدل تركها صفرًا.
	"""
	slip = slip or {}
	ps = employee_payroll_settings(state, employee or {})
	total = round2(num(slip.get("totalSalary")) or (num(slip.get("baseSalary")) + num(slip.get("totalAllowances"))))
	has_snapshot = any(k in slip for k in ("totalSalary", "calculationBasis", "wageBasis", "hourlyWage"))
	if slip.get("calculationBasis") in ("gross", "base"):
		basis_name = slip.get("calculationBasis")
	elif employee and employee_calculation_basis(employee):
		basis_name = employee_calculation_basis(employee)
	elif has_snapshot:
		basis_name = "gross"
	else:
		basis_name = "gross"
	wage_basis = (num(slip.get("wageBasis")) if slip.get("wageBasis") not in (None, "") else
	              (num(slip.get("baseSalary")) if basis_name == "base" else total))
	daily = num(slip.get("dailyWage")) if slip.get("dailyWage") not in (None, "") else 0.0
	if not daily:
		if ps.get("dailyWageBasis") == "working_days":
			frm, to = date_only(slip.get("fromDate")), date_only(slip.get("toDate"))
			days = len(working_dates(frm, to, state.get("holidays") or [], state.get("settings") or {})) if frm and to else 0
			daily = wage_basis / days if days > 0 else wage_basis / 30.0
		else:
			daily = wage_basis / 30.0
	work_minutes = num(slip.get("workMinutesPerDay") or ps.get("workMinutesPerDay"), 480) or 480
	if slip.get("hourlyWage") not in (None, ""):
		hourly = num(slip.get("hourlyWage"))
	else:
		hourly = daily / (work_minutes / 60.0) if work_minutes else 0.0
	return {
		"totalSalary": total,
		"calculationBasis": basis_name,
		"calculationBasisLabel": "على إجمالي الراتب" if basis_name == "gross" else "على الراتب الأساسي",
		"wageBasis": round2(wage_basis),
		"dailyWage": round2(daily),
		"hourlyWage": round2(hourly),
		"workMinutesPerDay": work_minutes,
	}


def period_columns(state, rows, with_confirm=False):
	"""أعمدة الفترات لكل دوام ظهر في التقرير — عمود لكل فترة ولكل تأكيد.

	كل صف يُعبَّأ في أعمدة دوامه وحده حسب `shiftId`، فاختلاط الدوامات في تقرير
	واحد لا يُخفي فترات بقية الدوامات ولا يُحصر التقرير بدوام الفترتين.
	"""
	shifts = {s.get("id"): s for s in state.get("workShifts") or []}
	used, seen = [], set()
	for row in rows:
		sid = row.get("shiftId") or ""
		if not sid or sid in seen or sid not in shifts:
			continue
		seen.add(sid)
		used.append(shifts[sid])
	used.sort(key=lambda s: s.get("name") or "")
	columns = []
	for shift in used:
		shift_name = shift.get("name") or "دوام"
		for index, period in enumerate(shift_periods(shift)):
			columns.append(column("period:%s:%d" % (shift.get("id"), index),
			                      "%s — %s" % (period["name"], shift_name)))
			# عمود صغير لبصمة التأكيد في تقارير «مع التأكيد» فقط
			if with_confirm and period.get("confirmRequired") is not False:
				columns.append(column("confirm:%s:%d" % (shift.get("id"), index),
				                      "تأكيد %s — %s" % (period["name"], shift_name)))
	return columns


def confirm_value(slot):
	"""نص خلية بصمة التأكيد لفترة: الوقت، أو التأخر عن نهايتها، أو «ناقص»."""
	confirm = slot.get("confirmIn") or ""
	if confirm and slot.get("confirmLate"):
		confirm += " (+%d د)" % slot["confirmLate"]
	if not confirm and slot.get("missingConfirm"):
		return "ناقص"
	return confirm or "—"


def period_values(row, with_confirm=False):
	"""قيم خلايا الفترات لصف واحد."""
	values = {}
	for index, slot in enumerate(row.get("shiftPeriods") or []):
		in_time, out_time = slot.get("in") or "", slot.get("out") or ""
		text = "%s — %s" % (in_time or "—", out_time or "—") if (in_time or out_time) else "—"
		# [تعديل 2026-12-25] إظهار حالة كل فترة (غائب/حاضر/تأخير/مبكر) مع وقتها
		label = slot.get("statusLabel") or ""
		if slot.get("absent"):
			label = label or "غائب"
		elif slot.get("lateMinutes"):
			label = label or ("تأخير %d" % slot["lateMinutes"])
		elif slot.get("earlyMinutes"):
			label = label or ("مبكر %d" % slot["earlyMinutes"])
		if label:
			text += " (%s)" % label
		values["period:%s:%d" % (row.get("shiftId"), index)] = text
		if with_confirm:
			values["confirm:%s:%d" % (row.get("shiftId"), index)] = confirm_value(slot)
	return values


def insert_columns(columns, extra, after_key):
	if not extra:
		return columns
	index = next((i for i, c in enumerate(columns) if c["key"] == after_key), len(columns) - 1)
	return columns[:index + 1] + extra + columns[index + 1:]


def _filters(filters, default_days=30):
	frm = date_only((filters or {}).get("from") or (filters or {}).get("fromDate"))
	to = date_only((filters or {}).get("to") or (filters or {}).get("toDate"))
	if not frm or not to:
		now = datetime.now()
		range_ = month_range(now.year, now.month)
		frm, to = frm or range_["from"], to or range_["to"]
	return frm, to


def run_report(state, report_id, filters=None, columns=None):
	requested_id = report_id
	with_confirm = is_confirm_report(report_id)
	report_id = base_report_id(report_id)
	filters = filters or {}
	frm, to = _filters(filters)
	employees = {e.get("id"): e for e in state.get("employees") or []}
	branches = {b.get("id"): b for b in state.get("branches") or []}
	departments = {d.get("id"): d for d in state.get("departments") or []}
	leave_types = {t.get("id"): t for t in state.get("leaveTypes") or []}

	def emp_name(emp_id):
		emp = employees.get(emp_id) or {}
		return emp.get("name") or ""

	rows = []
	branch_id = (filters.get("branchId") or "").strip()
	department_id = (filters.get("departmentId") or "").strip()
	employee_id = (filters.get("employeeId") or "").strip()
	shift_id = (filters.get("shiftId") or "").strip()

	def keep(emp_id):
		emp = employees.get(emp_id) or {}
		if branch_id and emp.get("branchId") != branch_id:
			return False
		if department_id and emp.get("departmentId") != department_id:
			return False
		if shift_id and emp.get("shiftId") != shift_id:
			return False
		if employee_id and emp_id != employee_id:
			return False
		return True

	if report_id in ("daily_attendance", "late_report", "absence_report", "missing_punches", "overtime_report",
	                 "fingerprint_sheet", "duty_report"):
		status_filter = {"daily_attendance": None, "late_report": "late", "absence_report": "absent",
		                 "missing_punches": "missing_punch", "overtime_report": None,
		                 "fingerprint_sheet": None, "duty_report": None}[report_id]
		punch_map = punch_minutes_index(state, frm, to)
		for r in attendance_for(state, frm, to, {"status": status_filter}):
			if not keep(r.get("empId")):
				continue
			emp = employees.get(r.get("empId")) or {}
			branch = branches.get(r.get("branchId")) or {}
			dept = departments.get(r.get("departmentId")) or {}
			base = {
				"empId": r.get("empId"), "shiftId": r.get("shiftId") or emp.get("shiftId") or "",
				"date": r.get("date"), "employeeNumber": r.get("employeeNumber") or emp.get("employeeNumber") or "",
				"employeeName": r.get("employeeName") or emp.get("name") or "",
				"branchName": branch.get("name") or "", "departmentName": dept.get("name") or "",
				"checkIn": r.get("checkIn") or "", "checkOut": r.get("checkOut") or "",
				"statusLabel": STATUS_LABELS.get(r.get("status"), r.get("status") or ""),
				"sourceLabel": SOURCE_LABELS.get(r.get("source"), r.get("source") or ""),
				"notes": r.get("notes") or "",
			}
			if report_id == "daily_attendance":
				base.update({"workedMinutes": round2(r.get("workedMinutes")), "lateMinutes": round2(r.get("lateMinutes")),
				             "earlyMinutes": round2(r.get("earlyMinutes")), "overtimeMinutes": round2(r.get("overtimeMinutes"))})
				rows.append(base)
			elif report_id == "late_report":
				base.update({"shiftStart": "", "lateMinutes": round2(r.get("lateMinutes")),
				             "earlyMinutes": round2(r.get("earlyMinutes")),
				             "lateDeduction": report_late_deduction(state, emp, r),
				             "convertedToLeave": "نعم" if r.get("convertedToLeave") else "لا"})
				rows.append(base)
			elif report_id == "absence_report":
				# [تعديل 2026-12-28] الخصم بوعاء أجر الموظف وإعداداته الفعّالة (وفق method الاحتساب)
				emp_ps = employee_payroll_settings(state, emp)
				day_wage, _minute, _hour = payroll_rates(state, emp, day=r.get("date"), ps=emp_ps)
				factor = num(emp_ps.get("absenceDeductionDays"), num((state.get("settings") or {}).get("absentDeductionDays"), 1))
				portion = num(r.get("dayPortion"), 1) or 1
				base.update({"dayPortion": portion,
				             "deduction": round2(portion * day_wage * factor)})
				rows.append(base)
			elif report_id == "missing_punches":
				if r.get("status") == "missing_punch":
					rows.append(base)
			elif report_id in ("fingerprint_sheet", "duty_report"):
				times = sorted(punch_map.get("%s|%s" % (r.get("empId"), r.get("date")), set()))
				base.update({
					"dayName": weekday_name(r.get("date")),
					"punches": " | ".join("%02d:%02d" % (t // 60, t % 60) for t in times),
					"lateMinutes": round2(r.get("lateMinutes")), "earlyMinutes": round2(r.get("earlyMinutes")),
					"deduction": report_late_deduction(state, emp, r),
				})
				if report_id == "duty_report" or times:
					rows.append(base)
			else:
				if num(r.get("overtimeMinutes")) > 0:
					# [تعديل 2026-12-28] قيمة الإضافي بأجر الساعة الفعّال للموظف ومعاملات إعداداته
					emp_ps = employee_payroll_settings(state, emp)
					_day, _minute, hourly = payroll_rates(state, emp, day=r.get("date"), ps=emp_ps)
					overtime_amount = 0.0
					if emp_ps.get("overtimeEnabled") is not False and not (
							emp_ps.get("overtimeRequiresApproval") and emp.get("overtimeApproved") is not True):
						multiplier = num(emp_ps.get("overtimeMultiplier"), 1.5)
						overtime_amount = round2(num(r.get("overtimeMinutes")) / 60.0 * hourly * multiplier)
					base.update({"overtimeMinutes": round2(r.get("overtimeMinutes")),
					             "statusLabel": STATUS_LABELS.get(r.get("status"), r.get("status") or ""),
					             "amount": overtime_amount})
					rows.append(base)

	elif report_id in ("monthly_attendance", "attendance_compliance"):
		for emp_id, emp in employees.items():
			if not keep(emp_id) or emp.get("status") == "terminated":
				continue
			summary = attendance_summary_for_employee(state, emp_id, frm, to)
			if not summary["workingDays"]:
				continue
			compliance = round2(summary["presentDays"] / float(summary["workingDays"]) * 100) if summary["workingDays"] else 0
			rows.append({
				"employeeNumber": emp.get("employeeNumber") or "", "employeeName": emp.get("name") or "",
				"branchName": (branches.get(emp.get("branchId")) or {}).get("name") or "",
				"departmentName": (departments.get(emp.get("departmentId")) or {}).get("name") or "",
				"workingDays": summary["workingDays"], "presentDays": summary["presentDays"],
				"absentDays": summary["absentDays"], "halfDays": summary["halfDays"],
				"paidLeaveDays": round2(summary["paidLeaveDays"]), "unpaidLeaveDays": round2(summary["unpaidLeaveDays"]),
				"lateDays": summary["lateDays"], "lateMinutes": round2(summary["lateMinutes"]),
				"overtimeMinutes": round2(summary["overtimeMinutes"]), "compliance": compliance,
				"confirmMissingDays": summary["confirmMissingDays"],
				"confirmLateMinutes": round2(summary["confirmLateMinutes"]),
			})

	elif report_id == "employee_monthly_periods":
		punch_map = punch_minutes_index(state, frm, to)
		for r in attendance_for(state, frm, to):
			if not keep(r.get("empId")):
				continue
			emp = employees.get(r.get("empId")) or {}
			shift = next((s for s in state.get("workShifts") or [] if s.get("id") == (r.get("shiftId") or emp.get("shiftId"))), {})
			# [تعديل 2026-12-25] تمرير الموظف لمعرفة إن كان ملزمًا بالبصمات
			slots = period_slots(state, shift, sorted(punch_map.get("%s|%s" % (r.get("empId"), r.get("date")), set())), emp)
			common = {
				"date": r.get("date"), "dayName": weekday_name(r.get("date")),
				"employeeNumber": r.get("employeeNumber") or emp.get("employeeNumber") or "",
				"employeeName": r.get("employeeName") or emp.get("name") or "",
				"branchName": (branches.get(r.get("branchId")) or {}).get("name") or "",
				"shiftName": shift.get("name") or "",
				"lateMinutes": round2(r.get("lateMinutes")),
				"statusLabel": STATUS_LABELS.get(r.get("status"), r.get("status") or ""),
			}
			if not slots:
				rows.append({**common, "periodName": "—", "periodIn": r.get("checkIn") or "",
				             "periodOut": r.get("checkOut") or "", "periodConfirm": "—",
				             "periodStatus": "",
				             "periodLate": 0, "periodEarly": 0})
				continue
			for slot in slots:
				rows.append({**common, "periodName": slot.get("name") or "فترة", "periodIn": slot.get("in") or "",
				             "periodOut": slot.get("out") or "", "periodConfirm": confirm_value(slot),
				             # [إضافة 2026-12-25] حالة الفترة النصية
				             "periodStatus": slot.get("statusLabel") or ("غائب" if slot.get("absent")
				                             else ("حاضر" if (slot.get("in") or slot.get("out")) else "")),
				             "periodLate": round2(slot.get("lateMinutes")),
				             "periodEarly": round2(slot.get("earlyMinutes"))})

	elif report_id == "raw_punches":
		for rec in state.get("attendanceRecords") or []:
			day = date_only(rec.get("date") or rec.get("checkIn") or rec.get("punchTime"))
			if not day or day < frm or day > to:
				continue
			if not keep(rec.get("empId")):
				continue
			rows.append({
				"date": day, "time": rec.get("punchTime") or rec.get("checkIn") or rec.get("checkOut") or "",
				"employeeId": rec.get("empId") or "", "employeeName": rec.get("employeeName") or emp_name(rec.get("empId")),
				"punchTypeLabel": "دخول" if rec.get("checkIn") else "خروج" if rec.get("checkOut") else "",
				"source": rec.get("source") or "", "deviceId": rec.get("deviceId") or "",
				"branchName": (branches.get(rec.get("branchId")) or {}).get("name") or "",
			})

	elif report_id == "device_status":
		for device in state.get("fingerprintDevices") or []:
			rows.append({
				"name": device.get("name") or "", "branchName": (branches.get(device.get("branchId")) or {}).get("name") or "",
				"deviceIp": device.get("deviceIp") or "", "devicePort": device.get("port") or device.get("devicePort") or "",
				"deviceType": device.get("type") or "", "status": device.get("status") or "",
				"lastSeen": device.get("lastSeen") or "", "lastSyncAt": device.get("lastSyncAt") or "",
				"totalRecords": num(device.get("totalRecords")),
			})

	elif report_id == "leave_balances":
		year = int(num(filters.get("year")) or datetime.now().year)
		for bal in state.get("leaveBalances") or []:
			if num(bal.get("year")) != year or not keep(bal.get("employeeId")):
				continue
			emp = employees.get(bal.get("employeeId")) or {}
			# توحيد الرصيد مع واجهة الأرصدة: إعادة حساب الصيغة نفسها لكل صف قبل عرضه.
			snapshot = ensure_balance(state, bal.get("employeeId"), bal.get("leaveTypeId"), year)
			rows.append({
				"employeeNumber": emp.get("employeeNumber") or "", "employeeName": emp.get("name") or "",
				"departmentName": (departments.get(emp.get("departmentId")) or {}).get("name") or "",
				"leaveType": (leave_types.get(snapshot.get("leaveTypeId") or bal.get("leaveTypeId")) or {}).get("name") or "",
				# توحيد عرض التقرير مع واجهة الأرصدة: يوم واحد بعشري واحد.
				"entitlement": round((float(num(snapshot.get("entitlement")))) + 1e-9, 1),
				"accrued": round((float(num(snapshot.get("accrued")))) + 1e-9, 1),
				"carried": round((float(num(snapshot.get("carried")))) + 1e-9, 1),
				"adjusted": round((float(num(snapshot.get("adjusted")))) + 1e-9, 1),
				"used": round((float(num(snapshot.get("used")))) + 1e-9, 1),
				"converted": round((float(num(snapshot.get("converted")))) + 1e-9, 1),
				"entitlementHours": round((float(num(snapshot.get("entitlementHours")))) + 1e-9, 2),
				"usedHours": round((float(num(snapshot.get("usedHours")))) + 1e-9, 2),
				"balanceHours": round((float(num(snapshot.get("balanceHours")))) + 1e-9, 2),
				"balance": round((float(num(snapshot.get("balance")))) + 1e-9, 1),
			})

	elif report_id == "leave_requests":
		for req in state.get("leaveRequests") or []:
			day = date_only(req.get("fromDate"))
			if day and (day < frm or day > to):
				continue
			if not keep(req.get("employeeId")):
				continue
			emp = employees.get(req.get("employeeId")) or {}
			rows.append({
				"employeeNumber": emp.get("employeeNumber") or "", "employeeName": req.get("employeeName") or emp.get("name") or "",
				"leaveType": (leave_types.get(req.get("leaveTypeId")) or {}).get("name") or "",
				"fromDate": req.get("fromDate"), "toDate": req.get("toDate"), "days": round2(req.get("days")),
				"deductedHours": round((float(num(req.get("deductedHours")))) + 1e-9, 2),
				"deductedMinutes": round((float(num(req.get("deductedMinutes")))) + 1e-9, 2),
				"fromTime": req.get("fromTime") or "", "toTime": req.get("toTime") or "",
				"statusLabel": LEAVE_REQUEST_STATUS.get(req.get("status"), req.get("status") or ""),
				"approvedBy": req.get("approvedBy") or "", "reason": req.get("reason") or "",
			})

	elif report_id == "leave_liability":
		for bal in state.get("leaveBalances") or []:
			if num(bal.get("balance")) <= 0 or not keep(bal.get("employeeId")):
				continue
			emp = employees.get(bal.get("employeeId")) or {}
			# [تعديل 2026-12-28] الالتزام المالي بالإجازات بالأجر اليومي الفعّال (حسب طريقة الاحتساب والإعدادات)
			day_wage, _minute, _hour = payroll_rates(state, emp, day=to)
			snapshot = ensure_balance(state, bal.get("employeeId"), bal.get("leaveTypeId"), num(bal.get("year")))
			balance_hours = round((float(num(snapshot.get("balanceHours"), num(snapshot.get("balance")) * num(snapshot.get("hoursPerDay"), 0)))) + 1e-9, 2)
			rows.append({
				"employeeName": emp.get("name") or "", "leaveType": (leave_types.get(bal.get("leaveTypeId")) or {}).get("name") or "",
				"balance": round2(snapshot.get("balance")), "balanceHours": balance_hours,
				"dailyWage": round2(day_wage),
				"liability": round2(num(snapshot.get("balance")) * day_wage),
			})

	elif report_id == "late_conversions":
		for conv in state.get("lateConversions") or []:
			if not keep(conv.get("empId")):
				continue
			rows.append({
				"year": conv.get("year"), "monthName": MONTHS_AR[(num(conv.get("month"), 1) - 1) % 12],
				"employeeName": conv.get("employeeName") or emp_name(conv.get("empId")),
				"lateMinutes": round2(conv.get("lateMinutes")), "convertedMinutes": round2(conv.get("convertedMinutes")),
				"days": round2(conv.get("days")), "leaveTypeName": conv.get("leaveTypeName") or "",
			})

	elif report_id in ("payroll_summary", "payslip_register"):
		month = int(num(filters.get("month"))) if filters.get("month") else None
		year = int(num(filters.get("year"))) if filters.get("year") else None
		for slip in state.get("payslips") or []:
			if month and num(slip.get("month")) != month:
				continue
			if year and num(slip.get("year")) != year:
				continue
			if not keep(slip.get("employeeId")):
				continue
			base = {
				"period": "%s/%s" % (slip.get("month"), slip.get("year")),
				"branchName": (branches.get(slip.get("branchId")) or {}).get("name") or "",
				"employeeNumber": slip.get("employeeNumber") or "", "employeeName": slip.get("employeeName") or "",
				"grossSalary": round2(slip.get("grossSalary")), "totalDeductionsAll": round2(slip.get("totalDeductionsAll")),
				"netSalary": round2(slip.get("netSalary")), "statusLabel": PS_STATUS.get(slip.get("status"), slip.get("status") or ""),
			}
			if report_id == "payslip_register":
				emp_register = employees.get(slip.get("employeeId")) or {}
				wage = slip_wage_info(state, slip, emp_register)
				base.update({
					"month": slip.get("month"), "year": slip.get("year"),
					"baseSalary": round2(slip.get("baseSalary")), "totalAllowances": round2(slip.get("totalAllowances")),
					"totalSalary": wage["totalSalary"],
					"calculationBasisLabel": wage["calculationBasisLabel"],
					"dailyWage": wage["dailyWage"], "hourlyWage": wage["hourlyWage"],
					"overtimeAmount": round2(slip.get("overtimeAmount")), "absenceDeduction": round2(slip.get("absenceDeduction")),
					"lateDeduction": round2(slip.get("lateDeduction")), "gosiEmployeeShare": round2(slip.get("gosiEmployeeShare")),
				})
				base["_allowances"] = {}
				for item in slip.get("allowances") or []:
					name = (item.get("name") or "").strip()
					if name:
						base["_allowances"][name] = round2(num(base["_allowances"].get(name)) + num(item.get("amount")))
			rows.append(base)

	elif report_id == "salary_deductions":
		# [إضافة 2026-12-28] تقرير خصومات الرواتب: الكميات الخام والفعّالة (× المعامل) من القسيمة
		# محفوظة، والمبالغ من كشف الراتب نفسه؛ عمودا «الفعّالة» يعكسان إعدادات المعامل الحالية.
		has_range = bool(filters.get("from") or filters.get("to") or filters.get("fromDate") or filters.get("toDate"))
		period_id = str(filters.get("periodId") or "").strip()
		periods_map = {p.get("id"): p for p in state.get("payrollPeriods") or []}
		# [تعديل 2026-12-28] عند اختيار فترة محددة تكون هي المرجع بدل نطاق التاريخ العام،
		# وعند تمرير شهر/سنة فقط يُشتق نطاق التاريخ منهما بدل افتراض الشهر الحالي.
		month = int(num(filters.get("month"))) if filters.get("month") and not has_range and not period_id else None
		year = int(num(filters.get("year"))) if filters.get("year") and not has_range and not period_id else None
		range_from, range_to = frm, to
		if period_id:
			selected_period = periods_map.get(period_id) or {}
			range_from = date_only(selected_period.get("fromDate")) or ""
			range_to = date_only(selected_period.get("toDate")) or ""
		elif not has_range and (month or year):
			derived = month_range(year or datetime.now().year, month or datetime.now().month)
			range_from, range_to = derived["from"], derived["to"]
		status_filter = str(filters.get("status") or "").strip()
		settings = state.get("settings") or {}
		for slip in state.get("payslips") or []:
			emp_slip = employees.get(slip.get("employeeId")) or {}
			# [تعديل 2026-12-28] معاملات كل موظف الفعّالة بدل الإعدادات العامة
			ps = employee_payroll_settings(state, emp_slip)
			late_multiplier = num(ps.get("lateDeductionMultiplier"), 1)
			late_mode = ps.get("lateDeductionMode") or "per_minute"
			absence_factor = num(ps.get("absenceDeductionDays"), num(settings.get("absentDeductionDays"), 1))
			if branch_id and (slip.get("branchId") or emp_slip.get("branchId") or "") != branch_id:
				continue
			if department_id and (slip.get("departmentId") or emp_slip.get("departmentId") or "") != department_id:
				continue
			if shift_id and (emp_slip.get("shiftId") or "") != shift_id:
				continue
			if employee_id and slip.get("employeeId") != employee_id:
				continue
			if period_id and slip.get("periodId") != period_id:
				continue
			if month and num(slip.get("month")) != month:
				continue
			if year and num(slip.get("year")) != year:
				continue
			if status_filter and (slip.get("status") or "") != status_filter:
				continue
			period = periods_map.get(slip.get("periodId")) or {}
			slip_from = date_only(slip.get("fromDate") or period.get("fromDate"))
			slip_to = date_only(slip.get("toDate") or period.get("toDate"))
			if not slip_from or not slip_to:
				range_ = month_range(int(num(slip.get("year")) or datetime.now().year),
				                     int(num(slip.get("month")) or datetime.now().month))
				slip_from, slip_to = range_["from"], range_["to"]
			if (range_from and slip_to < range_from) or (range_to and slip_from > range_to):
				continue
			late_raw = round2(slip.get("lateMinutes"))
			if late_raw <= 0 or late_mode == "none":
				late_effective = 0.0
			elif late_mode == "per_hour_block":
				late_effective = round2(math.ceil(late_raw / 60.0) * 60 * late_multiplier)
			else:
				late_effective = round2(late_raw * late_multiplier)
			absent_raw = round2(slip.get("absentDays"))
			wage = slip_wage_info(state, slip, emp_slip)
			rows.append({
				"period": "%s/%s" % (slip.get("month"), slip.get("year")),
				"employeeNumber": slip.get("employeeNumber") or emp_slip.get("employeeNumber") or "",
				"employeeName": slip.get("employeeName") or emp_slip.get("name") or "",
				"branchName": (branches.get(slip.get("branchId") or emp_slip.get("branchId")) or {}).get("name") or "",
				"departmentName": (departments.get(slip.get("departmentId") or emp_slip.get("departmentId")) or {}).get("name") or "",
				"statusLabel": PS_STATUS.get(slip.get("status"), slip.get("status") or ""),
				"totalSalary": wage["totalSalary"],
				"calculationBasisLabel": wage["calculationBasisLabel"],
				"wageBasis": wage["wageBasis"],
				"dailyWage": wage["dailyWage"],
				"hourlyWage": wage["hourlyWage"],
				"lateMinutes": late_raw, "effectiveLateMinutes": late_effective,
				"lateDeduction": round2(slip.get("lateDeduction")),
				"earlyMinutes": round2(slip.get("earlyMinutes")),
				"earlyDeduction": round2(slip.get("earlyDeduction")),
				"absentDays": absent_raw,
				"effectiveAbsentDays": round2(absent_raw * absence_factor),
				"absenceDeduction": round2(slip.get("absenceDeduction")),
				"halfDays": round2(slip.get("halfDays")),
				"halfDayDeduction": round2(slip.get("halfDayDeduction")),
				"unpaidLeaveDeduction": round2(slip.get("unpaidLeaveDeduction")),
				"missingPunchDeduction": round2(slip.get("missingPunchDeduction")),
				"gosiEmployeeShare": round2(slip.get("gosiEmployeeShare")),
				"advanceDeduction": round2(slip.get("advanceDeduction")),
				"loanDeduction": round2(slip.get("loanDeduction")),
				"tax": round2(slip.get("tax")),
				"otherDeductions": round2(num(slip.get("otherDeductions")) + num(slip.get("manualDeductions"))
				                         + num(slip.get("variableDeductionsTotal"))),
				"grossSalary": round2(slip.get("grossSalary")),
				"totalDeductionsAll": round2(slip.get("totalDeductionsAll")),
				"netSalary": round2(slip.get("netSalary")),
			})

	elif report_id == "department_report":
		agg = {}
		for emp_id, emp in employees.items():
			if emp.get("status") == "terminated":
				continue
			key = emp.get("departmentId") or ""
			item = agg.setdefault(key, {"employees": 0, "total": 0.0,
			                            "departmentName": (departments.get(key) or {}).get("name") or "بدون قسم",
			                            "branchName": (branches.get(emp.get("branchId")) or {}).get("name") or ""})
			item["employees"] += 1
			# [تعديل 2026-12-28] تكلفة الرواتب = إجمالي الراتب (الأساسي + البدلات الفعّالة)
			item["total"] += employee_total_salary(state, emp, to)
		for item in agg.values():
			rows.append({"departmentName": item["departmentName"], "branchName": item["branchName"],
			             "employees": item["employees"], "totalSalaries": round2(item["total"]),
			             "averageSalary": round2(item["total"] / item["employees"]) if item["employees"] else 0})

	elif report_id == "employee_list":
		day = today_iso()
		for emp_id, emp in employees.items():
			if not keep(emp_id):
				continue
			wage = employee_wage_summary(state, emp, day)
			rows.append({
				"employeeNumber": emp.get("employeeNumber") or "", "employeeName": emp.get("name") or "",
				"branchName": (branches.get(emp.get("branchId")) or {}).get("name") or "",
				"departmentName": (departments.get(emp.get("departmentId")) or {}).get("name") or "",
				"jobTitle": emp.get("jobTitle") or "", "joinDate": emp.get("joinDate") or "",
				"baseSalary": round2(emp.get("baseSalary")),
				"totalSalary": wage["totalSalary"], "calculationBasisLabel": wage["calculationBasisLabel"],
				"dailyWage": wage["dailyWage"], "hourlyWage": wage["hourlyWage"],
				"statusLabel": EMP_STATUS.get(emp.get("status"), emp.get("status") or ""),
				"phone": emp.get("phone") or "",
			})

	elif report_id == "contract_expiry":
		today = today_iso()
		for contract in state.get("contracts") or []:
			if not contract.get("endDate"):
				continue
			left = (datetime.strptime(date_only(contract["endDate"]), "%Y-%m-%d") - datetime.strptime(today, "%Y-%m-%d")).days
			if left > 90:
				continue
			rows.append({"type": "عقد", "employeeName": emp_name(contract.get("employeeId")),
			             "title": contract.get("contractType") or "عقد عمل", "endDate": contract.get("endDate"), "daysLeft": left})
		for doc in state.get("employeeDocuments") or []:
			if not doc.get("expiryDate"):
				continue
			left = (datetime.strptime(date_only(doc["expiryDate"]), "%Y-%m-%d") - datetime.strptime(today, "%Y-%m-%d")).days
			if left > 90:
				continue
			rows.append({"type": "مستند", "employeeName": emp_name(doc.get("employeeId")),
			             "title": doc.get("name") or "", "endDate": doc.get("expiryDate"), "daysLeft": left})

	elif report_id == "advances_loans":
		for adv in state.get("advances") or []:
			rows.append({"kind": "سلفة", "employeeName": adv.get("employeeName") or emp_name(adv.get("employeeId")),
			             "totalAmount": round2(adv.get("totalAmount")), "remainingAmount": round2(adv.get("remainingAmount")),
			             "monthly": round2(adv.get("monthlyDeduction")), "statusLabel": adv.get("status") or ""})
		for loan in state.get("loans") or []:
			rows.append({"kind": "قرض", "employeeName": emp_name(loan.get("employeeId")),
			             "totalAmount": round2(loan.get("totalAmount")), "remainingAmount": round2(loan.get("remainingAmount")),
			             "monthly": round2(loan.get("monthlyPayment")), "statusLabel": loan.get("status") or ""})

	elif report_id == "audit_log":
		for entry in reversed(state.get("auditLog") or []):
			if entry.get("at", "") < frm:
				continue
			rows.append({"at": entry.get("at"), "userName": entry.get("userName"), "action": entry.get("action"),
			             "module": entry.get("module"), "details": entry.get("details"), "ip": entry.get("ip")})

	elif report_id == "tasks_report":
		today = today_iso()
		for task in state.get("tasks") or []:
			if not keep(task.get("employeeId")):
				continue
			overdue = bool(task.get("dueDate")) and date_only(task["dueDate"]) < today and task.get("status") not in ("completed", "cancelled")
			rows.append({"title": task.get("title") or "", "employeeName": task.get("employeeName") or "",
			             "assignedTo": task.get("assignedTo") or "", "dueDate": task.get("dueDate") or "",
			             "progress": round2(task.get("progress")), "statusLabel": TASK_STATUS_LABELS.get(task.get("status"), task.get("status") or ""),
			             "overdue": "نعم" if overdue else "لا"})

	elif report_id == "daily_works":
		today = today_iso()
		status_filter = str(filters.get("status") or "").strip()
		for work in state.get("dailyWorks") or []:
			day = date_only(work.get("workDate")) or today
			if day < frm or day > to or not keep(work.get("employeeId")):
				continue
			if status_filter and work.get("status") != status_filter:
				continue
			emp = employees.get(work.get("employeeId")) or {}
			rows.append({
				"workDate": day, "assignmentNo": work.get("assignmentNo") or "",
				"entryNo": work.get("no") or "",
				"employeeNumber": work.get("employeeNumber") or emp.get("employeeNumber") or "",
				"employeeName": work.get("employeeName") or emp.get("name") or "",
				"branchName": (branches.get(work.get("branchId")) or {}).get("name") or "",
				"departmentName": (departments.get(work.get("departmentId")) or {}).get("name") or "",
				"taskCode": work.get("taskCode") or "", "title": work.get("title") or "",
				"sourceLabel": DAILY_WORK_SOURCE_LABELS.get(work.get("source"), "مهمة يومية"),
				"assignedBy": work.get("assignedBy") or "",
				"priorityLabel": DAILY_WORK_PRIORITY_LABELS.get(work.get("priority"), work.get("priority") or ""),
				"dueDate": date_only(work.get("dueDate")), "dueTime": work.get("dueTime") or "",
				"startTime": work.get("startTime") or "", "endTime": work.get("endTime") or "",
				"resultLabel": DAILY_WORK_RESULT_LABELS.get(work.get("result"), ""),
				"pledgeLabel": "نعم" if work.get("pledge") else "لا",
				"punchedLabel": "نعم" if work.get("punched") else "لا",
				"submittedLabel": str(work.get("submittedAt") or "").replace("T", " ")[:16],
				"statusLabel": DAILY_WORK_STATUS_LABELS.get(work.get("status"), work.get("status") or ""),
				"progress": round2(work.get("progress")),
				"acceptedLabel": "نعم" if work.get("acceptedAt") else "لا",
				"employeeNote": work.get("employeeNote") or "", "managerNote": work.get("managerNote") or "",
				"reply": work.get("reply") or "", "commentsCount": len(work.get("comments") or []),
			})

	elif report_id == "daily_works_aggregate":
		today = today_iso()
		status_filter = str(filters.get("status") or "").strip()
		task_filter = str(filters.get("taskTypeId") or "").strip()
		only_missing = str(filters.get("missing") or "") in ("1", "true", "yes")
		agg = {}
		for work in state.get("dailyWorks") or []:
			day = date_only(work.get("workDate")) or today
			if day < frm or day > to or not keep(work.get("employeeId")):
				continue
			if status_filter and work.get("status") != status_filter:
				continue
			if task_filter and work.get("taskTypeId") != task_filter:
				continue
			if only_missing and work.get("submittedAt") and work.get("result") == "done":
				continue
			emp = employees.get(work.get("employeeId")) or {}
			key = "%s|%s" % (work.get("employeeId"), work.get("taskTypeId") or work.get("title"))
			item = agg.setdefault(key, {
				"employeeNumber": work.get("employeeNumber") or emp.get("employeeNumber") or "",
				"employeeName": work.get("employeeName") or emp.get("name") or "",
				"branchName": (branches.get(work.get("branchId")) or {}).get("name") or "",
				"taskCode": work.get("taskCode") or "", "taskName": work.get("title") or "",
				"sourceLabel": DAILY_WORK_SOURCE_LABELS.get(work.get("source"), "مهمة يومية"),
				"assignmentsCount": 0, "codes": set(),
				"total": 0, "done": 0, "notDone": 0, "notSent": 0, "withComments": 0})
			if work.get("assignmentNo"):
				item["codes"].add(str(work["assignmentNo"]))
			item["total"] += 1
			if work.get("result") == "done":
				item["done"] += 1
			elif work.get("result") == "not_done":
				item["notDone"] += 1
			if not work.get("submittedAt"):
				item["notSent"] += 1
			if work.get("comments"):
				item["withComments"] += 1
		for item in agg.values():
			codes = sorted(item.pop("codes"))
			item["assignmentsCount"] = len(codes)
			item["assignmentNos"] = "، ".join(codes)
		rows.extend(sorted(agg.values(), key=lambda r: (-r["total"], r["employeeName"], r["taskName"])))

	elif report_id == "daily_works_monthly":
		today = today_iso()
		agg = {}
		for work in state.get("dailyWorks") or []:
			day = date_only(work.get("workDate")) or today
			if day < frm or day > to or not keep(work.get("employeeId")):
				continue
			emp_id = work.get("employeeId")
			emp = employees.get(emp_id) or {}
			item = agg.setdefault(emp_id, {
				"employeeNumber": work.get("employeeNumber") or emp.get("employeeNumber") or "",
				"employeeName": work.get("employeeName") or emp.get("name") or "",
				"branchName": (branches.get(work.get("branchId")) or {}).get("name") or "",
				"departmentName": (departments.get(work.get("departmentId")) or {}).get("name") or "",
				"total": 0, "approved": 0, "completed": 0, "inProgress": 0, "assignedOnly": 0,
				"partial": 0, "rejected": 0, "overdue": 0, "done": 0,
			})
			status = work.get("status") or "assigned"
			progress = num(work.get("progress"))
			item["total"] += 1
			if status == "approved":
				item["approved"] += 1
			elif status == "completed":
				item["completed"] += 1
			elif status == "in_progress":
				item["inProgress"] += 1
			elif status == "accepted":
				item["accepted"] += 1
			elif status == "assigned":
				item["assignedOnly"] += 1
			elif status == "rejected":
				item["rejected"] += 1
			if 0 < progress < 100 and status not in ("approved", "rejected", "cancelled"):
				item["partial"] += 1
			if status in DAILY_WORK_OPEN and date_only(work.get("dueDate")) and date_only(work["dueDate"]) < today:
				item["overdue"] += 1
			if status == "approved" or (status == "completed" and progress >= 100):
				item["done"] += 1
		for item in agg.values():
			item["completionRate"] = round2(item["done"] / float(item["total"]) * 100) if item["total"] else 0
			item.pop("done", None)
			rows.append(item)
		rows.sort(key=lambda r: (-r["completionRate"], r["employeeName"]))

	elif report_id == "self_requests":
		for req in state.get("selfRequests") or []:
			rows.append({"createdAt": req.get("createdAt"), "employeeName": req.get("employeeName") or "",
			             "typeLabel": REQUEST_TYPE_LABELS.get(req.get("type"), req.get("type") or ""),
			             "subject": req.get("subject") or "", "amount": round2(req.get("amount")),
			             "statusLabel": LEAVE_REQUEST_STATUS.get(req.get("status"), req.get("status") or "")})

	report_columns = COLUMNS.get(requested_id) or COLUMNS.get(report_id, [])
	if columns and isinstance(columns, list) and columns:
		wanted = [c for c in columns if isinstance(c, str)]
		if wanted:
			report_columns = [c for c in report_columns if c["key"] in wanted]
	if report_id == "payslip_register":
		names = [t.get("name") for t in sorted(state.get("allowanceTypes") or [], key=lambda t: t.get("name") or "") if t.get("name")]
		for row in rows:
			for name in (row.get("_allowances") or {}):
				if name not in names:
					names.append(name)
		for row in rows:
			values = row.pop("_allowances", None) or {}
			for name in names:
				row["alw:%s" % name] = round2(values.get(name, 0))
		report_columns = insert_columns(report_columns, [{"key": "alw:%s" % n, "label": n, "type": "money"} for n in names], "totalAllowances")
	if report_id in PERIOD_REPORTS:
		rows = attach_shift_periods(state, rows, frm, to)
		for row in rows:
			row.update(period_values(row, with_confirm))
		extra = []
		if not any(c["key"] == "shiftName" for c in report_columns):
			extra.append({"key": "shiftName", "label": "الدوام", "type": "text"})
		extra.extend(period_columns(state, rows, with_confirm))
		report_columns = insert_columns(report_columns, extra, "employeeName")
	skip_total = {"lateMinutes"} if report_id == "employee_monthly_periods" else set()
	totals = {}
	for col in report_columns:
		if col.get("type") in ("number", "money") and col["key"] not in skip_total:
			total = sum(num(r.get(col["key"])) for r in rows)
			if total:
				totals[col["key"]] = round2(total)
	catalog = next((r for r in REPORT_CATALOG if r["id"] == requested_id), {})
	return {
		"id": requested_id, "title": catalog.get("name", requested_id), "category": catalog.get("category", ""),
		"columns": report_columns, "rows": rows, "from": frm, "to": to, "count": len(rows),
		"totals": totals,
		"generatedAt": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z"),
	}
