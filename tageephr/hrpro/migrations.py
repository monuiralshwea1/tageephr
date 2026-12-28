"""ترحيلات حالة tageephr داخل مستودع سفرايب.

هذه الميجريشنز تعمل من patch سجل Frappe عند تنفيذ bench migrate.
لا تغيّر الفترات المغلقة ولا الكشوف المدفوعة، ولا تحذف سجلات تدقيق أو كشوف.
"""
from __future__ import annotations

from typing import Dict, Any

from . import engine, store


CALCULATION_BASIS_MIGRATION = "2026-12-28-calculation-basis-v1"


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
