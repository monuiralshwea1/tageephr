"""ترحيلات حالة tageephr داخل مستودع سفرايب.

هذه الميجريشنز تعمل من patch سجل Frappe عند تنفيذ bench migrate.
لا تغيّر الفترات المغلقة ولا الكشوف المدفوعة، ولا تحذف سجلات تدقيق أو كشوف.
"""
from __future__ import annotations

from typing import Dict, Any

from . import engine, store
from .utils import num, round2


CALCULATION_BASIS_MIGRATION = "2026-12-28-calculation-basis-v1"
ANNUAL_SUBTYPE_MIGRATION = "2026-12-30-annual-leave-hours-v1"


def migrate_annual_leave_subtypes() -> Dict[str, Any]:
	"""ترحيل الإجازات السنوية القديمة ودعم الإجازات الفرعية بالساعات."""
	state = store.load_state()
	migrations = state.setdefault("_migrations", {})
	if migrations.get("annual_leave_hours") == ANNUAL_SUBTYPE_MIGRATION:
		return {"skipped": True, "migration": ANNUAL_SUBTYPE_MIGRATION}

	annual = next((t for t in (state.get("leaveTypes") or [])
	               if t.get("id") == "lt_annual" or "سنوي" in str(t.get("name") or "")), None)
	if annual:
		annual.setdefault("leaveCategory", "annual")
		annual.setdefault("unitMode", "full_day")
		annual.setdefault("parentLeaveTypeId", "")
		annual.setdefault("deductFromParent", False)
		annual.setdefault("hoursPerWorkingDay", 0)
	else:
		annual = {"id": "lt_annual", "name": "إجازة سنوية", "daysPerYear": 30,
		          "leaveCategory": "annual", "unitMode": "full_day", "parentLeaveTypeId": "",
		          "deductFromParent": False, "hoursPerWorkingDay": 0,
		          "isPaid": True, "isCarryOver": True, "accrual": "monthly", "requiresApproval": True,
		          "countWeekends": False, "color": "#2563eb"}
		state.setdefault("leaveTypes", []).append(annual)

	short = next((t for t in (state.get("leaveTypes") or [])
	              if t.get("id") == "lt_annual_short" or "سنوية قصيرة" in str(t.get("name") or "")), None)
	if not short:
		short = {"id": "lt_annual_short", "name": "إجازة سنوية قصيرة", "daysPerYear": 0,
		         "leaveCategory": "annual_short", "unitMode": "partial_hours",
		         "parentLeaveTypeId": annual["id"], "deductFromParent": True,
		         "hoursPerWorkingDay": 0, "isPaid": True, "isCarryOver": False,
		         "accrual": "manual", "requiresApproval": True, "countWeekends": False,
		         "minMinutes": 15, "maxMinutes": 600, "color": "#7c3aed"}
		state.setdefault("leaveTypes", []).append(short)

	for leave_type in state.get("leaveTypes") or []:
		leave_type.setdefault("unitMode", "full_day")
		leave_type.setdefault("parentLeaveTypeId", "")
		leave_type.setdefault("deductFromParent", False)
		leave_type.setdefault("hoursPerWorkingDay", 0)

	# ضبط أرصدة الموظفين الرئيسية والحقول الساعية المشتقة.
	for balance in state.get("leaveBalances") or []:
		if balance.get("leaveTypeId") == annual["id"]:
			balance.setdefault("usedHours", round2(num(balance.get("used")) * 10))
			balance.setdefault("balanceHours", round2(num(balance.get("balance")) * 10))
			balance.setdefault("entitlementHours", round2(num(balance.get("entitlement")) * 10))

	migrations["annual_leave_hours"] = ANNUAL_SUBTYPE_MIGRATION
	store.save(state)
	return {"skipped": False, "migration": ANNUAL_SUBTYPE_MIGRATION,
	        "annualTypeId": annual["id"], "shortTypeId": short["id"]}


def migrate_calculation_basis() -> Dict[str, Any]:
    """توحيد طريقة الاحتساب الافتراضية وإعادة احتساب الفترات المفتوحة.

    - الموظف بدون طريقة احتساب: gross افتراضيًا.
    - الموظف الذي اختار base يبقى base.
    - الفترات closed لا تُعدّل.
    - الكشوف paid لا تُعدّل.
    - الكشوف المعتمدة قد يُعاد حسابها وترفع إلى draft فقط في النشر المتحكم.
    """
    state = store.load_state()

    migrations = state.setdefault("_migrations", {})
    if not isinstance(migrations, dict):
        migrations = {}
        state["_migrations"] = migrations

    if migrations.get("calculation_basis") == CALCULATION_BASIS_MIGRATION:
        return {"skipped": True, "migration": CALCULATION_BASIS_MIGRATION}

    employee_count = 0
    for employee in state.get("employees") or []:
        if not isinstance(employee, dict):
            continue
        basis = str(employee.get("calculationBasis") or "").strip().lower()
        if basis not in ("gross", "base"):
            employee["calculationBasis"] = "gross"
            employee_count += 1

    period_count = 0
    slip_updated = 0
    slip_created = 0

    for period in state.get("payrollPeriods") or []:
        if not isinstance(period, dict):
            continue
        if str(period.get("status") or "").strip().lower() in ("closed", "paid"):
            continue

        period_count += 1
        recalculated = engine.compute_payroll(state, period)

        for slip in recalculated:
            if not isinstance(slip, dict):
                continue

            employee_id = slip.get("employeeId")
            index = next((
                i for i, existing in enumerate(state.get("payslips") or [])
                if existing.get("periodId") == period.get("id")
                and existing.get("employeeId") == employee_id
            ), -1)

            if index >= 0:
                existing = state["payslips"][index]
                if existing.get("status") == "paid":
                    continue

                slip["id"] = existing.get("id") or engine.uid("ps_")
                slip["status"] = existing.get("status") or "draft"
                slip["createdAt"] = existing.get("createdAt") or slip.get("createdAt")
                state["payslips"][index] = slip
                slip_updated += 1
            else:
                slip["id"] = engine.uid("ps_")
                slip["status"] = "draft"
                state.setdefault("payslips", []).append(slip)
                slip_created += 1

    migrations["calculation_basis"] = CALCULATION_BASIS_MIGRATION
    store.save(state)

    return {
        "skipped": False,
        "migration": CALCULATION_BASIS_MIGRATION,
        "employees_defaulted": employee_count,
        "periods_recalculated": period_count,
        "slips_updated": slip_updated,
        "slips_created": slip_created,
    }
