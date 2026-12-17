# -*- coding: utf-8 -*-
"""سحب بصمات أجهزة ZKTeco مباشرة من السيرفر — بدون تطبيق وسيط.

إضافة 2026-12-14: يتصل السيرفر بالجهاز (IP محلي، أو IP ثابت/تمرير منفذ،
أو عنوان VPN) ويقرأ البصمات ويرفعها. الطريقة القديمة (تطبيق الوسيط الذي
يدفع إلى /api/fingerprint/punches) لم تتغير.

المتطلب: مكتبة pyzk في بيئة الفرابي (bench pip install pyzk).
"""
from __future__ import annotations

import threading
from datetime import datetime, timedelta
from struct import pack, unpack

try:
	from zk import ZK
	from zk import const
except Exception:  # غياب المكتبة لا يعطّل طريقة الوسيط
	ZK = None
	const = None

from . import engine
from .utils import date_only, num, uid

DEFAULT_PORT = 4370
DEFAULT_TIMEOUT = 8
# أوامر قراءة ذاكرة الجهاز في بروتوكول ZKTeco (أرقام المكتبة)
CMD_PREPARE_BUFFER = 1503
CMD_READ_BUFFER = 1504


def is_direct(device):
	"""الجهاز يقرأه السيرفر مباشرة (direct) أم يدفع عبر الوسيط (push)؟"""
	return str((device or {}).get("syncMode") or "push").lower() == "direct"


def device_host(device):
	"""العنوان الفعلي: عنوان VPN/الثابت إن وُجد، وإلا IP المحلي."""
	return str(device.get("remoteHost") or device.get("deviceIp") or "").strip()


def device_port(device):
	return int(num(device.get("remotePort")) or num(device.get("devicePort")) or DEFAULT_PORT)


def describe_error(device, error):
	return ("تعذر الاتصال بالجهاز %s:%s — %s. تأكد أن الجهاز يعمل وأن السيرفر يصل إليه "
	        "(شبكة محلية أو VPN أو تمرير المنفذ)." % (device_host(device), device_port(device), error))


def _connect(device):
	if ZK is None:
		raise RuntimeError("مكتبة pyzk غير مثبتة — نفّذ: bench pip install pyzk")
	if not device_host(device):
		raise RuntimeError("لم يُحدَّد عنوان IP أو عنوان VPN للجهاز")
	password = str(device.get("devicePassword") or "").strip()
	zk = ZK(device_host(device), port=device_port(device),
	        timeout=int(num(device.get("timeoutSeconds")) or DEFAULT_TIMEOUT),
	        password=int(password) if password.isdigit() else 0,
	        force_udp=str(device.get("transport") or "udp").lower() != "tcp",
	        ommit_ping=True)
	return zk.connect()


def probe(device):
	"""اختبار اتصال: الرقم التسلسلي والإصدار وعدد المستخدمين."""
	conn = _connect(device)
	try:
		serial = str(conn.get_serialnumber() or "")
		users = len(conn.get_users() or [])
		info = {"connected": True, "serial": serial, "firmware": str(conn.get_firmware_version() or ""),
		        "employeeCount": users,
		        "message": "متصل بالجهاز %s (تسلسلي %s) — مستخدمون: %s" % (device_host(device), serial or "—", users)}
		return info
	finally:
		conn.disconnect()


def _punch_minute(value):
	"""الدقيقة من نص وقت مثل 2026-12-14 08:03:00."""
	text = str(value or "").replace("T", " ")
	part = text.split(" ")[-1][:5]
	if len(part) < 5 or ":" not in part:
		return None
	try:
		return int(part[:2]) * 60 + int(part[3:5])
	except Exception:
		return None


def import_punches(state, punches, branch_id, device_id):
	"""يدخل البصمات في سجلات الحضور ويمنع التكرار — نفس قواعد الوسيط."""
	emp_by_key = {}
	for emp in state.get("employees") or []:
		for key in (emp.get("id"), emp.get("employeeNumber"), emp.get("username"),
		            emp.get("fingerprintId"), emp.get("nationalId")):
			key = str(key or "").strip()
			if key and key not in emp_by_key:
				emp_by_key[key] = emp

	existing = set()
	mobile = {}
	for rec in state.get("attendanceRecords") or []:
		emp_id = rec.get("empId") or rec.get("employeeId")
		day = date_only(rec.get("date"))
		if not emp_id or not day:
			continue
		for field in ("punchTime", "checkIn", "checkOut"):
			if rec.get(field):
				existing.add("%s|%s|%s" % (emp_id, day, str(rec[field])[:5]))
		if rec.get("source") == "mobile":
			minute = _punch_minute(rec.get("punchTime") or rec.get("checkIn") or rec.get("checkOut"))
			if minute is not None:
				mobile.setdefault((emp_id, day), []).append(minute)

	records = state.setdefault("attendanceRecords", [])
	added = skipped = 0
	unknown = []
	dates = set()
	for punch in punches:
		number = str(punch.get("employeeNumber") or "").strip()
		emp = emp_by_key.get(number) if number else None
		if not emp:
			if number:
				unknown.append(number)
			skipped += 1
			continue
		raw = str(punch.get("time") or "").replace("T", " ")
		parts = raw.split(" ")
		day = date_only(raw)
		time_text = parts[1][:5] if len(parts) > 1 else ""
		if not day or ":" not in time_text:
			skipped += 1
			continue
		key = "%s|%s|%s" % (emp["id"], day, time_text)
		if key in existing:
			skipped += 1
			continue
		minute = _punch_minute(time_text)
		if minute is not None and any(abs(minute - m) <= 10 for m in mobile.get((emp["id"], day), ())):
			skipped += 1
			continue
		punch_type = punch.get("punchType")
		records.append({
			"id": uid("att_"), "empId": emp["id"], "employeeId": emp["id"],
			"employeeName": emp.get("name") or "", "employeeNumber": emp.get("employeeNumber") or "",
			"date": day, "punchTime": time_text, "punchType": "" if punch_type is None else punch_type,
			"checkIn": None if punch_type == 1 else time_text, "checkOut": time_text if punch_type == 1 else None,
			"branchId": branch_id or emp.get("branchId") or "", "deviceId": device_id,
			"source": "fingerprint", "createdAt": engine._now(),
		})
		existing.add(key)
		dates.add(day)
		added += 1
	if dates:
		engine.process_attendance(state, {"from": min(dates), "to": max(dates)})
	return {"added": added, "skipped": skipped, "unknown": unknown[:5], "dates": sorted(dates)}


def _range(device, since, until):
	"""الفترة المطلوبة. الافتراضي: من آخر سحب (أو 30 يومًا) إلى اليوم."""
	since = date_only(since) or date_only(str(device.get("lastPullAt") or "")[:10])
	if not since:
		since = (datetime.now() - timedelta(days=30)).strftime("%Y-%m-%d")
	until = date_only(until) or datetime.now().strftime("%Y-%m-%d")
	if since > until:
		since, until = until, since
	start = datetime.strptime(since, "%Y-%m-%d")
	end = datetime.strptime(until, "%Y-%m-%d").replace(hour=23, minute=59, second=59)
	return since, until, start, end


def _emp_keys(emp):
	return {str(emp.get(key) or "").strip()
	        for key in ("id", "employeeNumber", "fingerprintId", "username", "nationalId")}


def find_employee(state, ref):
	"""يجد الموظف بمعرّفه أو رقم بصمته أو رقمه الوظيفي أو جزء من اسمه."""
	ref = str(ref or "").strip()
	if not ref:
		return None
	for emp in state.get("employees") or []:
		if ref in _emp_keys(emp):
			return emp
	lower = ref.lower()
	for emp in state.get("employees") or []:
		if lower in str(emp.get("name") or "").lower():
			return emp
	return None


# ── إضافة 2026-12-14 (تحسين): قراءة الجديد فقط بدل السجل كامل كل دقيقة ──
def _saved_count(device):
	"""عدد سجلات الجهاز في آخر قراءة ناجحة — أساس قراءة الجديد فقط."""
	return int(num(device.get("lastRecordCount")) or 0)


def _scan(conn, start, end, emp):
	"""قراءة كاملة لسجل الجهاز — للاستيراد الأول أو بعد تفريغ ذاكرة الجهاز."""
	punches = []
	for rec in conn.get_attendance() or []:
		stamp = getattr(rec, "timestamp", None)
		if not isinstance(stamp, datetime) or not start <= stamp <= end:
			continue
		number = str(getattr(rec, "user_id", "") or "").strip()
		if emp is not None and number not in _emp_keys(emp):
			continue
		punches.append({"employeeNumber": number, "time": stamp.strftime("%Y-%m-%d %H:%M:%S"),
		                "punchType": getattr(rec, "status", None)})
	return punches


# قفل لكل جهاز: يمنع اتصالين من نفس العملية إلى جهاز واحد في وقت واحد
_LOCKS = {}
_LOCKS_GUARD = threading.Lock()


def _device_lock(device_id):
	with _LOCKS_GUARD:
		return _LOCKS.setdefault(str(device_id or "device"), threading.Lock())


def _anchor(device):
	"""حد أدنى لوقت البصمات الجديدة: آخر بصمة معروفة ناقص يوم."""
	text = str(device.get("lastPunchAt") or device.get("lastPullAt") or "")[:19].replace("T", " ")
	try:
		return datetime.strptime(text, "%Y-%m-%d %H:%M:%S") - timedelta(days=1)
	except Exception:
		return None


def _parse_records(data, record_size, decode):
	"""يحوّل بايتات سجلات الحضور إلى (رقم الموظف، الوقت، نوع البصمة)."""
	rows = []
	for pos in range(0, len(data) - record_size + 1, record_size):
		part = data[pos:pos + record_size]
		if record_size == 16:
			number, stamp, _status, punch, _a, _b = unpack("<I4sBB2sI", part)
			number = str(number)
		else:
			_uid, number, _status, stamp, punch, _c = unpack("<H24sB4sB8s", part)
			number = number.split(b"\x00")[0].decode("utf-8", "ignore")
		rows.append({"employeeNumber": number.strip(),
		             "time": decode(stamp).strftime("%Y-%m-%d %H:%M:%S"), "punchType": punch})
	return rows


def _sane(rows, anchor):
	"""يتأكد أن السجلات المقروءة تواريخ حقيقية مرتبة وأحدث من آخر بصمة."""
	if not rows:
		return False
	try:
		stamps = [datetime.strptime(row["time"], "%Y-%m-%d %H:%M:%S") for row in rows]
	except Exception:
		return False
	if any(stamp.year < 2000 or stamp.year > 2100 for stamp in stamps):
		return False
	if any(first > second for first, second in zip(stamps, stamps[1:])):
		return False
	# بدون وقت مرجعي لا نثق بالقراءة الجزئية: القراءة الكاملة أأمن
	return anchor is not None and stamps[-1] >= anchor


def _tail(conn, known, anchor):
	"""يقرأ البصمات المضافة بعد آخر قراءة فقط — بدل سجل الجهاز كامل.

	يعتمد على عدّاد السجلات في الجهاز: لا جديد = لا قراءة إطلاقًا، وجديد =
	قراءة آخر السجلات فقط. أي شك في الطراز أو البيانات يعيد None، فيعود
	المتصل للقراءة الكاملة. لا يعتمد على نجاح الطريقة أبدًا.
	"""
	if not known:
		return None
	try:
		send = getattr(conn, "_ZK__send_command")
		read_chunk = getattr(conn, "_ZK__read_chunk")
		decode = getattr(conn, "_ZK__decode_time")
	except AttributeError:  # نسخة مكتبة مختلفة: القراءة الكاملة
		return None
	try:
		conn.read_sizes()
		total = int(num(getattr(conn, "records", 0)) or 0)
		fresh = total - known
		if not total or fresh < 0:
			return None          # جهاز فارغ أو أُفرغت ذاكرته
		if fresh == 0:
			return [], total     # لا جديد — لا يُحمّل سجل الجهاز إطلاقًا
		if fresh > 1000:
			return None          # زيادة غير معتادة: القراءة الكاملة أضمن
		resp = send(CMD_PREPARE_BUFFER, pack("<bhii", 1, const.CMD_ATTLOG_RRQ, 0, 0), 1024)
		if not resp.get("status") or resp.get("code") == const.CMD_DATA:
			return None
		size = unpack("I", getattr(conn, "_ZK__data")[1:5])[0]
		record_size = size // total
		if record_size not in (16, 40) or record_size * total != size:
			return None          # طراز بسجل 8 بايت أو عدّاد غير مطابق
		# بعض الطرز ترجع 4 بايتات طول في أول الذاكرة وبعضها لا: نفحصها ونضبط البداية
		head = read_chunk(0, 4) or b""
		base = 4 if len(head) == 4 and unpack("<I", head)[0] == size else 0
		need = fresh * record_size
		data = b""
		while len(data) < need:
			chunk = read_chunk(base + known * record_size + len(data), min(16384, need - len(data)))
			if not chunk:
				return None
			data += chunk
		rows = _parse_records(data[:need], record_size, decode)
		return (rows, total) if _sane(rows, anchor) else None
	except Exception:
		return None
	finally:
		try:
			conn.free_data()
		except Exception:
			pass


def pull_running(device):
	"""هل يوجد سحب خلفي يعمل الآن؟ تُهمل العلامة الأقدم من 30 دقيقة."""
	if not device.get("pullRunning"):
		return False
	started = str(device.get("pullStartedAt") or "")[:19].replace("T", " ")
	try:
		age = (datetime.utcnow() - datetime.strptime(started, "%Y-%m-%d %H:%M:%S")).total_seconds()
	except Exception:
		return False
	return -60 <= age <= 30 * 60


def read(state, device, since=None, until=None, employee=None, incremental=False):
	"""يقرأ البصمات من الجهاز فقط — بلا أي تعديل على بيانات النظام (قد يطول).

	incremental: يقرأ البصمات الجديدة فقط (المزامنة الفورية والمجدولة).
	"""
	start_day, end_day, start, end = _range(device, since, until)
	emp = find_employee(state, employee) if employee else None
	if employee and not emp:
		raise RuntimeError("لم أجد الموظف المطلوب: %s" % employee)
	anchor = _anchor(device)
	with _device_lock(device.get("id")):
		try:
			conn = _connect(device)
		except Exception as error:
			raise RuntimeError(describe_error(device, error))
		try:
			tail = None
			if incremental and not since and not until and not employee:
				tail = _tail(conn, _saved_count(device), anchor)
			if tail is not None:
				punches, total = tail
			else:
				punches = _scan(conn, start, end, emp)
				total = int(num(getattr(conn, "records", 0)) or 0)
		finally:
			conn.disconnect()
	if emp is not None:
		keys = _emp_keys(emp)
		punches = [p for p in punches if p["employeeNumber"] in keys]
	# لا تُصفّى البصمات الجديدة بالفترة: هي أحدث من آخر قراءة بطبيعتها،
	# وقد يكون ساعة الجهاز مختلفة قليلًا. القراءة الكاملة تُصفّى داخل _scan.
	return {"punches": punches, "total": total, "fromDate": start_day, "toDate": end_day,
	        "employee": (emp.get("name") or "") if emp else "كل الموظفين"}


def apply(state, device, data):
	"""يدخل البصمات المقروءة في السجلات ويحدّث حالة الجهاز — بلا تكرار."""
	punches = data.get("punches") or []
	result = import_punches(state, punches, device.get("branchId") or "", device.get("id") or "")
	device.update({"status": "online", "lastSeen": engine._now(), "lastSyncAt": engine._now(),
	               "lastPullAt": engine._now(), "lastPullStatus": "ok",
	               "lastPullCount": result["added"],
	               "lastRecordCount": int(num(data.get("total"))) if data.get("total") is not None else _saved_count(device)})
	stamps = [punch["time"] for punch in punches if punch.get("time")]
	if stamps:
		device["lastPunchAt"] = max(stamps).replace(" ", "T")
	device["totalRecords"] = num(device.get("totalRecords")) + result["added"]
	result.update({"total": len(punches), "fromDate": data["fromDate"], "toDate": data["toDate"],
	               "employee": data.get("employee") or "كل الموظفين"})
	if result["added"]:
		result["message"] = "فُحصت %s بصمة وأُضيف %s جديدة (%s ← %s)" % (len(punches), result["added"],
		                                                          data["fromDate"], data["toDate"])
	else:
		result["message"] = "لا بصمات جديدة — فُحصت %s بصمة (%s ← %s)" % (len(punches), data["fromDate"], data["toDate"])
	if result["unknown"]:
		result["message"] += " | أرقام غير مربوطة بموظف: %s" % "، ".join(result["unknown"])
	device["lastPullMessage"] = result["message"]
	return result


def pull(state, device, since=None, until=None, employee=None, incremental=False):
	"""قراءة ورفع معًا — للمهام المجدولة والسحب السريع.

	بدون since/until/employee مع incremental: البصمات الجديدة فقط.
	"""
	try:
		data = read(state, device, since, until, employee, incremental=incremental)
	except Exception as error:
		device.update({"status": "offline", "lastPullAt": engine._now(),
		               "lastPullStatus": "error", "lastPullMessage": str(error)})
		raise
	return apply(state, device, data)
