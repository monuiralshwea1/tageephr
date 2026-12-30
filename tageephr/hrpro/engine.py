"""محرك الموارد البشرية — منقول من hrpro/src/hr-engine.js."""
from __future__ import annotations

import json
import math
import time
from datetime import datetime

from .defaults import DEFAULT_PAYROLL_SETTINGS
from .utils import (
	add_days, date_only, days_between, each_date, is_workday, js_day_of_week, month_range,
	num, parse_time_to_minutes, round2, today_iso, uid, working_dates,
)

LEAVE_STATUS_LABELS = {
	"present": "حاضر", "late": "متأخر", "half_day": "نصف يوم", "absent": "غائب",
	"leave": "إجازة", "holiday": "عطلة رسمية", "weekend": "عطلة أسبوعية",
	"missing_punch": "بصمة ناقصة", "remote": "عمل عن بعد", "future": "لم يحن بعد",
}

CORRECTION_TYPES = ["present", "late", "half_day", "absent", "leave", "remote", "task", "missing_punch", "weekend", "holiday"]

# طرق تأكيد الحضور المتاحة لكل موظف (device = بصمة الجهاز الافتراضية)
CONFIRM_MODES = ("device", "both", "self", "none")


def employee_confirm_mode(employee):
	"""طريقة تأكيد الحضور المضبوطة على الموظف نفسه (device/both/self/none)."""
	mode = str((employee or {}).get("attendanceConfirmMode") or "").strip().lower()
	return mode if mode in CONFIRM_MODES else "device"


def employee_confirm_required(employee):
	"""هل يُلزم الموظف ببصمة التأكيد؟ (خيار «هل للموظف بصمة تأكيد» في ملفه).

	عند إلغائه لا يُطالب الموظف ببصمة التأكيد ولو كانت فترة دوامه تتطلبها،
	ولا تُحتسب بصمته ناقصة بسببها، مع بقاء إلزام بصمة الدخول والخروج.
	"""
	return (employee or {}).get("confirmPunchRequired") is not False


def period_confirm_mode(employee, period):
	"""طريقة تأكيد الحضور الفعلية لفترة دوام واحدة.

	إعداد الموظف (both/self/none) يتقدّم على إعداد الفترة. أمّا الموظف على بصمة
	الجهاز فإذا أُلغي «تأكيد الحضور مطلوب لهذه الفترة» تصبح هذه الفترة «بدون
	تأكيد» وحدها: لا تُطالب ببصمة دخول/خروج ولا تُحتسب بصمتها الناقصة، بينما تبقى
	الفترات الأخرى مطالِبة ببصمتها.
	"""
	# [تعديل 2026-12-25] هذا التابع يخص بصمة التأكيد وحدها؛ إلزام الدخول والخروج
	# يُقرأ من punches_required_for ولا يتأثر بإلغاء التأكيد.
	mode = employee_confirm_mode(employee)
	if mode != "device":
		return mode
	return "device" if (period or {}).get("confirmRequired", True) else "none"


# ───── [تعطيل 2026-12-25] الكود الأصلي لـ confirmation_mode — معطّل ومحفوظ للرجوع إليه ─────
# كان يعتبر الموظف «بدون تأكيد — حضور إداري» إذا كانت كل فترات دوامه لا تتطلب بصمة
# تأكيد، فيُحسب حاضرًا بلا أي بصمة. وهذا سبب احتساب أيام بلا بصمات حضورًا.
# def confirmation_mode(employee, info=None):
# 	"""طريقة تأكيد الحضور الفعلية للموظف على مستوى اليوم.
# 
# 	إعداد الموظف يتقدّم على إعداد الدوام: 
# 		device  = بصمة جهاز البصمة (الأصل)
# 		both    = تُقبل بصمة الجهاز أو تأكيد النظام/الجوال
# 		self    = تأكيد من النظام/الجوال فقط
# 		none    = بدون تأكيد — حضور إداري لا يُحتسب غيابًا
# 	وإذا عطّلت كل فترات الدوام التأكيد يُعامل الموظف كحضور إداري.
# 	"""
# 	mode = employee_confirm_mode(employee)
# 	if mode == "device" and info and not any(p.get("confirmRequired", True) for p in info.get("periods") or []):
# 		mode = "none"
# 	return mode
# ───── نهاية الكود الأصلي ─────
# [تعديل 2026-12-25] طريقة تأكيد الحضور من ملف الموظف وحده.
# «تأكيد الحضور مطلوب لهذه الفترة» في الدوام يخص بصمة التأكيد (البصمة الثالثة)
# فقط، ولا يُلغي إلزام بصمتي الدخول والخروج.
def confirmation_mode(employee, info=None):
	"""طريقة تأكيد الحضور على مستوى اليوم — من إعداد الموظف وحده."""
	return employee_confirm_mode(employee)


# [إضافة 2026-12-25] الفصل بين بصمة التأكيد وبين إلزام بصمتي الدخول والخروج.
# كل موظف ملزم ببصمة الدخول والخروج في كل فترة، إلا الموظف المضبوط صراحة على
# «بدون تأكيد — حضور إداري» (attendanceConfirmMode = none).
def punches_required_for(employee):
	return employee_confirm_mode(employee) != "none"


def state_confirm_mode(state, emp_id):
	"""طريقة تأكيد الحضور لموظف داخل الحالة (مع إعداد فترات دوامه)."""
	emp = find_employee(state, emp_id)
	return confirmation_mode(emp, shift_info(find_shift(state, emp)))


def _now() -> str:
	return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")


# ───────────────────────── أدوات مساعدة ─────────────────────────
def find_employee(state, emp_id):
	for emp in state.get("employees") or []:
		if emp.get("id") == emp_id or emp.get("employeeNumber") == emp_id or emp.get("username") == emp_id:
			return emp
	return None


def find_shift(state, employee):
	if not employee or not employee.get("shiftId"):
		return None
	for shift in state.get("workShifts") or []:
		if shift.get("id") == employee["shiftId"]:
			return shift
	return None


def _period_settings_overrides(obj):
	"""تخصيصات إعدادات الدوام المخزّنة على فترة الدوام (أو فترة الرواتب للتوافق الخلفي)."""
	if not isinstance(obj, dict):
		return {}
	mode = str(obj.get("periodSettingsMode") or "system").strip().lower()
	if mode != "custom":
		return {}
	overrides = obj.get("periodSettings")
	return overrides if isinstance(overrides, dict) else {}


def _period_settings_fields(obj):
	"""حقول التخصيص التي تُنسخ مع فترة الدوام إلى محرك الحساب."""
	overrides = _period_settings_overrides(obj)
	return {"periodSettingsMode": "custom" if overrides else "system",
	        "periodSettings": dict(overrides)}


def shift_info(shift):
	if not shift or not isinstance(shift.get("periods"), list) or not shift["periods"]:
		return None
	periods = []
	for p in shift["periods"]:
		start = parse_time_to_minutes(p.get("startTime"))
		end = parse_time_to_minutes(p.get("endTime"))
		if start is None or end is None:
			continue
		entry_end = parse_time_to_minutes(p.get("entryEndTime"))
		late_allowed = parse_time_to_minutes(p.get("lateAllowedUntil"))
		exit_start = parse_time_to_minutes(p.get("exitStartTime"))
		exit_end = parse_time_to_minutes(p.get("exitEndTime"))
		if entry_end is not None and entry_end < start:
			entry_end += 1440
		if late_allowed is not None and late_allowed < start:
			late_allowed += 1440
		if exit_start is not None and exit_start < start:
			exit_start += 1440
		# نهاية نافذة بصمة الخروج مستقلة عن نهاية الدوام: تُقبل فيها البصمة ولا
		# يُقاس عليها الانصراف المبكر ولا ساعات الدوام المطلوبة.
		if exit_end is not None and exit_end < start:
			exit_end += 1440
		if exit_start is not None and exit_end is not None and exit_end < exit_start:
			exit_end += 1440
		confirm_start = parse_time_to_minutes(p.get("confirmStartTime"))
		confirm_end = parse_time_to_minutes(p.get("confirmEndTime"))
		if confirm_start is not None and confirm_start < start:
			confirm_start += 1440
		if confirm_end is not None and confirm_end < start:
			confirm_end += 1440
		if confirm_start is not None and confirm_end is not None and confirm_end < confirm_start:
			confirm_end += 1440
		period_end = end + 1440 if end <= start else end
		periods.append({
			"start": start,
			"end": period_end,
			"matchEnd": max(period_end, exit_end) if exit_end is not None else period_end,
			"name": p.get("name") or "",
			"entryEnd": entry_end,
			"lateAllowed": late_allowed,
			"exitStart": exit_start,
			"exitEnd": exit_end,
			"confirmStart": confirm_start,
			"confirmEnd": confirm_end,
			"confirmGrace": None if p.get("confirmGraceMinutes") in (None, "") else num(p.get("confirmGraceMinutes")),
			"confirmRequired": p.get("confirmRequired") is not False,
			"graceMinutes": None if p.get("graceMinutes") in (None, "") else num(p.get("graceMinutes")),
			"earlyGraceMinutes": None if p.get("earlyGraceMinutes") in (None, "") else num(p.get("earlyGraceMinutes")),
			"absenceAfterMinutes": None if p.get("absenceAfterMinutes") in (None, "") else num(p.get("absenceAfterMinutes")),
			**_period_settings_fields(p),
		})
	if not periods:
		return None
	periods.sort(key=lambda x: x["start"])
	return {
		"start": min(p["start"] for p in periods),
		"end": max(p["end"] for p in periods),
		"required": sum(p["end"] - p["start"] for p in periods),
		"periods": periods,
		"first": periods[0],
		"last": periods[-1],
	}


def shift_periods(shift):
	"""فترات الدوام مرتبة بحسب وقت البداية (مع تحويل الوقت إلى دقائق)."""
	periods = []
	for p in (shift or {}).get("periods") or []:
		start = parse_time_to_minutes(p.get("startTime"))
		end = parse_time_to_minutes(p.get("endTime"))
		if start is None or end is None:
			continue
		end = end + 1440 if end <= start else end
		entry_end = parse_time_to_minutes(p.get("entryEndTime"))
		late_allowed = parse_time_to_minutes(p.get("lateAllowedUntil"))
		exit_start = parse_time_to_minutes(p.get("exitStartTime"))
		exit_end = parse_time_to_minutes(p.get("exitEndTime"))
		if entry_end is not None and entry_end < start:
			entry_end += 1440
		if late_allowed is not None and late_allowed < start:
			late_allowed += 1440
		if exit_start is not None and exit_start < start:
			exit_start += 1440
		if exit_end is not None and exit_end < start:
			exit_end += 1440
		if exit_start is not None and exit_end is not None and exit_end < exit_start:
			exit_end += 1440
		confirm_start = parse_time_to_minutes(p.get("confirmStartTime"))
		confirm_end = parse_time_to_minutes(p.get("confirmEndTime"))
		if confirm_start is not None and confirm_start < start:
			confirm_start += 1440
		if confirm_end is not None and confirm_end < start:
			confirm_end += 1440
		if confirm_start is not None and confirm_end is not None and confirm_end < confirm_start:
			confirm_end += 1440
		periods.append({
			"name": p.get("name") or "فترة",
			"start": start, "end": end,
			"matchEnd": max(end, exit_end) if exit_end is not None else end,
			"entryEnd": entry_end, "lateAllowed": late_allowed, "exitStart": exit_start,
			"exitEnd": exit_end,
			"confirmStart": confirm_start, "confirmEnd": confirm_end,
			"confirmGrace": None if p.get("confirmGraceMinutes") in (None, "") else num(p.get("confirmGraceMinutes")),
			"confirmRequired": p.get("confirmRequired") is not False,
			"graceMinutes": None if p.get("graceMinutes") in (None, "") else num(p.get("graceMinutes")),
			"earlyGraceMinutes": None if p.get("earlyGraceMinutes") in (None, "") else num(p.get("earlyGraceMinutes")),
			"absenceAfterMinutes": None if p.get("absenceAfterMinutes") in (None, "") else num(p.get("absenceAfterMinutes")),
			**_period_settings_fields(p),
		})
	periods.sort(key=lambda x: x["start"])
	return periods


def punch_minutes_index(state, frm, to):
	"""كل بصمات كل موظف في يوم مجمّعة في خريطة empId|date."""
	from_d, to_d = date_only(frm), date_only(to)
	index = {}
	for rec in state.get("attendanceRecords") or []:
		day = date_only(rec.get("date") or rec.get("punchTime") or rec.get("checkIn"))
		if not day:
			continue
		if from_d and day < from_d:
			continue
		if to_d and day > to_d:
			continue
		key = "%s|%s" % (rec.get("empId"), day)
		bucket = index.setdefault(key, set())
		for minutes in collect_punch_times(rec):
			bucket.add(int(minutes) % 1440)
	return index


def _period_match(times, start, end):
	"""البصمات التي تقع داخل فترة الدوام (مع هامش 45 دقيقة)."""
	matched = []
	for t in times:
		for candidate in (t, t + 1440):
			if start - 45 <= candidate <= end + 45:
				matched.append(candidate)
				break
	return sorted(matched)


# [تعديل 2026-12-25] period_slots: الفترة بلا بصمة أو ببصمة واحدة أصبحت غائبة
# (الكود الأصلي كان يعتبرها «بصمة ناقصة» أو غير غائبة). التعديل موضح داخل الدالة.
def period_slots(state, shift, times, employee=None, period=None):
	"""توزيع بصمات اليوم على فترات الدوام: دخول/خروج/تأخير/انصراف مبكر وحالة كل فترة."""
	payroll_period = period
	periods = shift_periods(shift)
	# [إضافة 2026-12-25] هل الموظف ملزم ببصمتي الدخول والخروج؟
	needs_punches = punches_required_for(employee)
	slots = []
	for index, period in enumerate(periods):
		settings = settings_grace(state, employee, payroll_period, period)
		grace = period["graceMinutes"] if period["graceMinutes"] is not None else settings["grace"]
		early_grace = period["earlyGraceMinutes"] if period["earlyGraceMinutes"] is not None else settings["earlyGrace"]
		matched = _period_match(times or [], period["start"], period.get("matchEnd") or period["end"])
		if not matched and len(periods) == 1 and times:
			# دوام واحد فقط: نستخدم بصمات اليوم كاملة حتى لو كانت خارج نافذة الفترة
			matched = sorted(set(times))
		slot = {"name": period["name"], "startTime": _hhmm(period["start"] % 1440),
		        "endTime": _hhmm(period["end"] % 1440), "in": "", "out": "",
		        "lateMinutes": 0, "earlyMinutes": 0, "punches": len(matched),
		        "confirmIn": "", "confirmLate": 0, "missingConfirm": False, "absent": False,
		        # [إضافة 2026-12-25] حالة الفترة وسبب الغياب للعرض
		        "status": "", "statusLabel": "", "absentReason": ""}
		if period.get("entryEnd") is not None:
			slot["entryEndTime"] = _hhmm(period["entryEnd"] % 1440)
		if period.get("lateAllowed") is not None:
			slot["lateAllowedUntil"] = _hhmm(period["lateAllowed"] % 1440)
		if period.get("exitStart") is not None:
			slot["exitStartTime"] = _hhmm(period["exitStart"] % 1440)
		if period.get("exitEnd") is not None:
			slot["exitEndTime"] = _hhmm(period["exitEnd"] % 1440)
		if period.get("confirmStart") is not None and period.get("confirmEnd") is not None:
			slot["confirmStartTime"] = _hhmm(period["confirmStart"] % 1440)
			slot["confirmEndTime"] = _hhmm(period["confirmEnd"] % 1440)
		# بصمة التأكيد نافذتها الخاصة، ولا تُحسب بصمة دخول أو خروج — ويلزمها
		# أن يكون الموظف نفسه ملزمًا ببصمة التأكيد في ملفه
		confirm_mode = period_confirm_mode(employee, period)
		confirm_required = confirm_mode != "none" and employee_confirm_required(employee)
		confirm_punch, confirm_late = _confirm_punch(period, matched) if confirm_required else (None, 0)
		work = [t for t in matched if t != confirm_punch] if (confirm_punch is not None and period.get("confirmStart") is not None) else list(matched)
		if confirm_punch is not None:
			slot["confirmIn"] = _hhmm(confirm_punch % 1440)
			slot["confirmLate"] = confirm_late
		if work:
			first, last = work[0], work[-1]
			slot["in"] = _hhmm(first % 1440)
			if len(work) > 1:
				slot["out"] = _hhmm(last % 1440)
			# التأخير من نهاية بصمة الدخول حتى نهاية التأخير المسموح به كحد أقصى
			on_time = period["start"]
			if period.get("entryEnd") is not None and period["entryEnd"] >= period["start"]:
				on_time = period["entryEnd"]
			if period.get("lateAllowed") is not None and period["lateAllowed"] >= on_time:
				late_boundary = period["lateAllowed"]
				accept_until = late_boundary + max(0, num(grace))
			elif period.get("absenceAfterMinutes"):
				late_boundary = on_time + num(period["absenceAfterMinutes"])
				accept_until = late_boundary
			elif num(settings.get("lateAbsence")) > 0:
				late_boundary = on_time + num(settings.get("lateAbsence"))
				accept_until = late_boundary
			else:
				late_boundary = max(on_time, period["end"])
				accept_until = late_boundary
			slot["lateMinutes"] = int(round(max(0, min(first, late_boundary) - on_time)))
			# [تعطيل 2026-12-25] الكود الأصلي: الغياب مشروط بتأكيد الحضور فقط
			# slot["absent"] = bool(period.get("confirmRequired", True)) and first > accept_until
			# [تعديل 2026-12-25] الغياب يُطبق على كل فترة ملزمة بالبصمات:
			# بصمة واحدة = غياب الفترة (حتى لو كانت في وقت مسموح)، وتجاوز نهاية
			# التأخير المسموح + السماح = غياب الفترة.
			if needs_punches:
				if len(work) < 2:
					slot["absent"] = True
					slot["absentReason"] = "single_punch"
				elif first > accept_until:
					slot["absent"] = True
					slot["absentReason"] = "late_limit"
				elif last < period["end"] - early_grace:
					slot["earlyMinutes"] = int(round(period["end"] - early_grace - last))
			elif len(work) > 1 and last < period["end"] - early_grace:
				slot["earlyMinutes"] = int(round(period["end"] - early_grace - last))
			slot["missingConfirm"] = confirm_required and confirm_punch is None
		elif needs_punches:
			# [إضافة 2026-12-25] لا بصمة في الفترة = غياب الفترة
			slot["absent"] = True
			slot["absentReason"] = "no_punch"
			slot["missingConfirm"] = False
		if slot["absent"]:
			# الفترة الغائبة لا تُنتج تأخيرًا أو انصرافًا مبكرًا (منعًا للخصم المزدوج)
			slot["lateMinutes"] = 0
			slot["earlyMinutes"] = 0
			slot["missingConfirm"] = False
		# [إضافة 2026-12-25] حالة الفترة النصية للعرض في الجداول والتقارير
		if needs_punches:
			if slot["absent"]:
				slot["status"] = "absent"
				slot["statusLabel"] = "غائب" if slot["absentReason"] != "single_punch" else "غائب — بصمة ناقصة"
			elif slot["lateMinutes"] > 0:
				slot["status"] = "late"
				slot["statusLabel"] = "حاضر — تأخير %d د" % slot["lateMinutes"]
			elif slot["earlyMinutes"] > 0:
				slot["status"] = "early"
				slot["statusLabel"] = "حاضر — انصراف مبكر %d د" % slot["earlyMinutes"]
			elif work:
				slot["status"] = "present"
				slot["statusLabel"] = "حاضر"
		elif work:
			slot["status"] = "present"
			slot["statusLabel"] = "حاضر"
		slot["confirmRequired"] = confirm_required
		slot["confirmMode"] = confirm_mode
		slots.append(slot)
	return slots


def period_weights(state, period, required, confirm_required=True, employee=None, payroll_period=None):
	"""أوزان بصمات الفترة كنسبة من حصة الفترة: (دخول، خروج، تأكيد).

	الافتراضي في الدوام ذي الفترتين: 0.38 دخول + 0.38 خروج + 0.24 تأكيد من حصة
	الفترة (0.5 يوم)، أي 0.19 + 0.19 + 0.12 من اليوم. وإذا كانت الفترة لا تتطلب
	تأكيدًا — أو كان الموظف غير ملزم ببصمة التأكيد — يُعاد توزيع وزن التأكيد على
	الدخول والخروج (50% لكل منهما) فلا يُخصم منه شيء لأجلها. وتخصيص فترة الدوام
	(periodSettings) يتقدم على إعدادات النظام، ويبقى تخصيص الموظف أعلى أولوية.
	"""
	ps = (employee_payroll_settings(state, employee, payroll_period, period) if employee
	      else period_payroll_settings(state, payroll_period, period))
	if not required or not confirm_required:
		return 0.5, 0.5, 0.0
	w_in = max(0.0, num(ps.get("periodPunchWeightEntry"), 38)) / 100.0
	w_out = max(0.0, num(ps.get("periodPunchWeightExit"), 38)) / 100.0
	w_conf = max(0.0, num(ps.get("periodConfirmWeight"), 24)) / 100.0
	total = w_in + w_out + w_conf
	if total <= 0:
		return 0.5, 0.5, 0.0
	return w_in / total, w_out / total, w_conf / total


def _confirm_punch(period, matched):
	"""بصمة التأكيد داخل نافذتها (وبعدها ضمن السماح) مع دقائق التأخر عن نهايتها.

	إذا لم تُضبط بداية/نهاية بصمة التأكيد في الفترة يُستخدم السلوك القديم: البصمة
	الثالثة في الفترة هي بصمة التأكيد.
	"""
	start, end = period.get("confirmStart"), period.get("confirmEnd")
	if start is None or end is None:
		return (matched[2] if len(matched) >= 3 else None), 0
	if len(matched) < 2:
		return None, 0
	grace = max(0, num(period.get("confirmGrace")))
	# أول بصمة في الفترة هي الدخول، فلا تُعدّ تأكيدًا ولو وقعت داخل نافذة التأكيد
	pool = [t for t in matched if start <= t <= end + grace and t != matched[0]]
	if not pool:
		return None, 0
	center = (start + end) / 2.0
	punch = min(pool, key=lambda t: abs(t - center))
	return punch, int(round(max(0, punch - end)))


def period_metrics(state, info, employee, punches, grace_min=0, early_grace=0, payroll_period=None, late_absence=0):
	"""احتساب بصمات اليوم وتوزيعها على فترات الدوام، فترة فترة.

	يُعيد لكل فترة: بصمة الدخول والخروج، دقائق العمل، التأخير، الانصراف المبكر،
	طريقة تأكيدها (mode)، وهل بصمتها ناقصة (missingEntry/missingExit)، وهل غاب
	الموظف عن الفترة (absent)، وحصتها من اليوم (portion) مع وزن بصماتها.

	حدود التأخير في كل فترة:
		نهاية بصمة الدخول (entryEnd، وإلا بداية الفترة) = حد الحضور في الوقت.
		نهاية التأخير المسموح به (lateAllowed) = أقصى وقت يُحتسب داخله التأخير.
		سماح التأخير (graceMinutes) يُضاف بعد نهاية التأخير المسموح به فقط؛ وبعد
		انتهائه يُعدّ الموظف غائبًا عن هذه الفترة وتُطبّق عليه أحكام الغياب.
		ودقائق التأخير = من نهاية بصمة الدخول حتى نهاية التأخير المسموح به.

	قاعدة الساعات عند انعدام بصمة الخروج:
		الفترة التي عليها بصمة دخول تُحتسب من وقت الدخول حتى نهاية تلك الفترة
		فقط، ولا تُضاف إليها ساعات الفترات الأخرى التي لا بصمة فيها.
		والفترة «بدون تأكيد» لا يُطالب فيها بالخروج، وتُحتسب بنفس القاعدة.
	"""
	periods = (info or {}).get("periods") or []
	times = sorted({int(t) % 1440 for t in (punches or [])})
	rows = []
	share = 1.0 / len(periods) if periods else 1.0
	# [إضافة 2026-12-25] إلزام الدخول والخروج من إعداد الموظف وحده
	punches_required = punches_required_for(employee)
	for period in periods:
		mode = period_confirm_mode(employee, period)
		# [تعطيل 2026-12-25] الكود الأصلي: الفترة غير مطالبة بالبصمة إذا أُلغي تأكيدها
		# required = mode != "none"
		# [تعديل 2026-12-25] كل فترة ملزمة ببصمتي الدخول والخروج إلا «الحضور الإداري»
		required = punches_required
		confirm_required = mode != "none" and required and employee_confirm_required(employee)
		shift_overrides = _period_settings_overrides(period)
		matched = _period_match(times, period["start"], period.get("matchEnd") or period["end"])
		if not matched and len(periods) == 1 and times:
			matched = list(times)
		on_time = period["start"]
		if period.get("entryEnd") is not None and period["entryEnd"] >= period["start"]:
			on_time = period["entryEnd"]
		# أولوية السماح: تخصيص فترة الدوام ← الحقل المباشر في الفترة ← الإعداد العام/الموظف
		if period.get("graceMinutes") is not None:
			p_grace = period["graceMinutes"]
		elif shift_overrides.get("gracePeriodMinutes") not in (None, ""):
			p_grace = shift_overrides["gracePeriodMinutes"]
		else:
			p_grace = grace_min
		grace = max(0, num(p_grace))
		if period.get("earlyGraceMinutes") is not None:
			p_early_grace = period["earlyGraceMinutes"]
		elif shift_overrides.get("earlyDepartureGraceMinutes") not in (None, ""):
			p_early_grace = shift_overrides["earlyDepartureGraceMinutes"]
		else:
			p_early_grace = early_grace
		p_early_grace = max(0, num(p_early_grace))
		if shift_overrides.get("lateAbsenceMinutes") not in (None, ""):
			p_late_absence = num(shift_overrides.get("lateAbsenceMinutes"))
		else:
			p_late_absence = num(late_absence)
		if period.get("lateAllowed") is not None and period["lateAllowed"] >= on_time:
			late_boundary = period["lateAllowed"]
			accept_until = late_boundary + grace
		elif period.get("absenceAfterMinutes"):
			late_boundary = on_time + num(period["absenceAfterMinutes"])
			accept_until = late_boundary
		elif p_late_absence > 0:
			late_boundary = on_time + p_late_absence
			accept_until = late_boundary
		else:
			# لا حد غياب مضبوط: يُقبل الدخول حتى نهاية الفترة دون اعتباره غيابًا
			late_boundary = max(on_time, period["end"])
			accept_until = late_boundary
		w_in, w_out, w_conf = period_weights(state, period, required, confirm_required, employee, payroll_period)
		# بصمة التأكيد: نافذة مستقلة (بداية/نهاية/سماح) ولا تُحسب بصمة دخول أو خروج
		confirm_punch, confirm_late = _confirm_punch(period, matched) if confirm_required else (None, 0)
		explicit_confirm = period.get("confirmStart") is not None and period.get("confirmEnd") is not None
		work = [t for t in matched if t != confirm_punch] if (confirm_punch is not None and explicit_confirm) else list(matched)
		row = {
			"name": period.get("name") or "", "mode": mode, "required": required,
			"start": period["start"], "end": period["end"],
			"in": work[0] if work else None,
			"out": work[-1] if len(work) > 1 else None,
			"worked": 0, "late": 0, "early": 0,
			"onTime": on_time, "lateBoundary": late_boundary, "acceptUntil": accept_until,
			"portion": 0.0, "absent": False, "absentReason": "",
			"missingEntry": False, "missingExit": False,
			"confirm": confirm_punch, "confirmLate": confirm_late, "missingConfirm": False,
		}
		factor = 0.0
		if row["in"] is not None:
			# التأخير يُقاس من نهاية بصمة الدخول حتى نهاية التأخير المسموح به كحد أقصى
			row["late"] = int(round(max(0, min(row["in"], late_boundary) - on_time)))
			factor += w_in
			if required and row["in"] > accept_until:
				row["absent"] = True
				row["absentReason"] = "late_limit"
				factor = 0.0
			if row["out"] is not None:
				row["worked"] = max(0, row["out"] - row["in"])
				if row["out"] < period["end"] - p_early_grace:
					row["early"] = int(round(period["end"] - p_early_grace - row["out"]))
				if not row["absent"]:
					factor += w_out
			elif required:
				# [تعديل 2026-12-25] الكود الأصلي: missingExit فقط (بصمة ناقصة)
				# الجديد: بصمة دخول بلا خروج = غياب الفترة كاملة
				row["missingExit"] = True
				row["absent"] = True
				row["absentReason"] = "single_punch"
				factor = 0.0
			else:
				row["worked"] = max(0, period["end"] - row["in"])
		elif required:
			# [تعديل 2026-12-25] الكود الأصلي: missingEntry فقط (بصمة ناقصة)
			# الجديد: لا بصمة في الفترة = غياب الفترة
			row["missingEntry"] = True
			row["absent"] = True
			row["absentReason"] = "no_punch"
		# وزن بصمة التأكيد كاملًا داخل نافذتها، وينقص بتناسب التأخر داخل السماح،
		# ويسقط كاملًا إذا لم تُسجَّل بعد انتهاء سماح نهاية بصمة التأكيد.
		if confirm_required and row["in"] is not None and not row["absent"]:
			if confirm_punch is None:
				row["missingConfirm"] = True
			else:
				cgrace = max(0, num(period.get("confirmGrace")))
				keep = max(0.0, 1.0 - (confirm_late / float(cgrace))) if (cgrace > 0 and confirm_late > 0) else 1.0
				factor += w_conf * keep
		if row["absent"]:
			# منع الخصم المزدوج: الفترة الغائبة تغطيها أحكام الغياب وحدها
			row["late"] = 0
			row["early"] = 0
			row["worked"] = 0
			row["missingConfirm"] = False
			factor = 0.0
		row["portion"] = round2(share * factor)
		rows.append(row)
	return rows


def payroll_period_for_day(state, day):
	"""الفترة الزمنية التي تشمل التاريخ المحدد."""
	day = date_only(day)
	for period in state.get("payrollPeriods") or []:
		if date_only(period.get("fromDate")) <= day <= date_only(period.get("toDate")):
			return period
	return None


def attach_shift_periods(state, rows, frm=None, to=None):
	"""يضيف اسم الدوام وقيم كل فترة إلى صفوف الحضور."""
	if not rows:
		return rows
	dates = [r.get("date") for r in rows if r.get("date")]
	punch_index = punch_minutes_index(state, frm or (min(dates) if dates else ""), to or (max(dates) if dates else ""))
	shifts = {s.get("id"): s for s in state.get("workShifts") or []}
	employees = {e.get("id"): e for e in state.get("employees") or []}
	result = []
	for row in rows:
		emp = employees.get(row.get("empId")) or {}
		shift_id = row.get("shiftId") or emp.get("shiftId") or ""
		shift = shifts.get(shift_id) or {}
		item = dict(row)
		item["shiftId"] = shift_id
		item["shiftName"] = shift.get("name") or ""
		times = punch_index.get("%s|%s" % (row.get("empId"), row.get("date")), set())
		payroll_period = payroll_period_for_day(state, row.get("date"))
		item["shiftPeriods"] = period_slots(state, shift, times, emp, payroll_period)
		# [إضافة 2026-12-28] أوقات الدوام الفعلية للعرض والمعالجة: أول حضور وآخر انصراف للفترات.
		if item["shiftPeriods"]:
			item["shiftCheckIn"] = str(item["shiftPeriods"][0].get("startTime") or "").strip()
			item["shiftCheckOut"] = str(item["shiftPeriods"][-1].get("endTime") or "").strip()
		else:
			item["shiftCheckIn"] = ""
			item["shiftCheckOut"] = ""
		# [إضافة 2026-12-25] أيام الإجازة والعطل والتصحيحات ليست غياب فترات:
		# لا نضع عليها حالة «غائب» في الفترات المعروضة للتقارير والواجهة.
		row_status = row.get("status")
		correction = approved_correction_for_date(state, row.get("empId"), row.get("date"))
		if row.get("source") in ("correction", "followup", "leave") or row_status in (
				"leave", "holiday", "weekend", "future", "not_tracked"):
			neutral_label = LEAVE_STATUS_LABELS.get(row_status, "تصحيح" if row.get("source") == "correction" else "")
			period_name = str((correction or {}).get("periodName") or "").strip()
			status_value = correction_type(correction) if correction else row_status
			if status_value == "task":
				neutral_label = "مهمة"
			elif status_value == "remote":
				neutral_label = "عمل عن بعد"
			elif status_value == "missing_punch":
				neutral_label = "بصمة ناقصة"
			elif status_value == "weekend":
				neutral_label = "عطلة أسبوعية"
			elif status_value == "holiday":
				neutral_label = "عطلة رسمية"
			elif status_value == "present":
				neutral_label = "حاضر"
			elif status_value == "absent":
				neutral_label = "غياب"
			elif status_value == "half_day":
				neutral_label = "نصف يوم"
			for slot in item["shiftPeriods"]:
				if period_name and period_name not in str(slot.get("name") or ""):
					continue
				slot.update({"absent": False, "absentReason": "", "lateMinutes": 0,
				             "earlyMinutes": 0, "status": "other" if neutral_label else "",
				             "statusLabel": neutral_label})
		result.append(item)
	return result


def holiday_set(state):
	return {date_only(h.get("date") if isinstance(h, dict) else h) for h in (state.get("holidays") or [])}


def settings_grace(state, employee=None, period=None, shift_period=None):
	if shift_period is None and employee:
		merged = _merged_shift_period_overrides(state, employee)
		if merged:
			shift_period = {"periodSettingsMode": "custom", "periodSettings": merged}
	s = period_general_settings(state, period, shift_period)
	ps = (employee_payroll_settings(state, employee, period, shift_period) if employee
	      else period_payroll_settings(state, period, shift_period))
	return {
		"grace": num(s.get("gracePeriodMinutes"), 15),
		"earlyGrace": num(s.get("earlyDepartureGraceMinutes"), 15),
		"lateAbsence": num(s.get("lateAbsenceMinutes"), 0),
		"workMinutes": num(ps.get("workMinutesPerDay"), 480),
		"overtimeMin": num(ps.get("overtimeMinMinutes"), 15),
		"overtimeEarly": bool(ps.get("overtimeCountEarlyArrival")),
		"overtimeLate": True if ps.get("overtimeCountLateDeparture") is None else bool(ps.get("overtimeCountLateDeparture")),
	}


def collect_punch_times(record):
	times = []

	def push(value):
		minutes = parse_time_to_minutes(value)
		if minutes is not None:
			times.append(int(round(minutes)))

	if record.get("punchTime"):
		push(record["punchTime"])
	if record.get("checkIn"):
		push(record["checkIn"])
	if record.get("checkOut"):
		push(record["checkOut"])
	for p in record.get("punches") or []:
		push(p.get("time") if isinstance(p, dict) else p)
	return times


def records_by_employee_date(state, frm, to):
	mapping = {}
	for rec in state.get("attendanceRecords") or []:
		emp_id = rec.get("empId") or rec.get("employeeId")
		if not emp_id:
			continue
		day = date_only(rec.get("date")) or date_only(rec.get("checkIn") or rec.get("punchTime") or rec.get("createdAt"))
		if not day or day < frm or day > to:
			continue
		mapping.setdefault("%s|%s" % (emp_id, day), []).append(rec)
	return mapping


def approved_leave_for_date(state, emp_id, day):
	for req in state.get("leaveRequests") or []:
		if req.get("employeeId") != emp_id or req.get("status") != "approved":
			continue
		start = date_only(req.get("fromDate"))
		end = date_only(req.get("toDate") or req.get("fromDate"))
		if start and start <= day <= end:
			return req
	return None


def approved_correction_for_date(state, emp_id, day):
	for c in state.get("attendanceCorrections") or []:
		if c.get("empId") != emp_id or date_only(c.get("date")) != day:
			continue
		if c.get("approvalStatus"):
			if c["approvalStatus"] == "approved":
				return c
			continue
		if c.get("status") in ("approved", "applied"):
			return c
	return None


def correction_type(correction):
	for key in ("type", "correctionType", "status"):
		value = correction.get(key)
		if value in CORRECTION_TYPES:
			return value
	return "present"


def follow_up_for_date(state, emp_id, day):
	for f in state.get("dailyFollowUps") or []:
		if f.get("empId") == emp_id and date_only(f.get("date") or f.get("day")) == day:
			return f
	return None


def map_follow_up_status(follow_up, state):
	if not follow_up:
		return None
	status = str(follow_up.get("statusType") or follow_up.get("status") or "").lower()
	if "absent" in status or "غياب" in status:
		return {"status": "absent", "source": "followup"}
	if "annual" in status or "سنوي" in status:
		annual = next((t for t in state.get("leaveTypes") or [] if t.get("name") and "سنوي" in t["name"]), None)
		return {"status": "leave", "leaveTypeId": annual["id"] if annual else "", "source": "followup"}
	if "occasion" in status or "مناسب" in status:
		return {"status": "holiday", "source": "followup"}
	if "leave" in status or "إجاز" in status:
		return {"status": "leave", "leaveTypeId": follow_up.get("leaveTypeId") or "", "source": "followup"}
	return {"status": "present", "source": "followup"}


def leave_type_map(state):
	return {t.get("id"): t for t in state.get("leaveTypes") or []}


def _hhmm(minutes, wrap=False):
	value = int(minutes)
	hours = (value // 60) % 24 if wrap else value // 60
	return "%02d:%02d" % (hours, value % 60)


# ───────────────────────── محرك الحضور ─────────────────────────
def compute_day(state, employee, day, punch_records, options=None):
	options = options or {}
	payroll_period = options.get("period")
	emp_ps = employee_payroll_settings(state, employee, payroll_period)
	g = settings_grace(state, employee, payroll_period)
	holidays = options.get("holidaySet") or holiday_set(state)
	info = shift_info(find_shift(state, employee))
	grace_min = info["first"]["graceMinutes"] if info and info["first"]["graceMinutes"] is not None else g["grace"]
	early_grace = info["last"]["earlyGraceMinutes"] if info and info["last"]["earlyGraceMinutes"] is not None else g["earlyGrace"]
	# سماح شخصي للموظف يتجاوز سماح الفترة والدوام
	emp_grace = (employee or {}).get("attendanceGraceMinutes")
	if emp_grace not in (None, ""):
		grace_min = num(emp_grace)
	confirm_mode = confirmation_mode(employee, info)

	correction = approved_correction_for_date(state, employee["id"], day)
	leave_request = approved_leave_for_date(state, employee["id"], day)

	punch_set = set()
	for rec in punch_records or []:
		punch_set.update(collect_punch_times(rec))
	punches = sorted(punch_set)
	check_in = punches[0] if punches else None
	check_out = punches[-1] if len(punches) > 1 else None
	if punch_records and len(punch_records) == 1 and punch_records[0].get("checkIn") and punch_records[0].get("checkOut"):
		a = parse_time_to_minutes(punch_records[0]["checkIn"])
		b = parse_time_to_minutes(punch_records[0]["checkOut"])
		check_in = int(round(a)) if a is not None else check_in
		check_out = int(round(b)) if b is not None else check_out

	is_weekend = not is_workday(day, state.get("settings") or {})
	is_holiday = day in holidays

	base = {
		"id": "ad_%s_%s" % (employee["id"], day),
		"empId": employee["id"], "employeeId": employee["id"],
		"employeeName": employee.get("name") or "",
		"employeeNumber": employee.get("employeeNumber") or "",
		"branchId": employee.get("branchId") or "",
		"departmentId": employee.get("departmentId") or "",
		"date": day, "shiftId": employee.get("shiftId") or "",
		"checkIn": _hhmm(check_in) if check_in is not None else "",
		"checkOut": _hhmm(check_out, wrap=True) if check_out is not None else "",
		"workedMinutes": 0, "lateMinutes": 0, "earlyMinutes": 0, "overtimeMinutes": 0,
		"status": "absent", "leaveTypeId": "", "dayPortion": 1, "paid": True,
		"source": "system", "correctionId": "", "notes": "", "processedAt": _now(),
		"confirmLateMinutes": 0, "missingConfirmPeriods": 0,
	}

	if leave_request:
		types = leave_type_map(state)
		leave_type = types.get(leave_request.get("leaveTypeId")) or {}
		return {**base, "status": "leave", "leaveTypeId": leave_request.get("leaveTypeId") or "",
		        "dayPortion": num(leave_request.get("dayPortion"), 1) or 1,
		        "paid": leave_type.get("isPaid") is not False,
		        "leaveRequestId": leave_request.get("id"), "source": "leave",
		        "notes": leave_type.get("name") or ""}

	if correction:
		c_in = parse_time_to_minutes(correction["checkIn"]) if correction.get("checkIn") else check_in
		c_out = parse_time_to_minutes(correction["checkOut"]) if correction.get("checkOut") else check_out
		status = correction_type(correction)
		late_minutes = early_minutes = worked = 0
		if c_in is not None and c_out is not None:
			worked = max(0, c_out - c_in)
			if info and c_in > info["start"] + grace_min and not correction.get("excuseLate"):
				late_minutes = int(round(c_in - info["start"] - grace_min))
			if info and c_out < info["end"] - early_grace and not correction.get("excuseEarly"):
				early_minutes = int(round(info["end"] - early_grace - c_out))
		if status == "present" and (correction.get("excuseLate") or correction.get("treatAsPresent")):
			late_minutes = 0
		if status == "present" and late_minutes > 0:
			status = "late"

		result = {**base, "source": "correction", "correctionId": correction.get("id") or "",
		          "notes": correction.get("reason") or "", "workedMinutes": worked,
		          "lateMinutes": late_minutes, "earlyMinutes": early_minutes,
		          "checkIn": _hhmm(c_in) if c_in is not None else "",
		          "checkOut": _hhmm(c_out, wrap=True) if c_out is not None else ""}

		if status == "half_day":
			result.update({"status": "half_day", "overtimeMinutes": 0,
			               "dayPortion": num(correction.get("dayPortion"), 0.5) or 0.5})
			return result
		if status == "leave":
			leave_type = leave_type_map(state).get(correction.get("leaveTypeId")) or {}
			result.update({"status": "leave", "leaveTypeId": correction.get("leaveTypeId") or "",
			               "dayPortion": num(correction.get("dayPortion"), 1) or 1,
			               "paid": leave_type.get("isPaid") is not False})
			return result
		if status == "absent":
			result.update({"status": "absent", "paid": False,
			               "leaveTypeId": correction.get("leaveTypeId") or ""})
			return result
		result.update({"status": status, "dayPortion": 1})
		return result

	if is_weekend or is_holiday:
		if check_in is not None and check_out is not None:
			worked = max(0, check_out - check_in)
			return {**base, "status": "holiday" if is_holiday else "weekend",
			        "workedMinutes": worked,
			        "overtimeMinutes": worked if worked >= g["overtimeMin"] else 0,
			        "source": "fingerprint", "notes": "عمل في عطلة"}
		return {**base, "status": "holiday" if is_holiday else "weekend"}

	follow_up = follow_up_for_date(state, employee["id"], day)
	mapped = map_follow_up_status(follow_up, state)
	if check_in is None and check_out is None and mapped:
		leave_type = leave_type_map(state).get(mapped.get("leaveTypeId")) or {}
		return {**base, "status": mapped["status"], "leaveTypeId": mapped.get("leaveTypeId") or "",
		        "paid": (leave_type.get("isPaid") is not False) if mapped["status"] == "leave" else mapped["status"] != "absent",
		        "dayPortion": num((follow_up or {}).get("value"), 1) or 1,
		        "source": "followup", "notes": (follow_up or {}).get("notes") or ""}

	if check_in is None:
		tracking_start = date_only((state.get("settings") or {}).get("attendanceStartDate"))
		if day > today_iso():
			return {**base, "status": "future"}
		if tracking_start and day < tracking_start:
			return {**base, "status": "not_tracked"}
		if confirm_mode == "none":
			return {**base, "status": "present", "source": "manual", "paid": True,
			        "workedMinutes": info["required"] if info else g["workMinutes"],
			        "notes": "حضور إداري — لا يتطلب تأكيد بصمة"}
		if confirm_mode in ("self", "both"):
			return {**base, "status": "missing_punch", "source": "manual",
			        "notes": "بانتظار تأكيد الحضور من النظام أو الجوال"}
		return {**base, "status": "absent", "paid": False}

	# ── بصمات كل فترة على حدة (احترام «تأكيد الحضور مطلوب لهذه الفترة») ──
	period_rows = period_metrics(state, info, employee, punches, grace_min, early_grace, payroll_period, g.get("lateAbsence", 0)) if info else []
	all_open = bool(period_rows) and not any(r["required"] for r in period_rows)
	confirm_late = sum(r.get("confirmLate") or 0 for r in period_rows)
	confirm_missing = [r for r in period_rows if r["required"] and r.get("missingConfirm")]
	confirm_info = {"confirmLateMinutes": confirm_late, "missingConfirmPeriods": len(confirm_missing)}
	confirm_note = ("تأكيد ناقص — %s" % "، ".join(r["name"] or "فترة" for r in confirm_missing)) if confirm_missing else ""

	def earned_portion(rows):
		"""حصة اليوم المكتسبة من بصمات كل الفترات بأوزان الدخول/الخروج/التأكيد.

		حصة كل فترة = 1 ÷ عدد الفترات، وتُضاف لأوزان بصماتها؛ فدوام من فترتين
		بأربع بصمات كاملة = 0.5 + 0.5 = يوم كامل، وبصمات التأكيد الناقصة تنقص
		حصتها وحدها. الحد الأقصى يوم كامل (1).
		"""
		if not rows:
			return 1.0
		return min(1.0, round2(sum(r["portion"] for r in rows)))


	# ───── [تعطيل 2026-12-25] الكود الأصلي — كان يوقف الحساب عند غياب بصمة الخروج ─────
	# أي يوم ببصمة واحدة كان يُرجع «بصمة ناقصة» قبل فحص الفترات، فلا يُطبق حكم
	# الغياب على الفترة. كما كان يعتبر أيام «تأكيد الحضور ملغى» حضورًا إداريًا.
	# if check_out is None:
	# 	if all_open or (not period_rows and confirm_mode == "none"):
	# 		worked = sum(r["worked"] for r in period_rows) if period_rows else g["workMinutes"]
	# 		return {**base, "status": "present", "source": "manual",
	# 		        "workedMinutes": worked,
	# 		        "lateMinutes": sum(r["late"] for r in period_rows),
	# 		        "dayPortion": earned_portion(period_rows),
	# 		        **confirm_info,
	# 		        "notes": "لا يتطلب بصمة انصراف — احتُسبت ساعات الفترة الحاضرة فقط"}
	# 	return {**base, "status": "missing_punch", "source": "fingerprint", "notes": "لا توجد بصمة انصراف"}
	# ───── نهاية الكود الأصلي ─────
	# [تعديل 2026-12-25] الحضور الإداري (الموظف على وضع «بدون تأكيد» صراحة فقط)
	if all_open or (not period_rows and confirm_mode == "none"):
		worked = sum(r["worked"] for r in period_rows) if period_rows else g["workMinutes"]
		return {**base, "status": "present", "source": "manual",
		        "workedMinutes": worked,
		        "lateMinutes": sum(r["late"] for r in period_rows),
		        "dayPortion": earned_portion(period_rows),
		        **confirm_info,
		        "notes": "لا يتطلب بصمة انصراف — احتُسبت ساعات الفترة الحاضرة فقط"}
	# [تعديل 2026-12-25] لا دوام محدد ولا بصمة خروج: يبقى السلوك الاحتياطي القديم
	if check_out is None and not period_rows:
		return {**base, "status": "missing_punch", "source": "fingerprint", "notes": "لا توجد بصمة انصراف"}

	if period_rows:
		worked = sum(r["worked"] for r in period_rows)
		late_minutes = sum(r["late"] for r in period_rows)
		early_minutes = sum(r["early"] for r in period_rows)
		# الفترة الغائبة تُحسم بأحكام الغياب، ولا تُعدّ بصمتها ناقصة أيضًا
		missing_exit = [r for r in period_rows if r["required"] and r["missingExit"] and not r["absent"]]
		missing_entry = [r for r in period_rows if r["required"] and r["missingEntry"] and not r["absent"]]
		if missing_exit or missing_entry:
			return {**base, "status": "missing_punch", "source": "fingerprint",
			        "workedMinutes": worked, "lateMinutes": late_minutes, "earlyMinutes": early_minutes,
			        "dayPortion": earned_portion(period_rows), **confirm_info,
			        "notes": "بصمة ناقصة — %s" % "، ".join(r["name"] or "فترة" for r in missing_exit + missing_entry)}
	else:
		worked = max(0, check_out - check_in)
		late_minutes = early_minutes = 0

	overtime_minutes = 0
	# [تعديل 2026-12-25] الحساب الآن يصل هنا أحيانًا بلا بصمة خروج (بصمة واحدة)،
	# فلا يُضاف إضافي بلا بصمة خروج.
	if emp_ps.get("overtimeEnabled") is not False and check_out is not None:
		extra = 0
		if info:
			if g["overtimeEarly"]:
				extra += max(0, info["start"] - check_in)
			if g["overtimeLate"]:
				extra += max(0, check_out - info["end"])
		else:
			extra = worked - g["workMinutes"]
		if extra >= g["overtimeMin"]:
			overtime_minutes = int(round(extra))

	# [إضافة 2026-12-25] حالة كل فترة محفوظة مع اليوم للعرض في التقارير
	period_statuses = [{
		"name": r.get("name") or "",
		"status": "absent" if r["absent"] else ("late" if r["late"] > 0 else ("early" if r["early"] > 0 else "present")),
		"absent": bool(r["absent"]), "late": r["late"], "early": r["early"],
	} for r in period_rows]

	# ───── [تعطيل 2026-12-25] الكود الأصلي للغياب على مستوى الفترة ─────
	# كان أي غياب في فترة يُرجع اليوم كله «غائبًا» بحصة الغياب فقط دون تمييز
	# الفترات الحاضرة ولا احتساب نصف يوم حاضر / نصف غائب.
	# absent_rows = [r for r in period_rows if r["required"] and r["absent"]]
	# if absent_rows:
	# 	absent_portion = round2(len(absent_rows) / float(len(period_rows) or 1))
	# 	return {**base, "status": "absent", "workedMinutes": worked, "lateMinutes": late_minutes,
	# 	        "earlyMinutes": early_minutes, "overtimeMinutes": overtime_minutes, "paid": False,
	# 	        "dayPortion": absent_portion, "source": "fingerprint", **confirm_info,
	# 	        "notes": "غياب الفترة — %s (تجاوز نهاية التأخير المسموح به)" % "، ".join(
	# 	            r["name"] or "فترة" for r in absent_rows)}
	# ───── نهاية الكود الأصلي ─────
	# [تعديل 2026-12-25] أحكام الغياب الجديدة:
	#   * كل الفترات الملزمة غائبة      = غائب يوم كامل.
	#   * بعض الفترات غائبة وبعضها حاضر = نصف يوم (حاضر في فترة / غائب في أخرى)،
	#     مع بقاء تأخير الفترة الحاضرة وانصرافها المبكر.
	absent_rows = [r for r in period_rows if r["required"] and r["absent"]]
	if absent_rows:
		present_rows = [r for r in period_rows if r["required"] and not r["absent"]]
		absent_names = "، ".join(r["name"] or "فترة" for r in absent_rows)
		present_names = "، ".join(r["name"] or "فترة" for r in present_rows)
		period_note = "غياب: %s" % absent_names
		if present_rows:
			period_note += " | حضور: %s" % present_names
		if late_minutes > 0:
			period_note += " | تأخير: %d دقيقة" % late_minutes
		if early_minutes > 0:
			period_note += " | انصراف مبكر: %d دقيقة" % early_minutes
		if confirm_note:
			period_note += " | " + confirm_note
		if not present_rows:
			return {**base, "status": "absent", "workedMinutes": 0, "lateMinutes": 0,
			        "earlyMinutes": 0, "overtimeMinutes": 0, "paid": False,
			        "dayPortion": 1, "source": "fingerprint", **confirm_info,
			        "periodStatuses": period_statuses,
			        "notes": "غياب اليوم — %s" % period_note}
		return {**base, "status": "half_day", "workedMinutes": worked,
		        "lateMinutes": late_minutes, "earlyMinutes": early_minutes,
		        "overtimeMinutes": overtime_minutes, "paid": True,
		        "dayPortion": earned_portion(present_rows), "source": "fingerprint",
		        **confirm_info, "periodStatuses": period_statuses,
		        "notes": "نصف يوم حاضر / نصف غائب — %s" % period_note}

	# الساعات المتوقعة = الفترات التي تتطلب تأكيدًا فقط (الفترات «بدون تأكيد» لا تُطالب بها)
	expected = sum(r["end"] - r["start"] for r in period_rows if r["required"]) if period_rows else (info["required"] if info else 0)
	portion = earned_portion(period_rows)
	status = "present"
	if info and not all_open and expected and worked < expected * 0.5:
		status = "half_day"
	if late_minutes > 0:
		status = "late"
	return {**base, "status": status, "workedMinutes": worked, "lateMinutes": late_minutes,
	        "earlyMinutes": early_minutes, "overtimeMinutes": overtime_minutes,
	        "dayPortion": portion, "paid": True, "source": "fingerprint", **confirm_info,
	        "periodStatuses": period_statuses,
	        "notes": confirm_note}


def process_attendance(state, options=None):
	options = options or {}
	frm = date_only(options.get("from")) or month_range(datetime.now().year, datetime.now().month)["from"]
	to = date_only(options.get("to")) or today_iso()
	employee_ids = options.get("employeeIds") or []
	employees = []
	for emp in state.get("employees") or []:
		if employee_ids:
			if emp.get("id") not in employee_ids:
				continue
		elif options.get("employeeId") and emp.get("id") != options["employeeId"]:
			continue
		if options.get("branchId") and emp.get("branchId") != options["branchId"]:
			continue
		if options.get("departmentId") and emp.get("departmentId") != options["departmentId"]:
			continue
		if emp.get("status") == "terminated" and emp.get("terminationDate") and date_only(emp["terminationDate"]) < frm:
			continue
		employees.append(emp)

	punch_map = records_by_employee_date(state, frm, to)
	holidays = holiday_set(state)
	existing = {"%s|%s" % (d.get("empId"), d.get("date")): d for d in state.get("attendanceDaily") or []}
	records = []
	for emp in employees:
		start = date_only(emp.get("joinDate")) if emp.get("joinDate") and date_only(emp["joinDate"]) > frm else frm
		end = date_only(emp.get("terminationDate")) if emp.get("terminationDate") and date_only(emp["terminationDate"]) < to else to
		for day in each_date(start, end):
			punches = punch_map.get("%s|%s" % (emp["id"], day), [])
			day_period = options.get("period") or payroll_period_for_day(state, day)
			row = compute_day(state, emp, day, punches, {"holidaySet": holidays, "period": day_period})
			prev = existing.get("%s|%s" % (emp["id"], day))
			records.append(prev if prev and prev.get("locked") else row)

	new_keys = {"%s|%s" % (r.get("empId"), r.get("date")) for r in records}
	kept = [r for r in state.get("attendanceDaily") or [] if "%s|%s" % (r.get("empId"), r.get("date")) not in new_keys]
	state["attendanceDaily"] = kept + records

	def count(status):
		return len([r for r in records if r.get("status") == status])

	return {
		"from": frm, "to": to, "employees": len(employees), "days": len(records),
		"present": len([r for r in records if r.get("status") in ("present", "late")]),
		"late": count("late"), "absent": count("absent"), "leave": count("leave"),
		"missingPunch": count("missing_punch"),
		"overtimeMinutes": sum(num(r.get("overtimeMinutes")) for r in records),
		"lateMinutes": sum(num(r.get("lateMinutes")) for r in records),
	}


def attendance_for(state, frm, to, filters=None):
	filters = filters or {}
	from_d, to_d = date_only(frm), date_only(to)
	rows = []
	for r in state.get("attendanceDaily") or []:
		if r.get("date", "") < from_d or r.get("date", "") > to_d:
			continue
		if filters.get("employeeId") and r.get("empId") != filters["employeeId"]:
			continue
		if filters.get("branchId") and r.get("branchId") != filters["branchId"]:
			continue
		if filters.get("departmentId") and r.get("departmentId") != filters["departmentId"]:
			continue
		if filters.get("status") and r.get("status") != filters["status"]:
			continue
		rows.append(r)
	return rows


SUMMARY_KEYS = ("totalDays", "presentDays", "lateDays", "absentDays", "leaveDays", "unpaidLeaveDays",
                "halfDays", "missingPunchDays", "lateMinutes", "earlyMinutes", "overtimeMinutes",
                "workingDays", "paidLeaveDays", "convertedLateMinutes", "holidayOrWeekend",
                "absentPortion", "missingPortion", "confirmLateMinutes", "confirmMissingDays")


def attendance_summary_for_employee(state, employee_id, frm, to):
	rows = attendance_for(state, frm, to, {"employeeId": employee_id})
	summary = {k: 0 for k in SUMMARY_KEYS}
	types = leave_type_map(state)
	for r in rows:
		status = r.get("status")
		if status in ("weekend", "holiday", "future", "not_tracked"):
			if status in ("weekend", "holiday"):
				summary["holidayOrWeekend"] += 1
				summary["overtimeMinutes"] += num(r.get("overtimeMinutes"))
			continue
		summary["workingDays"] += 1
		portion = num(r.get("dayPortion"), 1) or 1
		if status == "present":
			summary["presentDays"] += 1
			summary["missingPortion"] += max(0, 1 - portion)
		elif status == "late":
			summary["presentDays"] += 1
			summary["lateDays"] += 1
			summary["missingPortion"] += max(0, 1 - portion)
		elif status == "missing_punch":
			summary["presentDays"] += 1
			summary["missingPunchDays"] += 1
			summary["missingPortion"] += max(0, 1 - portion)
		elif status == "half_day":
			summary["halfDays"] += 1
		elif status == "absent":
			summary["absentDays"] += 1
			summary["absentPortion"] += portion
		elif status == "leave":
			summary["leaveDays"] += portion
			leave_type = types.get(r.get("leaveTypeId")) or {}
			if leave_type.get("isPaid") is False:
				summary["unpaidLeaveDays"] += portion
			else:
				summary["paidLeaveDays"] += portion
		# دقائق التأخير لا تُنتج إلا من الفترات الحاضرة؛ والفترة الغائبة تُصفّرها في compute_day
		summary["lateMinutes"] += num(r.get("lateMinutes"))
		summary["earlyMinutes"] += num(r.get("earlyMinutes"))
		summary["overtimeMinutes"] += num(r.get("overtimeMinutes"))
		summary["confirmLateMinutes"] += num(r.get("confirmLateMinutes"))
		summary["confirmMissingDays"] += 1 if num(r.get("missingConfirmPeriods")) > 0 else 0
		if r.get("convertedToLeave"):
			summary["convertedLateMinutes"] += num(r.get("lateMinutes")) + num(r.get("earlyMinutes"))
	return summary


# ───────────────────────── الإجازات والأرصدة ─────────────────────────
def leave_year(value):
	text = date_only(value) or today_iso()
	return int(text[:4])


def employee_work_hours(state, employee):
	"""ساعات الدوام الفعلية للموظف بالساعات بحسب إعدادات الرواتب الفعّلة."""
	ps = employee_payroll_settings(state, employee)
	minutes = num(ps.get("workMinutesPerDay"), 480) or 480
	return round2(minutes / 60.0)


def root_leave_type(state, leave_type):
	"""يرجع النوع الرئيسي للطلب؛ الأنواع الفرعية تستهلك رصيد نوعها الرئيسي."""
	leave_type = leave_type or {}
	parent_id = str(leave_type.get("parentLeaveTypeId") or "").strip()
	if parent_id:
		parent = next((t for t in (state.get("leaveTypes") or []) if t.get("id") == parent_id), None)
		if parent:
			return parent
	return leave_type


def leave_type_hours_per_day(state, employee, leave_type=None):
	root = root_leave_type(state, leave_type)
	configured_hours = num(root.get("hoursPerWorkingDay"), 0)
	if configured_hours > 0:
		return round2(configured_hours)
	return employee_work_hours(state, employee)


def is_partial_hours_leave_type(leave_type):
	"""هل نوع الإجازة جزئي/ساعي؟ يتعرف على الوضع القديم أو الأنواع القادمة من ERPNext."""
	if not isinstance(leave_type, dict):
		return False
	mode = str(leave_type.get("unitMode") or leave_type.get("leaveUnit") or "").strip().lower()
	if mode in ("hours", "partial_hours", "time", "hourly", "partial"):
		return True
	category = str(leave_type.get("leaveCategory") or "").strip().lower()
	if category == "annual_short" or "short" in category or "partial" in category or "hour" in category:
		return True
	name = str(leave_type.get("name") or "").lower()
	return any(token in name for token in ("قصير", "جزئي", "بالساعات", "short", "partial"))


def leave_request_hours(state, employee, leave_type, frm, to, start_time=None, end_time=None):
	"""تحسب ساعات الإجازة بدقة للدخول/الخروج أو الأيام الكاملة."""
	if is_partial_hours_leave_type(leave_type) and start_time and end_time:
		start = parse_time_to_minutes(start_time)
		end = parse_time_to_minutes(end_time)
		if start is not None and end is not None:
			if end < start:
				end += 1440
			minutes = max(0, end - start)
			return round2(minutes / 60.0), minutes
		days = count_leave_days(state, frm, to, leave_type)
	else:
		days = count_leave_days(state, frm, to, leave_type)
	return round2(num(days) * leave_type_hours_per_day(state, employee, leave_type)), int(round(num(days) * leave_type_hours_per_day(state, employee, leave_type) * 60))


def leave_balance_hours(state, employee, leave_type, year):
	root = root_leave_type(state, leave_type)
	balance = ensure_balance(state, employee.get("id") if isinstance(employee, dict) else employee,
	                         root.get("id"), year)
	hours_per_day = leave_type_hours_per_day(state, employee, root)
	entitlement_days = num(balance.get("entitlement"), num(root.get("daysPerYear"), 0))
	entitlement_hours = round2(entitlement_days * hours_per_day)
	used_hours = round2(num(balance.get("used")) * hours_per_day)
	converted_hours = round2(num(balance.get("converted")) * hours_per_day)
	adjusted_hours = round2(num(balance.get("adjusted")) * hours_per_day)
	balance_hours = round2(num(balance.get("balance")) * hours_per_day)
	return {
		"rootLeaveTypeId": root.get("id"), "rootLeaveTypeName": root.get("name") or "",
		"hoursPerDay": hours_per_day,
		"entitlementHours": entitlement_hours,
		"usedHours": used_hours,
		"convertedHours": converted_hours,
		"adjustedHours": adjusted_hours,
		"balanceHours": balance_hours,
		"usedDays": round2(used_hours / hours_per_day) if hours_per_day else 0,
		"balanceDays": round2(balance_hours / hours_per_day) if hours_per_day else 0,
	}


def ensure_balance(state, employee_id, leave_type_id, year):
	balances = state.setdefault("leaveBalances", [])
	for rec in balances:
		if rec.get("employeeId") == employee_id and rec.get("leaveTypeId") == leave_type_id and num(rec.get("year")) == num(year):
			rec["balance"] = round2(num(rec.get("entitlement")) + num(rec.get("accrued")) + num(rec.get("carried")) + num(rec.get("adjusted")) - num(rec.get("used")) - num(rec.get("converted")))
			# حقول الساعات مشتقة من ساعة الدوام ولا تخزن كرصيد مستقل؛ تُحدَّث مع الرصيد الأساسي.
			leave_type = next((t for t in state.get("leaveTypes") or [] if t.get("id") == leave_type_id), {})
			hours_per_day = num(leave_type.get("hoursPerWorkingDay")) or num((state.get("payrollSettings") or {}).get("workMinutesPerDay"), 480) / 60.0
			rec["balanceHours"] = round2(num(rec.get("balance")) * hours_per_day)
			rec["entitlementHours"] = round2(num(rec.get("entitlement")) * hours_per_day)
			rec["usedHours"] = round2(num(rec.get("used")) * hours_per_day)
			rec["convertedHours"] = round2(num(rec.get("converted")) * hours_per_day)
			rec["adjustedHours"] = round2(num(rec.get("adjusted")) * hours_per_day)
			rec["hoursPerDay"] = round2(hours_per_day)
			return rec
	leave_type = next((t for t in state.get("leaveTypes") or [] if t.get("id") == leave_type_id), {})
	hours_per_day = num(leave_type.get("hoursPerWorkingDay")) or num((state.get("payrollSettings") or {}).get("workMinutesPerDay"), 480) / 60.0
	entitlement_days = num(leave_type.get("daysPerYear"), 0)
	rec = {
		"id": uid("lb_"), "employeeId": employee_id, "leaveTypeId": leave_type_id, "year": year,
		"entitlement": entitlement_days, "accrued": 0, "used": 0,
		"converted": 0, "adjusted": 0, "carried": 0,
		"balance": entitlement_days, "hoursPerDay": round2(hours_per_day),
		"entitlementHours": round2(entitlement_days * hours_per_day),
		"usedHours": 0, "convertedHours": 0, "adjustedHours": 0,
		"balanceHours": round2(entitlement_days * hours_per_day), "updatedAt": _now(),
	}
	balances.append(rec)
	return rec


def add_leave_ledger(state, entry):
	state.setdefault("leaveLedger", [])
	rec = {"id": uid("ll_"), "createdAt": _now(), **entry}
	state["leaveLedger"].append(rec)
	return rec


def available_leave(state, employee_id, leave_type_id, day):
	return ensure_balance(state, employee_id, leave_type_id, leave_year(day))["balance"]


def count_leave_days(state, frm, to, leave_type):
	policy = state.get("leavePolicy") or {}
	holidays = list(holiday_set(state))
	dates = each_date(frm, to)
	if leave_type and leave_type.get("countWeekends"):
		return len(dates)
	if policy.get("workingDaysOnly") is False:
		return len(dates)
	return len(working_dates(frm, to, holidays, state.get("settings") or {}))


def approve_leave_request(state, request_id, approver=None):
	approver = approver or {}
	request = next((r for r in state.get("leaveRequests") or [] if r.get("id") == request_id), None)
	if not request:
		raise ValueError("طلب الإجازة غير موجود")
	if request.get("status") == "approved":
		raise ValueError("الطلب معتمد بالفعل")
	leave_type = next((t for t in state.get("leaveTypes") or [] if t.get("id") == request.get("leaveTypeId")), None)
	if not leave_type:
		raise ValueError("نوع الإجازة غير موجود")
	policy = state.get("leavePolicy") or {}
	root = root_leave_type(state, leave_type)
	employee = find_employee(state, request["employeeId"])
	hours_per_day = leave_type_hours_per_day(state, employee, root)
	days = num(request.get("days"), 0) or count_leave_days(state, request.get("fromDate"), request.get("toDate"), leave_type)
	hours, minutes = leave_request_hours(state, employee, leave_type, request.get("fromDate"), request.get("toDate"),
	                                      request.get("fromTime"), request.get("toTime"))
	available = available_leave(state, request["employeeId"], root.get("id") or leave_type["id"], request.get("fromDate"))
	available_hours = round2(available * hours_per_day)
	allow_negative = policy.get("allowNegativeBalance") is True or leave_type.get("allowNegative") is True
	if num(root.get("daysPerYear")) > 0 and not allow_negative and hours > available_hours + 0.0001:
		raise ValueError("الرصيد المتاح %s ساعة (%s يومًا)، والمطلوب %s ساعة" % (round2(available_hours), round2(available), round2(hours)))

	year = leave_year(request.get("fromDate"))
	root = root_leave_type(state, leave_type)
	hours_per_day = leave_type_hours_per_day(state, find_employee(state, request["employeeId"]), root)
	hours, minutes = leave_request_hours(state, find_employee(state, request["employeeId"]), leave_type,
	                                      request.get("fromDate"), request.get("toDate"),
	                                      request.get("fromTime"), request.get("toTime"))
	request["deductedHours"] = hours
	request["deductedMinutes"] = minutes
	request["rootLeaveTypeId"] = root.get("id")
	balance = ensure_balance(state, request["employeeId"], root.get("id"), year)
	effective_days = round2(hours / hours_per_day) if hours_per_day else days
	balance["used"] = round2(num(balance.get("used")) + effective_days)
	balance["usedHours"] = round2(num(balance.get("usedHours")) + hours)
	balance["balance"] = round2(num(balance.get("balance")) - effective_days)
	balance["balanceHours"] = round2(num(balance.get("balanceHours")) - hours)
	balance["updatedAt"] = _now()

	request.update({
		"status": "approved",
		"approvedBy": approver.get("name") or approver.get("id") or "النظام",
		"approvedById": approver.get("id") or "",
		"approvedAt": _now(),
		"days": days,
	})
	add_leave_ledger(state, {
		"employeeId": request["employeeId"], "leaveTypeId": root.get("id") or request["leaveTypeId"],
		"subLeaveTypeId": request["leaveTypeId"], "year": year,
		"date": date_only(request.get("fromDate")), "type": "used", "days": -effective_days,
		"hours": -hours, "minutes": -minutes, "reference": request["id"],
		"notes": "اعتماد إجازة %s من %s إلى %s — %s ساعة" % (leave_type.get("name") or "", request.get("fromDate"), request.get("toDate"), hours),
	})

	holidays = holiday_set(state)
	portion = num(request.get("dayPortion"), 1) or 1
	for day in each_date(request.get("fromDate"), request.get("toDate")):
		if policy.get("workingDaysOnly") is not False and (not is_workday(day, state.get("settings") or {}) or day in holidays):
			continue
		existing = next((d for d in state.get("attendanceDaily") or [] if d.get("empId") == request["employeeId"] and d.get("date") == day), None)
		employee = find_employee(state, request["employeeId"]) or {}
		rec = {
			"id": existing["id"] if existing else "ad_%s_%s" % (request["employeeId"], day),
			"empId": request["employeeId"], "employeeId": request["employeeId"],
			"employeeName": employee.get("name") or "", "employeeNumber": employee.get("employeeNumber") or "",
			"branchId": employee.get("branchId") or "", "departmentId": employee.get("departmentId") or "",
			"date": day, "shiftId": employee.get("shiftId") or "",
			"checkIn": "", "checkOut": "", "workedMinutes": 0, "lateMinutes": 0,
			"earlyMinutes": 0, "overtimeMinutes": 0, "status": "leave",
			"leaveTypeId": request["leaveTypeId"], "leaveRequestId": request["id"],
			"dayPortion": portion, "paid": leave_type.get("isPaid") is not False,
			"source": "leave", "correctionId": "", "locked": True,
			"notes": leave_type.get("name") or "", "processedAt": _now(),
		}
		if existing:
			existing.update(rec)
		else:
			state.setdefault("attendanceDaily", []).append(rec)
	return request


def cancel_leave_request(state, request_id, user=None):
	user = user or {}
	request = next((r for r in state.get("leaveRequests") or [] if r.get("id") == request_id), None)
	if not request:
		raise ValueError("طلب الإجازة غير موجود")
	was_approved = request.get("status") == "approved"
	request.update({"status": "cancelled", "cancelledBy": user.get("name") or user.get("id") or "", "cancelledAt": _now()})
	if was_approved:
		days = num(request.get("days"), 0)
		leave_type = next((t for t in state.get("leaveTypes") or [] if t.get("id") == request.get("leaveTypeId")), {})
		root = root_leave_type(state, leave_type)
		employee = find_employee(state, request["employeeId"])
		hours_per_day = leave_type_hours_per_day(state, employee, root)
		hours = num(request.get("deductedHours"))
		if hours <= 0:
			hours = round2(num(days) * hours_per_day)
		minutes = num(request.get("deductedMinutes"))
		if minutes <= 0:
			minutes = round2(hours * 60)
		effective_days = round2(hours / hours_per_day) if hours_per_day else days
		balance = ensure_balance(state, request["employeeId"], root.get("id") or request["leaveTypeId"], leave_year(request.get("fromDate")))
		balance["used"] = round2(max(0, num(balance.get("used")) - effective_days))
		balance["usedHours"] = round2(max(0, num(balance.get("usedHours")) - hours))
		balance["balance"] = round2(num(balance.get("balance")) + effective_days)
		balance["balanceHours"] = round2(num(balance.get("balanceHours")) + hours)
		add_leave_ledger(state, {
			"employeeId": request["employeeId"], "leaveTypeId": root.get("id") or request["leaveTypeId"],
			"subLeaveTypeId": request["leaveTypeId"], "year": leave_year(request.get("fromDate")),
			"date": today_iso(), "type": "cancel", "days": effective_days,
			"hours": hours, "minutes": minutes, "reference": request["id"], "notes": "إلغاء إجازة معتمدة وإرجاع الساعات",
		})
		state["attendanceDaily"] = [d for d in state.get("attendanceDaily") or [] if d.get("leaveRequestId") != request["id"]]
	return request


def run_leave_accrual(state, year, month):
	results = []
	policy = state.get("leavePolicy") or {}
	for employee in [e for e in state.get("employees") or [] if e.get("status") != "terminated"]:
		for leave_type in state.get("leaveTypes") or []:
			mode = leave_type.get("accrual") or ("monthly" if policy.get("accrualMode") == "monthly" else "annual")
			if mode not in ("monthly", "annual") or num(leave_type.get("daysPerYear")) <= 0:
				continue
			balance = ensure_balance(state, employee["id"], leave_type["id"], year)
			if mode == "monthly":
				per_month = num(leave_type.get("daysPerYear")) / 12.0
				key = "accrual:%s:%s" % (year, month)
			else:
				per_month = num(leave_type.get("daysPerYear"))
				key = "annual:%s" % year
			exists = any(l.get("employeeId") == employee["id"] and l.get("leaveTypeId") == leave_type["id"] and l.get("key") == key
			             for l in state.get("leaveLedger") or [])
			if exists:
				continue
			if mode == "monthly":
				balance["accrued"] = round2(num(balance.get("accrued")) + per_month)
				balance["balance"] = round2(num(balance.get("balance")) + per_month)
				ledger_type, ledger_date = "accrual", "%04d-%02d-01" % (year, month)
				notes = "استحقاق شهر %s/%s" % (month, year)
			else:
				balance["adjusted"] = round2(num(balance.get("adjusted")) + per_month)
				balance["balance"] = round2(num(balance.get("balance")) + per_month)
				ledger_type, ledger_date = "entitlement", "%04d-01-01" % year
				notes = "استحقاق سنوي %s" % year
			balance["updatedAt"] = _now()
			add_leave_ledger(state, {
				"employeeId": employee["id"], "leaveTypeId": leave_type["id"], "year": year,
				"date": ledger_date, "type": ledger_type, "days": round2(per_month), "key": key, "notes": notes,
			})
			results.append({"employeeId": employee["id"], "leaveTypeId": leave_type["id"], "days": round2(per_month)})
	return {"entries": len(results), "details": results}


def carry_over_leaves(state, from_year, to_year):
	policy = state.get("leavePolicy") or {}
	if policy.get("carryOverEnabled") is False:
		return {"carried": 0}
	count = 0
	for leave_type in state.get("leaveTypes") or []:
		if leave_type.get("isCarryOver") is False:
			continue
		max_carry = num(leave_type.get("maxCarryOver"), num(policy.get("maxCarryOverDays"), 0))
		for employee in [e for e in state.get("employees") or [] if e.get("status") != "terminated"]:
			prev = ensure_balance(state, employee["id"], leave_type["id"], from_year)
			carry = max(0, min(num(prev.get("balance")), max_carry))
			if carry <= 0:
				continue
			nxt = ensure_balance(state, employee["id"], leave_type["id"], to_year)
			nxt["carried"] = round2(carry)
			nxt["balance"] = round2(num(nxt.get("entitlement")) + num(nxt.get("accrued")) + carry + num(nxt.get("adjusted")) - num(nxt.get("used")) - num(nxt.get("converted")))
			add_leave_ledger(state, {
				"employeeId": employee["id"], "leaveTypeId": leave_type["id"], "year": to_year,
				"date": "%04d-01-01" % to_year, "type": "carry", "days": round2(carry),
				"key": "carry:%s:%s" % (from_year, to_year), "notes": "ترحيل رصيد من %s" % from_year,
			})
			count += 1
	return {"carried": count}


def run_late_conversion(state, options=None):
	options = options or {}
	now = datetime.now()
	year = int(options.get("year") or now.year)
	month = int(options.get("month") or now.month)
	range_ = month_range(year, month)
	policy = state.get("leavePolicy") or {}
	conv = policy.get("lateConversion") or {}
	if conv.get("enabled") is False:
		return {"skipped": True, "message": "تحويل التأخير إلى إجازات غير مفعّل في الإعدادات", "conversions": []}

	process_attendance(state, {"from": range_["from"], "to": range_["to"]})

	threshold = num(conv.get("thresholdMinutes"), 120)
	max_hours = num(conv.get("maxHoursPerMonth"), 0)
	count_early = bool(conv.get("countEarlyDeparture"))
	conversions = []
	leave_types = state.get("leaveTypes") or []
	default_type = conv.get("leaveTypeId")
	if not default_type:
		candidate = next((t for t in leave_types if t.get("id") == "lt_annual"), None) \
			or next((t for t in leave_types if t.get("name") and "سنوي" in t["name"]), None) \
			or next((t for t in leave_types if t.get("isPaid")), None) \
			or (leave_types[0] if leave_types else {})
		default_type = candidate.get("id", "") if candidate else ""

	for prev in [c for c in state.get("lateConversions") or [] if num(c.get("year")) == year and num(c.get("month")) == month]:
		balance = ensure_balance(state, prev.get("empId") or prev.get("employeeId"), prev.get("leaveTypeId"), year)
		balance["converted"] = round2(max(0, num(balance.get("converted")) - num(prev.get("days"))))
		balance["balance"] = round2(num(balance.get("balance")) + num(prev.get("days")))
		state["leaveLedger"] = [l for l in state.get("leaveLedger") or [] if l.get("conversionId") != prev.get("id")]
		for d in state.get("attendanceDaily") or []:
			if d.get("convertedConversionId") == prev.get("id"):
				d.update({"convertedToLeave": False, "convertedConversionId": "", "convertedDays": 0})
	state["lateConversions"] = [c for c in state.get("lateConversions") or []
	                            if not (num(c.get("year")) == year and num(c.get("month")) == month)]

	def day_minutes(row):
		return num(row.get("lateMinutes")) + (num(row.get("earlyMinutes")) if count_early else 0)

	min_daily = num(conv.get("minDailyLateMinutes"), 0)
	selected_ids = set(options.get("employeeIds") or [])
	selected_branch = str(options.get("branchId") or "").strip()
	for emp in [e for e in state.get("employees") or [] if e.get("status") != "terminated"]:
		if selected_ids and emp.get("id") not in selected_ids:
			continue
		if selected_branch and emp.get("branchId") != selected_branch:
			continue
		rows = [d for d in state.get("attendanceDaily") or [] if d.get("empId") == emp["id"] and d.get("date", "") >= range_["from"] and d.get("date", "") <= range_["to"]]
		eligible = [d for d in rows if not d.get("convertedToLeave") and day_minutes(d) > 0 and day_minutes(d) >= min_daily]
		late_minutes = sum(day_minutes(d) for d in eligible)
		if late_minutes < threshold:
			continue
		convertible = late_minutes if conv.get("mode") == "all" else late_minutes - threshold
		if max_hours > 0:
			convertible = min(convertible, max_hours * 60)
		convertible = int(convertible)
		if convertible <= 0:
			continue
		emp_work_minutes = num(employee_payroll_settings(state, emp).get("workMinutesPerDay"), 480) or 480
		days = round2(convertible / emp_work_minutes)
		if days <= 0:
			continue
		leave_type_id = str(options.get("leaveTypeId") or "").strip() \
			or (emp.get("lateConversionLeaveTypeId") if conv.get("employeeOverride") is not False else "") \
			or default_type
		leave_type = next((t for t in leave_types if t.get("id") == leave_type_id), {})
		balance = ensure_balance(state, emp["id"], leave_type_id, year)
		record = {
			"id": uid("lc_"), "empId": emp["id"], "employeeId": emp["id"],
			"employeeName": emp.get("name") or "", "year": year, "month": month,
			"lateMinutes": late_minutes, "convertedMinutes": convertible, "days": days,
			"leaveTypeId": leave_type_id, "leaveTypeName": leave_type.get("name") or "",
			"thresholdMinutes": threshold, "mode": conv.get("mode"),
			"skipMoneyDeduction": conv.get("skipMoneyDeduction") is not False,
			"createdAt": _now(), "createdBy": options.get("userName") or "النظام",
		}
		state.setdefault("lateConversions", []).append(record)
		balance["converted"] = round2(num(balance.get("converted")) + days)
		balance["balance"] = round2(num(balance.get("balance")) - days)
		balance["updatedAt"] = _now()
		add_leave_ledger(state, {
			"employeeId": emp["id"], "leaveTypeId": leave_type_id, "year": year, "date": range_["to"],
			"type": "late_conversion", "days": -days, "conversionId": record["id"],
			"notes": "تحويل %s دقيقة تأخير إلى %s يوم إجازة (%s/%s)" % (convertible, days, month, year),
		})
		remaining = convertible
		for d in eligible:
			mins = day_minutes(d)
			if mins > 0 and remaining > 0:
				d["convertedToLeave"] = True
				d["convertedConversionId"] = record["id"]
				remaining -= mins
		conversions.append(record)
	return {"year": year, "month": month, "thresholdMinutes": threshold, "conversions": conversions}


# ───────────────────────── محرك الرواتب ─────────────────────────
def active_allowances(state, employee_id, day):
	return [a for a in state.get("employeeAllowances") or []
	        if a.get("employeeId") == employee_id and a.get("status") != "inactive"
	        and (not a.get("effectiveDate") or date_only(a["effectiveDate"]) <= day)
	        and (not a.get("endDate") or date_only(a["endDate"]) >= day)]


def active_deductions(state, employee_id, day):
	return [d for d in state.get("employeeDeductions") or []
	        if d.get("employeeId") == employee_id and d.get("status") != "inactive"
	        and (not d.get("effectiveDate") or date_only(d["effectiveDate"]) <= day)
	        and (not d.get("endDate") or date_only(d["endDate"]) >= day)]


def _component_amount(state, row, base_salary, type_key, collection):
	type_row = next((t for t in state.get(collection) or [] if t.get("id") == row.get(type_key)), {})
	calc = row.get("calculationType") or type_row.get("calculationType") or "fixed"
	value = num(row.get("amount")) if row.get("amount") not in (None, "") else num(type_row.get("value"))
	if calc in ("percentage", "percent"):
		return round2(base_salary * value / 100.0)
	return round2(value)


def allowance_amount(state, row, base_salary):
	return _component_amount(state, row, base_salary, "allowanceTypeId", "allowanceTypes")


def deduction_amount(state, row, base_salary):
	return _component_amount(state, row, base_salary, "deductionTypeId", "deductionTypes")


# ───── [إضافة 2026-12-28] إعدادات رواتب الموظف: وراثة إعدادات النظام مع إمكانية التخصيص ─────
# كل مفاتيح إعدادات الرواتب قابلة للتخصيص على مستوى الموظف عبر كائن payrollOverrides الجزئي،
# ثم تُدمج فوق إعدادات النظام الفعّالة عند أي حساب (كشف راتب، تقارير، نهاية خدمة...).
PAYROLL_OVERRIDABLE_KEYS = tuple(DEFAULT_PAYROLL_SETTINGS.keys())
PAYROLL_OVERRIDABLE_SET = set(PAYROLL_OVERRIDABLE_KEYS)


def _global_payroll_settings(state):
	return {**DEFAULT_PAYROLL_SETTINGS, **((state or {}).get("payrollSettings") or {})}


GENERAL_OVERRIDABLE_KEYS = ("gracePeriodMinutes", "earlyDepartureGraceMinutes", "lateAbsenceMinutes", "absentDeductionDays")


def _merged_shift_period_overrides(state, employee, shift_period=None):
	"""تخصيصات فترة دوام محددة، أو دمج تخصيصات كل فترات دوام الموظف عند الحساب على مستوى اليوم/الكشف."""
	if shift_period is not None:
		return _period_settings_overrides(shift_period)
	merged = {}
	shift = find_shift(state, employee)
	for raw_period in (shift or {}).get("periods") or []:
		for key, value in _period_settings_overrides(raw_period).items():
			if value not in (None, ""):
				merged[key] = value
	return merged


def period_payroll_settings(state, period=None, shift_period=None):
	"""إعدادات الرواتب/الحضور الفعّالة: إعدادات النظام ثم تخصيصات فترة الدوام الجزئية.

	يُقبل `period` أيضًا للتوافق الخلفي (فترة رواتب قديمة تحمل periodSettings).
	"""
	ps = _global_payroll_settings(state)
	for source in (period, shift_period):
		overrides = _period_settings_overrides(source)
		for key in PAYROLL_OVERRIDABLE_KEYS:
			if key in overrides and overrides[key] not in (None, ""):
				ps[key] = overrides[key]
	return ps


def period_general_settings(state, period=None, shift_period=None):
	"""إعدادات الحضور العامة الفعّالة: إعدادات النظام ثم تخصيصات فترة الدوام."""
	s = dict(state.get("settings") or {})
	for source in (period, shift_period):
		overrides = _period_settings_overrides(source)
		for key in GENERAL_OVERRIDABLE_KEYS:
			if key in overrides and overrides[key] not in (None, ""):
				s[key] = overrides[key]
	return s


def employee_payroll_settings(state, employee, period=None, shift_period=None):
	"""إعدادات الرواتب الفعّالة للموظف.

	الأولوية: إعدادات النظام ← تخصيص فترة الدوام ← تخصيص الموظف (payrollOverrides).
	عند عدم تمرير فترة دوام محددة تُدمج تخصيصات فترات دوام الموظف.
	"""
	ps = period_payroll_settings(state, period, shift_period)
	if shift_period is None and employee:
		merged = _merged_shift_period_overrides(state, employee)
		for key in PAYROLL_OVERRIDABLE_KEYS:
			if key in merged and merged[key] not in (None, ""):
				ps[key] = merged[key]
	overrides = (employee or {}).get("payrollOverrides")
	if isinstance(overrides, dict):
		for key in PAYROLL_OVERRIDABLE_KEYS:
			if key in overrides and overrides[key] not in (None, ""):
				ps[key] = overrides[key]
	return ps


def _coerce_payroll_value(key, value):
	"""تحويل قيمة تخصيص إلى نوعها الصحيح وفق نوع الإعداد العام؛ يرفع ValueError عند الخطأ."""
	default = DEFAULT_PAYROLL_SETTINGS.get(key)
	if isinstance(default, bool):
		if isinstance(value, str):
			text = value.strip().lower()
			if text in ("1", "true", "on", "yes", "نعم"):
				return True
			if text in ("0", "false", "off", "no", "لا"):
				return False
			raise ValueError("قيمة غير صالحة للحقل %s" % key)
		return bool(value)
	if isinstance(default, (int, float)) and not isinstance(default, bool):
		if isinstance(value, str):
			value = value.strip().replace(",", "")
		try:
			number = float(value)
		except (TypeError, ValueError):
			raise ValueError("قيمة رقمية غير صالحة للحقل %s" % key)
		if isinstance(default, int):
			return int(round(number))
		return number
	if isinstance(default, list):
		if isinstance(value, str):
			text = value.strip()
			if not text:
				return []
			try:
				value = json.loads(text)
			except Exception:
				raise ValueError("صيغة شرائح الضريبة غير صحيحة (يجب أن تكون JSON)")
		if not isinstance(value, list):
			raise ValueError("صيغة شرائح الضريبة غير صحيحة (يجب أن تكون قائمة JSON)")
		return value
	return "" if value is None else str(value)


def _payroll_values_equal(key, first, second):
	default = DEFAULT_PAYROLL_SETTINGS.get(key)
	if isinstance(default, list) or isinstance(first, list) or isinstance(second, list):
		return json.dumps(first, sort_keys=True, ensure_ascii=False) == json.dumps(second, sort_keys=True, ensure_ascii=False)
	if isinstance(default, bool):
		return bool(first) == bool(second)
	if isinstance(default, (int, float)) and not isinstance(default, bool):
		try:
			return abs(float(first) - float(second)) < 1e-9
		except (TypeError, ValueError):
			return False
	return str("" if first is None else first) == str("" if second is None else second)


def normalize_payroll_overrides(raw, global_ps=None, prune_equal=True):
	"""تنظيف تخصيصات إعدادات الموظف: مفاتيح معروفة فقط، أنواع صحيحة، وحذف ما يساوي إعداد النظام.

	حذف القيم المساوية لإعدادات النظام (أو الفارغة) يجعل الموظف يرث الإعداد العام ديناميكيًا
	إذا تغيّر لاحقًا.
	"""
	if not isinstance(raw, dict):
		return {}
	reference = {**DEFAULT_PAYROLL_SETTINGS, **(global_ps or {})}
	normalized = {}
	for key in PAYROLL_OVERRIDABLE_KEYS:
		if key not in raw:
			continue
		value = raw.get(key)
		if value is None or value == "":
			continue
		value = _coerce_payroll_value(key, value)
		if prune_equal and _payroll_values_equal(key, value, reference.get(key)):
			continue
		normalized[key] = value
	return normalized


def allowance_total_for(state, employee, day=None):
	"""مجموع البدلات الفعّالة للموظف في تاريخ معيّن (النسبية تُحسب على الراتب الأساسي)."""
	employee = employee or {}
	day = date_only(day) or today_iso()
	base_salary = num(employee.get("baseSalary"))
	total = 0.0
	for row in active_allowances(state, employee.get("id"), day):
		amount = allowance_amount(state, row, base_salary)
		if amount:
			total += amount
	return round2(total)


def employee_total_salary(state, employee, day=None):
	"""إجمالي الراتب = الراتب الأساسي + البدلات الفعّالة في التاريخ المحدد (افتراضيًا اليوم)."""
	employee = employee or {}
	return round2(num(employee.get("baseSalary")) + allowance_total_for(state, employee, day))


def employee_calculation_basis(employee):
	"""طريقة احتساب الأجر: gross (إجمالي الراتب، الافتراضي) أو base (الراتب الأساسي)."""
	basis = str((employee or {}).get("calculationBasis") or "").strip().lower()
	return basis if basis in ("gross", "base") else "gross"


def employee_wage_basis(state, employee, day=None, total_salary=None):
	"""وعاء احتساب الأجر اليومي والساعة ووعاء الخصومات النسبية حسب طريقة الاحتساب."""
	employee = employee or {}
	if employee_calculation_basis(employee) == "base":
		return round2(num(employee.get("baseSalary")))
	if total_salary is None:
		total_salary = employee_total_salary(state, employee, day)
	return round2(num(total_salary))


def monthly_working_days(state, day=None):
	"""عدد أيام العمل الفعلية لشهر التاريخ المحدد (بعد العطل الأسبوعية والرسمية)."""
	day = date_only(day) or today_iso()
	year, month = int(day[:4]), int(day[5:7])
	range_ = month_range(year, month)
	return len(working_dates(range_["from"], range_["to"], holiday_set(state), state.get("settings") or {}))


def employee_wage_summary(state, employee, day=None, work_days=None):
	"""ملخص أجور الموظف المعروض في الواجهات: الإجمالي واليومي والساعة وطريقة الاحتساب."""
	employee = employee or {}
	day = date_only(day) or today_iso()
	ps = employee_payroll_settings(state, employee)
	base = round2(num(employee.get("baseSalary")))
	total = employee_total_salary(state, employee, day)
	basis_name = employee_calculation_basis(employee)
	wage_basis = base if basis_name == "base" else total
	if ps.get("dailyWageBasis") == "working_days":
		days = work_days if work_days is not None else monthly_working_days(state, day)
		daily = wage_basis / days if days and days > 0 else wage_basis / 30.0
	else:
		daily = wage_basis / 30.0
	work_minutes = num(ps.get("workMinutesPerDay"), 480) or 480
	hourly = daily / (work_minutes / 60.0) if work_minutes else 0.0
	return {
		"baseSalary": base,
		"totalSalary": total,
		"allowancesTotal": round2(total - base),
		"calculationBasis": basis_name,
		"calculationBasisLabel": "على إجمالي الراتب" if basis_name == "gross" else "على الراتب الأساسي",
		"wageBasis": round2(wage_basis),
		"dailyWage": round2(daily),
		"hourlyWage": round2(hourly),
		"workMinutesPerDay": work_minutes,
	}


def tax_for(state, gross, ps=None):
	ps = ps or _global_payroll_settings(state)
	if not ps.get("taxEnabled"):
		return 0
	exempt = num(ps.get("taxExemptLimit"), 0)
	taxable = max(0, gross - exempt)
	brackets = ps.get("taxBrackets") or []
	if ps.get("taxMode") == "brackets" and brackets:
		tax = 0.0
		last = 0.0
		for bracket in brackets:
			up_to = num(bracket.get("upTo"), 0)
			rate = num(bracket.get("rate"), 0) / 100.0
			amount = max(0, min(taxable, up_to) - last) if up_to > 0 else max(0, taxable - last)
			tax += amount * rate
			last = up_to if up_to > 0 else last
			if up_to > 0 and taxable <= up_to:
				break
		return round2(tax)
	rate = ps.get("taxRate")
	if rate is None:
		rate = (state.get("settings") or {}).get("taxRate", 0)
	return round2(taxable * num(rate) / 100.0)


def employee_in_period(employee, period):
	if employee.get("status") == "terminated" and (not employee.get("terminationDate") or date_only(employee["terminationDate"]) < period["fromDate"]):
		return False
	if employee.get("joinDate") and date_only(employee["joinDate"]) > period["toDate"]:
		return False
	if employee.get("payrollExcluded") is True:
		return False
	return True


def payroll_rates(state, employee, daily_wage=None, day=None, work_days=None, ps=None):
	"""الأجر اليومي وأجر الدقيقة وأجر الساعة وفق إعدادات الموظف الفعّالة.

	- وعاء الأجر: إجمالي الراتب (أساسي + بدلات فعّالة) أو الأساسي حسب calculationBasis.
	- الأجر اليومي: وعاء الأجر ÷ 30 أو ÷ أيام العمل وفق dailyWageBasis.
	- أجر الساعة: الأجر اليومي ÷ (workMinutesPerDay ÷ 60).
	"""
	ps = ps or employee_payroll_settings(state, employee)
	work_minutes = num(ps.get("workMinutesPerDay"), 480) or 480
	if daily_wage is None:
		day = date_only(day) or today_iso()
		wage_basis = employee_wage_basis(state, employee, day)
		if ps.get("dailyWageBasis") == "working_days":
			days = work_days if work_days is not None else monthly_working_days(state, day)
			daily_wage = wage_basis / days if days and days > 0 else wage_basis / 30.0
		else:
			daily_wage = wage_basis / 30.0
	minute_rate = daily_wage / work_minutes if work_minutes else 0
	return daily_wage, minute_rate, (minute_rate * 60)


def late_deduction_amount(state, employee, minutes, minimum=None, daily_wage=None, day=None, work_days=None, ps=None):
	"""خصم دقائق التأخير/الانصراف المبكر وفق إعدادات الموظف الفعّالة (النمط والمعامل والأجر)."""
	ps = ps or employee_payroll_settings(state, employee)
	minutes = num(minutes)
	if minutes <= 0 or ps.get("lateDeductionMode") == "none":
		return 0.0
	if minimum is None:
		minimum = num(ps.get("lateDeductionMinimumMinutes"), 1)
	if minutes < minimum:
		return 0.0
	_daily, minute_rate, hourly_rate = payroll_rates(state, employee, daily_wage, day=day, work_days=work_days, ps=ps)
	multiplier = num(ps.get("lateDeductionMultiplier"), 1)
	if ps.get("lateDeductionMode") == "per_hour_block":
		return round2(math.ceil(minutes / 60.0) * hourly_rate * multiplier)
	return round2(minutes * minute_rate * multiplier)


def compute_employee_payslip(state, employee, period):
	# [تعديل 2026-12-28] إعدادات الرواتب الفعّالة للموظف (إعدادات النظام + تخصيصات الموظف)
	ps = employee_payroll_settings(state, employee, period)
	settings = state.get("settings") or {}
	holidays = list(holiday_set(state))
	work_days = len(working_dates(period["fromDate"], period["toDate"], holidays, settings))
	base_salary = num(employee.get("baseSalary"))
	calc_basis = employee_calculation_basis(employee)

	eligible_days = work_days
	if employee.get("joinDate") and date_only(employee["joinDate"]) > period["fromDate"]:
		eligible_days = len(working_dates(employee["joinDate"], period["toDate"], holidays, settings))
	if employee.get("terminationDate") and date_only(employee["terminationDate"]) < period["toDate"]:
		start = employee["joinDate"] if employee.get("joinDate") and date_only(employee["joinDate"]) > period["fromDate"] else period["fromDate"]
		eligible_days = len(working_dates(start, employee["terminationDate"], holidays, settings))
	proration = max(0.0, min(1.0, eligible_days / float(work_days))) if work_days else 1.0
	basic_earning = round2(base_salary * proration)

	att = attendance_summary_for_employee(state, employee["id"], period["fromDate"], period["toDate"])
	absent_days = att["absentDays"]
	half_days = att["halfDays"]
	unpaid_leave_days = att["unpaidLeaveDays"]
	skip_converted = ps.get("skipLateDeductionForConvertedLeave") is not False
	late_minutes = max(0, att["lateMinutes"] - num(att["convertedLateMinutes"])) if skip_converted else att["lateMinutes"]
	early_minutes = max(0, att["earlyMinutes"] - num(att["convertedLateMinutes"])) if skip_converted else att["earlyMinutes"]
	overtime_minutes = att["overtimeMinutes"]

	allowances = []
	total_allowances = 0.0
	insurance_allowances = 0.0
	for row in active_allowances(state, employee["id"], period["toDate"]):
		type_row = next((t for t in state.get("allowanceTypes") or [] if t.get("id") == row.get("allowanceTypeId")), {})
		amount = allowance_amount(state, row, base_salary)
		if not amount:
			continue
		allowances.append({"id": row.get("id"), "name": type_row.get("name") or row.get("name") or "بدل",
		                   "amount": amount, "insuranceBased": type_row.get("isInsuranceBased") is True,
		                   "taxable": type_row.get("isTaxable") is not False})
		total_allowances += amount
		if type_row.get("isInsuranceBased") is True:
			insurance_allowances += amount

	total_allowances = round2(total_allowances)
	# [إضافة 2026-12-28] إجمالي الراتب ووعاء الأجر اليومي/الساعة والخصومات حسب طريقة الاحتساب:
	# gross (الافتراضي) = الراتب الأساسي + البدلات الفعّالة، base = الراتب الأساسي وحده.
	total_salary = round2(base_salary + total_allowances)
	wage_basis = round2(base_salary if calc_basis == "base" else total_salary)
	work_minutes = num(ps.get("workMinutesPerDay"), 480) or 480
	if ps.get("dailyWageBasis") == "working_days" and work_days > 0:
		daily_wage = wage_basis / work_days
	else:
		daily_wage = wage_basis / 30.0
	minute_rate = daily_wage / work_minutes if work_minutes else 0
	hourly_rate = daily_wage / (work_minutes / 60.0) if work_minutes else 0

	incentives_total = 0.0
	incentives_list = []
	for inc in state.get("incentives") or []:
		if inc.get("employeeId") != employee["id"] or inc.get("status") != "approved" or inc.get("paidInPayslip"):
			continue
		inc_month = num(inc.get("month")) or (int(str(inc.get("date"))[5:7]) if inc.get("date") else 0)
		inc_year = num(inc.get("year")) or (int(str(inc.get("date"))[:4]) if inc.get("date") else 0)
		if (inc_month and inc_month != num(period["month"])) or (inc_year and inc_year != num(period["year"])):
			continue
		incentives_total += num(inc.get("amount"))
		incentives_list.append(inc)
	incentives_total = round2(incentives_total)

	# [إضافة 2026-12-26] المتغيرات المالية المعتمدة لشهر الكشف (خصومات وإضافات) — السلف المرتبطة تُستقطع من تبويب السلف
	variable_additions_total = 0.0
	variable_deductions_total = 0.0
	financial_variables = []
	for var in state.get("financialVariables") or []:
		if var.get("employeeId") != employee["id"] or var.get("status") != "approved":
			continue
		if var.get("linkedAdvanceId"):
			continue
		if num(var.get("salaryMonth")) != num(period["month"]) or num(var.get("salaryYear")) != num(period["year"]):
			continue
		var_amount = num(var.get("amount"))
		if var_amount <= 0:
			continue
		var_direction = var.get("direction") or "deduction"
		if var_direction == "addition":
			variable_additions_total += var_amount
		else:
			variable_deductions_total += var_amount
		financial_variables.append({
			"id": var.get("id"), "number": var.get("number") or "", "typeName": var.get("typeName") or "",
			"direction": var_direction, "amount": round2(var_amount),
		})
	variable_additions_total = round2(variable_additions_total)
	variable_deductions_total = round2(variable_deductions_total)

	overtime_amount = 0.0
	if ps.get("overtimeEnabled") is not False and overtime_minutes > 0 and not (ps.get("overtimeRequiresApproval") and employee.get("overtimeApproved") is not True):
		overtime_amount = round2((overtime_minutes / 60.0) * hourly_rate * num(ps.get("overtimeMultiplier"), 1.5))

	items = employee.get("__items") or []
	manual_additions = sum(num(i.get("amount")) for i in items if i.get("type") == "earning")
	manual_deductions = sum(num(i.get("amount")) for i in items if i.get("type") != "earning")

	absent_portion = att.get("absentPortion")
	absent_portion = num(absent_portion) if absent_portion not in (None, "") else absent_days
	absence_deduction = round2(absent_portion * daily_wage * num(ps.get("absenceDeductionDays"), num(settings.get("absentDeductionDays"), 1)))
	unpaid_leave_deduction = round2(unpaid_leave_days * daily_wage) if ps.get("unpaidLeaveDeduction") is not False else 0
	half_day_deduction = round2(half_days * daily_wage * num(ps.get("halfDayDeductionFactor"), 0.5))
	late_deduction = late_deduction_amount(state, employee, late_minutes, daily_wage=daily_wage, ps=ps)
	early_deduction = late_deduction_amount(state, employee, early_minutes, minimum=0, daily_wage=daily_wage, ps=ps) if ps.get("earlyDeductionEnabled") is not False else 0
	missing_portion = num(att.get("missingPortion"))
	missing_punch_deduction = 0.0
	if ps.get("missingPunchDeductionEnabled") is not False and missing_portion > 0:
		# الخصم بأوزان الفترات: الجزء الناقص من اليوم (بصمة أو تأكيد) بأجر اليوم
		missing_punch_deduction = round2(missing_portion * daily_wage * num(ps.get("missingPunchDeductionFactor"), 1))

	gosi_base = num(employee.get("gosiBase")) if num(employee.get("gosiBase")) > 0 else base_salary
	if num(employee.get("gosiBase")) > 0:
		gosi_base += total_allowances if ps.get("gosiBaseIncludesAllowances") else 0
	elif ps.get("gosiBaseIncludesAllowances"):
		gosi_base += insurance_allowances + total_allowances
	cap = num(settings.get("socialInsuranceSalaryCap"), 45000)
	floor = num(settings.get("socialInsuranceSalaryFloor"), 0)
	if cap > 0:
		gosi_base = min(gosi_base, cap)
	if floor > 0:
		gosi_base = max(gosi_base, floor)
	gosi_enabled = ps.get("gosiEnabled") is not False and employee.get("insuranceEligible") is not False
	gosi_employee = round2(gosi_base * num(settings.get("gosiEmployeeRate"), 11) / 100.0) if gosi_enabled else 0
	gosi_employer = round2(gosi_base * num(settings.get("gosiEmployerRate"), 11.75) / 100.0) if gosi_enabled else 0
	tax = tax_for(state, basic_earning + total_allowances + incentives_total + variable_additions_total + overtime_amount + manual_additions, ps=ps)

	advance_deduction = 0.0
	advance_ids = []
	for adv in state.get("advances") or []:
		if adv.get("employeeId") != employee["id"] or adv.get("status") in ("closed", "paid"):
			continue
		remaining = num(adv.get("remainingAmount"), num(adv.get("totalAmount")) - num(adv.get("paidAmount")))
		if remaining <= 0:
			continue
		if adv.get("startDate") and date_only(adv["startDate"]) > period["toDate"]:
			continue
		amount = min(remaining, num(adv.get("monthlyDeduction"), num(adv.get("totalAmount"))))
		if amount > 0:
			advance_deduction += amount
			advance_ids.append({"id": adv["id"], "amount": amount})
	advance_deduction = round2(advance_deduction)

	loan_deduction = 0.0
	loan_ids = []
	for loan in state.get("loans") or []:
		if loan.get("employeeId") != employee["id"] or loan.get("status") in ("closed", "paid"):
			continue
		remaining = num(loan.get("remainingAmount"), num(loan.get("totalAmount")) - num(loan.get("paidAmount")))
		if remaining <= 0:
			continue
		requested = num(loan.get("monthlyPayment"), 0)
		amount = min(remaining, requested) if ps.get("loanRespectRemaining") is not False else requested
		if amount > 0:
			loan_deduction += amount
			loan_ids.append({"id": loan["id"], "amount": amount})
	loan_deduction = round2(loan_deduction)

	other_list = []
	other_deductions = 0.0
	for row in active_deductions(state, employee["id"], period["toDate"]):
		type_row = next((t for t in state.get("deductionTypes") or [] if t.get("id") == row.get("deductionTypeId")), {})
		# [تعديل 2026-12-28] خصومات الموظف النسبية تُحسب على وعاء الأجر حسب طريقة الاحتساب (إجمالي/أساسي)
		amount = deduction_amount(state, row, wage_basis)
		if not amount:
			continue
		other_list.append({"id": row.get("id"), "name": type_row.get("name") or row.get("name") or "خصم", "amount": amount})
		other_deductions += amount
	other_deductions = round2(other_deductions)

	gross = round2(basic_earning + total_allowances + incentives_total + variable_additions_total + overtime_amount + manual_additions)
	total_deductions = round2(absence_deduction + unpaid_leave_deduction + half_day_deduction + late_deduction + early_deduction
	                          + missing_punch_deduction
	                          + gosi_employee + tax + advance_deduction + loan_deduction + other_deductions + manual_deductions
	                          + variable_deductions_total)
	cap_percent = num(ps.get("maxDeductionPercentOfGross"), 0)
	if cap_percent > 0 and gross > 0 and total_deductions > gross * cap_percent / 100.0:
		total_deductions = round2(gross * cap_percent / 100.0)

	return {
		"employeeId": employee["id"], "employeeName": employee.get("name") or "",
		"employeeNumber": employee.get("employeeNumber") or "",
		"branchId": employee.get("branchId") or "", "departmentId": employee.get("departmentId") or "",
		"periodId": period["id"], "month": period["month"], "year": period["year"],
		"fromDate": period["fromDate"], "toDate": period["toDate"],
		"baseSalary": base_salary, "dailyWage": round2(daily_wage), "totalWorkingDays": work_days,
		# [إضافة 2026-12-28] إجمالي الراتب وطريقة الاحتساب والأجر بالساعة ووعاء الأجر
		"totalSalary": total_salary, "calculationBasis": calc_basis, "wageBasis": wage_basis,
		"workMinutesPerDay": work_minutes, "hourlyWage": round2(hourly_rate),
		"eligibleDays": eligible_days,
		"actualWorkDays": round2(att["presentDays"] + att["halfDays"] * 0.5 + att["paidLeaveDays"]),
		"presentDays": att["presentDays"], "absentDays": absent_days, "halfDays": half_days,
		"leaveDays": att["leaveDays"], "paidLeaveDays": att["paidLeaveDays"], "unpaidLeaveDays": unpaid_leave_days,
		"lateMinutes": late_minutes, "earlyMinutes": early_minutes, "overtimeMinutes": overtime_minutes,
		"missingPunchDays": att["missingPunchDays"], "basicEarning": basic_earning,
		"allowances": allowances, "totalAllowances": total_allowances,
		"incentivesTotal": incentives_total,
		"incentives": [{"id": i["id"], "type": i.get("type"), "amount": num(i.get("amount"))} for i in incentives_list],
		# [إضافة 2026-12-26] المتغيرات المالية المعتمدة المشمولة في الكشف
		"variableAdditionsTotal": variable_additions_total, "variableDeductionsTotal": variable_deductions_total,
		"financialVariables": financial_variables,
		"overtimeAmount": overtime_amount, "manualAdditions": round2(manual_additions),
		"grossSalary": gross, "gosiBase": round2(gosi_base), "gosiEmployeeShare": gosi_employee,
		"gosiEmployerShare": gosi_employer, "tax": tax, "absenceDeduction": absence_deduction,
		"absentPortion": round2(absent_portion),
		"unpaidLeaveDeduction": unpaid_leave_deduction, "halfDayDeduction": half_day_deduction,
		"lateDeduction": late_deduction, "earlyDeduction": early_deduction,
		"missingPunchDeduction": missing_punch_deduction, "missingPortion": round2(missing_portion),
		"confirmLateMinutes": round2(att.get("confirmLateMinutes")), "confirmMissingDays": att.get("confirmMissingDays") or 0,
		"advanceDeduction": advance_deduction, "advanceIds": advance_ids,
		"loanDeduction": loan_deduction, "loanIds": loan_ids,
		"otherDeductions": other_deductions, "otherDeductionsList": other_list,
		"manualDeductions": round2(manual_deductions),
		"totalDeductionsAll": total_deductions, "netSalary": round2(gross - total_deductions),
		"items": items, "status": "draft", "notes": "", "createdAt": _now(),
	}


def compute_payroll(state, period, options=None):
	options = options or {}
	process_attendance(state, {"from": period["fromDate"], "to": period["toDate"], "period": period})
	employees = [e for e in state.get("employees") or [] if employee_in_period(e, period)]
	if options.get("employeeIds"):
		employees = [e for e in employees if e["id"] in options["employeeIds"]]
	if options.get("branchId"):
		employees = [e for e in employees if e.get("branchId") == options["branchId"]]
	if options.get("departmentId"):
		employees = [e for e in employees if e.get("departmentId") == options["departmentId"]]
	existing = {p.get("employeeId"): p for p in state.get("payslips") or [] if p.get("periodId") == period["id"]}
	slips = []
	for emp in employees:
		prev = existing.get(emp["id"])
		emp_items = dict(emp)
		if prev and isinstance(prev.get("items"), list):
			emp_items["__items"] = [i for i in prev["items"] if i.get("manual") is not False]
		slip = compute_employee_payslip(state, emp_items, period)
		if prev:
			slip["id"] = prev.get("id")
			slip["status"] = prev.get("status") or "draft"
			slip["notes"] = prev.get("notes") or ""
			slip["createdAt"] = prev.get("createdAt") or slip["createdAt"]
		slips.append(slip)
	return slips


def reapply_open_payroll_settings(state):
	"""إعادة حساب كل الفترات غير المغلقة/المدفوعة بعد تغيير إعدادات النظام أو الموظف.
	الحفلات المدفوعة أو المعتمدة لا تُحذف، والفترات المغلقة لا تُعدّل.
	"""
	updated = 0
	for period in state.get("payrollPeriods") or []:
		if not isinstance(period, dict):
			continue
		if str(period.get("status") or "").lower() in ("closed", "paid"):
			continue
		if not period.get("fromDate") or not period.get("toDate"):
			continue
		slips = compute_payroll(state, period)
		for slip in slips:
			existing = next((p for p in state.get("payslips") or []
			                 if p.get("periodId") == period.get("id")
			                 and p.get("employeeId") == slip.get("employeeId")), None)
			if existing:
				if existing.get("status") == "paid":
					continue
				slip["id"] = existing.get("id")
				slip["status"] = existing.get("status") or "draft"
				slip["createdAt"] = existing.get("createdAt") or slip.get("createdAt")
				for i, p in enumerate(state.get("payslips") or []):
					if p.get("periodId") == period.get("id") and p.get("employeeId") == slip.get("employeeId"):
						state["payslips"][i] = slip
						updated += 1
						break
			else:
				slip["id"] = uid("ps_")
				slip["status"] = "draft"
				state.setdefault("payslips", []).append(slip)
				updated += 1
	return updated


def apply_payroll_deductions(state, payslips, user=None):
	for slip in payslips:
		for adv in slip.get("advanceIds") or []:
			record = next((a for a in state.get("advances") or [] if a.get("id") == adv["id"]), None)
			if not record:
				continue
			record["remainingAmount"] = round2(max(0, num(record.get("remainingAmount"), num(record.get("totalAmount"))) - adv["amount"]))
			if record["remainingAmount"] <= 0:
				record["status"] = "closed"
			state.setdefault("advancePayments", []).append({
				"id": uid("ap_"), "advanceId": adv["id"], "employeeId": slip["employeeId"],
				"amount": adv["amount"], "month": slip["month"], "year": slip["year"],
				"date": today_iso(),
				"notes": "خصم من كشف راتب %s/%s" % (slip["month"], slip["year"]),
				"payslipId": slip.get("id"), "createdAt": _now(),
			})
		for ln in slip.get("loanIds") or []:
			record = next((l for l in state.get("loans") or [] if l.get("id") == ln["id"]), None)
			if not record:
				continue
			record["remainingAmount"] = round2(max(0, num(record.get("remainingAmount"), num(record.get("totalAmount"))) - ln["amount"]))
			record["paidPayments"] = num(record.get("paidPayments")) + 1
			if record["remainingAmount"] <= 0:
				record["status"] = "closed"
			state.setdefault("loanPayments", []).append({
				"id": uid("lp_"), "loanId": ln["id"], "employeeId": slip["employeeId"],
				"amount": ln["amount"], "dueDate": today_iso(), "paidDate": today_iso(),
				"month": slip["month"], "year": slip["year"], "status": "paid",
				"notes": "خصم من كشف راتب %s/%s" % (slip["month"], slip["year"]),
				"payslipId": slip.get("id"), "createdAt": _now(),
			})
		for inc_ref in slip.get("incentives") or []:
			inc = next((i for i in state.get("incentives") or [] if i.get("id") == inc_ref.get("id")), None)
			if inc:
				inc["paidInPayslip"] = True
				inc["payslipId"] = slip.get("id")
		# [إضافة 2026-12-26] قفل المتغيرات المالية التي انحسبت في هذا الكشف
		for var_ref in slip.get("financialVariables") or []:
			var = next((v for v in state.get("financialVariables") or [] if v.get("id") == var_ref.get("id")), None)
			if var and var.get("status") == "approved":
				var["status"] = "calculated"
				var["statusLabel"] = "انحسب في الراتب"
				var["calculatedAt"] = _now()
				var["payslipId"] = slip.get("id") or ""
				var["locked"] = True
	return {"ok": True}


def eos_settlement(state, employee_id, end_date):
	emp = find_employee(state, employee_id)
	if not emp:
		raise ValueError("الموظف غير موجود")
	start = date_only(emp.get("joinDate") or emp.get("contractStartDate") or end_date)
	end = date_only(end_date) or today_iso()
	if not start or start > end:
		raise ValueError("تاريخ بداية الخدمة غير صحيح")
	total_days = days_between(start, end)
	years = total_days / 365.25
	# [تعديل 2026-12-28] وعاء مكافأة نهاية الخدمة وفق طريقة احتساب الموظف وإعدادات الرواتب الفعّالة
	ps = employee_payroll_settings(state, emp)
	wage = employee_wage_basis(state, emp, end)
	if str(ps.get("eosBasis") or "").lower() in ("basic_salary", "basic", "base"):
		wage = round2(num(emp.get("baseSalary")))
	first_five = min(years, 5)
	after_five = max(0, years - 5)
	gratuity = round2((first_five * 0.5 * wage) + (after_five * wage))
	annual_types = [t for t in (state.get("leaveTypes") or [])
	                if str(t.get("leaveCategory") or "") == "annual" or "سنوي" in str(t.get("name") or "")]
	annual_root_ids = {t.get("id") for t in annual_types if t.get("parentLeaveTypeId") in (None, "")}
	unused_leave = sum(max(0, num(b.get("balance"))) for b in state.get("leaveBalances") or []
	                   if b.get("employeeId") == employee_id and num(b.get("year")) == leave_year(end)
	                   and (b.get("leaveTypeId") in annual_root_ids or (not annual_root_ids)))
	unused_leave_hours = 0.0
	for b in state.get("leaveBalances") or []:
		if b.get("employeeId") != employee_id or num(b.get("year")) != leave_year(end):
			continue
		if b.get("leaveTypeId") not in annual_root_ids:
			continue
		hours_per_day = leave_type_hours_per_day(state, emp, root_leave_type(state,
				 next((t for t in annual_types if t.get("id") == b.get("leaveTypeId")), {})))
		unused_leave_hours += max(0, num(b.get("balanceHours"), num(b.get("balance")) * hours_per_day))
	work_hours = employee_work_hours(state, emp)
	daily_wage = wage / 30.0
	leave_pay = round2((unused_leave_hours / work_hours) * daily_wage) if work_hours else round2(unused_leave * daily_wage)
	return {
		"employeeId": employee_id, "employeeName": emp.get("name"), "startDate": start, "endDate": end,
		"serviceYears": round2(years), "totalDays": total_days, "lastSalary": wage,
		"baseSalary": round2(num(emp.get("baseSalary"))),
		"totalSalary": employee_total_salary(state, emp, end),
		"calculationBasis": employee_calculation_basis(emp),
		"gratuity": gratuity, "unusedLeaveDays": round2(unused_leave),
		"unusedLeaveHours": round2(unused_leave_hours), "leavePay": leave_pay,
		"total": round2(gratuity + leave_pay),
		"breakdown": {"firstFiveYears": round2(first_five * 0.5 * wage), "afterFiveYears": round2(after_five * wage)},
	}


# ───────────────────────── سجل التدقيق والإشعارات ─────────────────────────
def add_audit(state, entry):
	state.setdefault("auditLog", []).append({
		"id": uid("au_"), "at": _now(),
		"userId": entry.get("userId") or "", "userName": entry.get("userName") or "النظام",
		"action": entry.get("action") or "", "module": entry.get("module") or "",
		"collection": entry.get("collection") or "", "recordId": entry.get("recordId") or "",
		"details": entry.get("details") or "", "ip": entry.get("ip") or "",
	})
	if len(state["auditLog"]) > 20000:
		state["auditLog"] = state["auditLog"][-15000:]


def notify(state, payload):
	state.setdefault("notifications", [])
	key = payload.get("key") or ""
	if key:
		for existing in state["notifications"]:
			if existing.get("key") == key and not existing.get("dismissed"):
				return existing
	rec = {"id": uid("nt_"), "createdAt": _now(), "read": False, "dismissed": False, "severity": "info", **payload, "key": key}
	state["notifications"].append(rec)
	if len(state["notifications"]) > 3000:
		state["notifications"] = state["notifications"][-2000:]
	return rec


def _diff_days(a, b):
	try:
		from datetime import date as _date

		return (datetime.strptime(date_only(a), "%Y-%m-%d").date() - datetime.strptime(date_only(b), "%Y-%m-%d").date()).days
	except Exception:
		return 0


def _employee_name(state, emp_id):
	emp = next((e for e in state.get("employees") or [] if e.get("id") == emp_id), None)
	return emp.get("name") if emp else "موظف"


def scan_notifications(state, user=None):
	settings = state.get("settings") or {}
	cfg = settings.get("notifications") or {}
	if cfg.get("enabled") is False:
		return {"created": 0}
	today = today_iso()
	started = datetime.utcnow()

	if cfg.get("pendingLeaveDays"):
		for req in state.get("leaveRequests") or []:
			if req.get("status") != "pending":
				continue
			days = _diff_days(today, date_only(req.get("createdAt") or today))
			if days >= num(cfg.get("pendingLeaveDays"), 2):
				notify(state, {
					"key": "leave-pending:%s" % req.get("id"), "type": "leave_pending", "severity": "warning",
					"title": "طلب إجازة بانتظار الاعتماد",
					"message": "طلب %s من %s إلى %s معلق منذ %s يوم" % (_employee_name(state, req.get("employeeId")), req.get("fromDate"), req.get("toDate"), days),
					"link": "#/leaves", "employeeId": req.get("employeeId"),
				})

	if cfg.get("missingPunch") is not False:
		for day in state.get("attendanceDaily") or []:
			if day.get("status") != "missing_punch":
				continue
			if day.get("date", "") < add_days(today, -2) or day.get("date", "") > today:
				continue
			if state_confirm_mode(state, day.get("empId")) == "none":
				continue
			notify(state, {
				"key": "missing-punch:%s:%s" % (day.get("empId"), day.get("date")),
				"type": "missing_punch", "severity": "warning", "title": "بصمة انصراف ناقصة",
				"message": "%s — %s بدون بصمة انصراف" % (day.get("employeeName") or _employee_name(state, day.get("empId")), day.get("date")),
				"link": "#/attendance", "employeeId": day.get("empId"), "date": day.get("date"),
			})
		for day in state.get("attendanceDaily") or []:
			if day.get("date") != add_days(today, -1) or day.get("status") != "absent":
				continue
			if state_confirm_mode(state, day.get("empId")) == "none":
				continue
			notify(state, {
				"key": "absent:%s:%s" % (day.get("empId"), day.get("date")),
				"type": "absence", "severity": "danger", "title": "غياب بدون إجازة",
				"message": "%s تغيَّب يوم %s دون تسجيل إجازة" % (day.get("employeeName") or _employee_name(state, day.get("empId")), day.get("date")),
				"link": "#/attendance", "employeeId": day.get("empId"), "date": day.get("date"),
			})

	horizon = num(cfg.get("contractExpiryDays"), 60)
	for contract in state.get("contracts") or []:
		if not contract.get("endDate") or contract.get("status") == "terminated":
			continue
		left = _diff_days(date_only(contract["endDate"]), today)
		if 0 <= left <= horizon:
			notify(state, {
				"key": "contract-expiry:%s:%s" % (contract.get("id"), contract.get("endDate")),
				"type": "contract_expiry", "severity": "danger" if left <= 14 else "warning",
				"title": "عقد على وشك الانتهاء",
				"message": "عقد %s ينتهي %s (%s يوم)" % (_employee_name(state, contract.get("employeeId")), contract["endDate"], left),
				"link": "#/employees", "employeeId": contract.get("employeeId"),
			})

	doc_horizon = num(cfg.get("documentExpiryDays"), 60)
	for doc in state.get("employeeDocuments") or []:
		if not doc.get("expiryDate"):
			continue
		left = _diff_days(date_only(doc["expiryDate"]), today)
		if 0 <= left <= doc_horizon:
			notify(state, {
				"key": "doc-expiry:%s:%s" % (doc.get("id"), doc.get("expiryDate")),
				"type": "document_expiry", "severity": "danger" if left <= 14 else "warning",
				"title": "مستند على وشك الانتهاء",
				"message": "%s — %s ينتهي %s" % (doc.get("name") or "مستند", _employee_name(state, doc.get("employeeId")), doc["expiryDate"]),
				"link": "#/employees", "employeeId": doc.get("employeeId"),
			})

	for emp in state.get("employees") or []:
		exp = emp.get("idExpiryDate") or emp.get("iqamaExpiryDate")
		if not exp:
			continue
		left = _diff_days(date_only(exp), today)
		if 0 <= left <= doc_horizon:
			notify(state, {
				"key": "id-expiry:%s:%s" % (emp.get("id"), exp),
				"type": "id_expiry", "severity": "danger" if left <= 14 else "warning",
				"title": "انتهاء الهوية/الإقامة",
				"message": "%s — تنتهي في %s (%s يوم)" % (emp.get("name"), exp, left),
				"link": "#/employees", "employeeId": emp.get("id"),
			})

	if cfg.get("lowLeaveBalanceDays"):
		for bal in state.get("leaveBalances") or []:
			leave_type = next((t for t in state.get("leaveTypes") or [] if t.get("id") == bal.get("leaveTypeId")), None)
			if not leave_type or not leave_type.get("isPaid"):
				continue
			if 0 <= num(bal.get("balance")) <= num(cfg.get("lowLeaveBalanceDays"), 3):
				notify(state, {
					"key": "low-balance:%s:%s:%s" % (bal.get("employeeId"), bal.get("leaveTypeId"), bal.get("year")),
					"type": "low_leave_balance", "severity": "info", "title": "رصيد إجازات منخفض",
					"message": "رصيد %s من %s أصبح %s يوم" % (_employee_name(state, bal.get("employeeId")), leave_type.get("name"), round2(bal.get("balance"))),
					"link": "#/leaves", "employeeId": bal.get("employeeId"),
				})

	if cfg.get("deviceOfflineHours"):
		for device in state.get("fingerprintDevices") or []:
			if not device.get("lastSeen"):
				continue
			try:
				seen = datetime.strptime(device["lastSeen"][:19], "%Y-%m-%dT%H:%M:%S")
				hours = (datetime.utcnow() - seen).total_seconds() / 3600.0
			except Exception:
				hours = 0
			if hours >= num(cfg.get("deviceOfflineHours"), 24):
				notify(state, {
					"key": "device-offline:%s:%s" % (device.get("id"), today[:13]),
					"type": "device_offline", "severity": "danger", "title": "جهاز بصمة غير متصل",
					"message": "%s في %s آخر اتصال قبل %s ساعة" % (device.get("name") or device.get("deviceIp"), device.get("branchName") or "", round(hours)),
					"link": "#/attendance",
				})

	now = datetime.now()
	prev_month = (now.month - 2) % 12 + 1
	prev_year = now.year if now.month > 1 else now.year - 1
	if not any(num(p.get("month")) == prev_month and num(p.get("year")) == prev_year for p in state.get("payrollPeriods") or []):
		notify(state, {
			"key": "payroll-due:%s-%s" % (prev_year, prev_month), "type": "payroll_due", "severity": "info",
			"title": "مسير رواتب الشهر السابق غير منشأ",
			"message": "لم يتم إنشاء فترة رواتب لشهر %s/%s" % (prev_month, prev_year), "link": "#/payroll",
		})

	for emp in state.get("employees") or []:
		late = [d for d in state.get("attendanceDaily") or []
		        if d.get("empId") == emp.get("id") and d.get("date", "") >= add_days(today, -30) and num(d.get("lateMinutes")) > 0]
		if len(late) >= 5:
			notify(state, {
				"key": "repeat-late:%s:%s" % (emp.get("id"), today[:7]), "type": "repeat_late", "severity": "warning",
				"title": "تأخير متكرر",
				"message": "%s تأخر %s مرة خلال 30 يومًا (%s دقيقة)" % (emp.get("name"), len(late), sum(num(d.get("lateMinutes")) for d in late)),
				"link": "#/attendance", "employeeId": emp.get("id"),
			})

	created = len([n for n in state.get("notifications") or [] if n.get("createdAt", "") >= started.strftime("%Y-%m-%dT%H:%M:%S")])
	return {"created": created}
