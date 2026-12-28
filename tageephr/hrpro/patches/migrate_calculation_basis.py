"""Patch migration: توحيد طريقة احتساب الأجور وإعادة حساب الفترات المفتوحة."""
from __future__ import annotations

from ..migrations import migrate_calculation_basis


def execute():
    """تشغيل الترحيل عند bench --site <site> migrate."""
    migrate_calculation_basis()
