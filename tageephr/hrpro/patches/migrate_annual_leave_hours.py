"""ترحيل الإجازة السنوية والأنواع الفرعية بالساعات."""
from __future__ import annotations

from ..migrations import migrate_annual_leave_subtypes


def execute():
	migrate_annual_leave_subtypes()
