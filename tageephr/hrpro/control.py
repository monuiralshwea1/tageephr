# -*- coding: utf-8 -*-
"""[إضافة 2026-12-26] نوافذ المخالفات والمتغيرات المالية والتعميمات وتطوير الحوافز والمكافآت.

كلها تعمل كتبويبات داخل مديول «المستحقات والخصومات» (compensation):
- المخالفات: عقاب رسمي مرتبط برقم ملاحظة/تعميم/مادة لائحة، بدرجات قابلة للإدارة.
- المتغيرات المالية: خصومات وإضافات مرتبطة برقم مخالفة أو ملاحظة، تنعكس على الراتب.
- التعميمات: تعميمات إدارية ومالية بترقيم مستقل، مع تتبع قراءة/توقيع الموظفين.
- الحوافز والمكافآت: أنواع جاهزة (شامل حافز خاص سري) واعتماد ورفض وإلغاء.

الالتزامات: لا حذف نهائي (الإلغاء أرشيف مقفل مع سبب)، أرقام ذرية عبر جدول
تسلسل في قاعدة البيانات، سجلات تدقيق غير قابلة للتعديل، ورسائل SMS تُسجل
كغير مرسلة لأن البوابة قيد التطوير واسم المرسل TShahathiEx.
"""
from __future__ import annotations

import contextlib
import json
import os
import re
from calendar import monthrange
from datetime import datetime, timedelta

import frappe

from . import engine, store
from .defaults import (DEFAULT_CIRCULAR_TYPES, DEFAULT_CONTROL_SETTINGS, DEFAULT_INCENTIVE_TYPES,
                       DEFAULT_VARIABLE_TYPES, DEFAULT_VIOLATION_DEGREES)
from .utils import add_days, date_only, num, round2, today_iso, uid

KINDS = {
	"violations": {"module": "violations", "collection": "violations", "types": "violationDegrees",
	               "label": "المخالفة", "logPrefix": "vio_"},
	"variables": {"module": "variables", "collection": "financialVariables", "types": "variableTypes",
	              "label": "المتغير المالي", "logPrefix": "var_"},
	"circulars": {"module": "circulars", "collection": "circulars", "types": "circularTypes",
	              "label": "التعميم", "logPrefix": "cir_"},
	"incentives": {"module": "compensation", "scope": "incentives", "collection": "incentives",
	               "types": "incentiveTypes", "label": "الحافز / المكافأة", "logPrefix": "inc_"},
}

VIOLATION_STATUSES = [
	{"value": "pending_signature", "label": "بانتظار التوقيع"},
	{"value": "active", "label": "سارية"},
	{"value": "signed_archived", "label": "موقعة ومؤرشفة"},
	{"value": "refused_signature", "label": "رفض التوقيع"},
	{"value": "cancelled", "label": "ملغاة"},
]
VARIABLE_STATUSES = [
	{"value": "pending", "label": "بانتظار الاعتماد"},
	{"value": "approved", "label": "معتمد"},
	{"value": "calculated", "label": "انحسب في الراتب"},
	{"value": "cancelled", "label": "ملغي"},
]
CIRCULAR_STATUSES = [
	{"value": "active", "label": "جديد ساري الآن"},
	{"value": "pending_signature", "label": "بانتظار التوقيع"},
	{"value": "archived", "label": "مأرشف"},
	{"value": "cancelled", "label": "قديم ملغي"},
]
INCENTIVE_STATUSES = [
	{"value": "pending", "label": "بانتظار الاعتماد"},
	{"value": "approved", "label": "معتمد"},
	{"value": "rejected", "label": "مرفوض"},
	{"value": "cancelled", "label": "ملغي"},
]
STATUS_MAPS = {
	"violations": {s["value"]: s["label"] for s in VIOLATION_STATUSES},
	"variables": {s["value"]: s["label"] for s in VARIABLE_STATUSES},
	"circulars": {s["value"]: s["label"] for s in CIRCULAR_STATUSES},
	"incentives": {s["value"]: s["label"] for s in INCENTIVE_STATUSES},
}
SIGNATURE_LABELS = {"pending": "بانتظار التوقيع", "signed": "موقّع", "refused": "رافض التوقيع"}
AUDIENCE_LABELS = {
	"all_branches": "كل الفروع",
	"branch": "فرع معين",
	"fund": "الصندوق",
	"transfers": "الحوالات",
	"employee": "موظف معين",
}
CURRENCIES = ["ر.ي", "ر.س", "$"]
CANCEL_REASONS = [
	{"code": "wrong_employee", "label": "اسم الموظف الخطأ"},
	{"code": "wrong_amount", "label": "المبلغ الخطأ"},
	{"code": "wrong_type", "label": "نوع السجل الخطأ"},
	{"code": "duplicate_entry", "label": "تكرار الإدخال"},
	{"code": "wrong_date", "label": "التاريخ الخطأ"},
	{"code": "wrong_details", "label": "التفاصيل الخطأ"},
	{"code": "admin_decision", "label": "قرار إداري"},
	{"code": "other", "label": "سبب آخر"},
]
EVIDENCE_TYPES = [
	{"key": "pdf", "label": "ورقة PDF", "icon": "📄"},
	{"key": "image", "label": "صورة", "icon": "📷"},
	{"key": "audio", "label": "تسجيل صوتي", "icon": "🎤"},
	{"key": "transcript", "label": "تفريغ نصي", "icon": "📝"},
	{"key": "video", "label": "فيديو", "icon": "🎥"},
	{"key": "link", "label": "رابط", "icon": "🔗"},
	{"key": "none", "label": "بدون دليل", "icon": "🚫"},
]
GATEWAY_LABEL = "بوابة SMS والوتس قيد التطوير — غير متصلة حاليًا"
MESSAGE_STATUS_LABELS = {"not_configured": "لم تُرسل — البوابة غير متصلة (قيد التطوير)"}

_CONTROL_SUBDIR = ("private", "files", "tageephr", "control")
_LOCK = "tageephr_notes_lock"
_SEQ_TABLE = "tabTageephr Control Sequence"
IMAGE_EXTS = {"png", "jpg", "jpeg", "webp", "gif", "bmp"}
AUDIO_EXTS = {"mp3", "wav", "ogg", "m4a", "webm", "opus", "aac", "amr"}
PDF_EXTS = {"pdf"}
VIDEO_REJECT_EXTS = {"mp4", "mov", "avi", "mkv", "m4v", "wmv", "flv", "mpg", "mpeg", "3gp"}
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_AUDIO_BYTES = 25 * 1024 * 1024
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_ATTACHMENTS = 20
MAX_TEXT = 20000


class ControlError(Exception):
	def __init__(self, message, status=400):
		super().__init__(message)
		self.message = message
		self.status = status


# ───────────────────────── أدوات عامة ─────────────────────────
def _now():
	return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _local_time():
	return datetime.now().strftime("%H:%M")


def _kind(kind):
	key = str(kind or "").strip()
	if key not in KINDS:
		raise ControlError("النافذة المطلوبة غير صحيحة", 404)
	return key


def _spec(kind):
	return KINDS[_kind(kind)]


def _can(kind, user, action):
	from .api import has_permission
	# [تعديل 2026-12-27] تبويب الحوافز له نطاق صلاحية مستقل compensation.incentives
	spec = _spec(kind)
	return has_permission(user, spec["module"], action, spec.get("scope"))


def can_upload(kind, user):
	return _can(kind, user, "add") or _can(kind, user, "edit")


# [تعديل 2026-12-27] فحص صارم بلا رجوع لصلاحية المديول العامة: admin أو compensation.secret_incentives فقط
def _can_secret(user):
	from .api import has_permission
	return has_permission(user, "compensation", "view", "secret_incentives", module_fallback=False)


def _employee(state, emp_id):
	return engine.find_employee(state, emp_id) if emp_id else None


def _branch_name(state, branch_id):
	return next((b.get("name") for b in state.get("branches") or [] if b.get("id") == branch_id), "") or ""


def _audit(state, user, kind, action, record_id, details):
	spec = _spec(kind)
	engine.add_audit(state, {
		"userId": (user or {}).get("id") or "",
		"userName": (user or {}).get("name") or "النظام",
		"action": action, "module": spec["module"], "collection": spec["collection"],
		"recordId": record_id or "", "details": details or "",
	})


def _log(state, kind, rec, action, label, user, details=""):
	entry = {
		"id": uid("cl_"), "kind": kind, "recordId": (rec or {}).get("id") or "",
		"recordNumber": (rec or {}).get("number") or "", "action": action, "actionLabel": label,
		"at": _now(), "byId": (user or {}).get("id") or "",
		"byName": (user or {}).get("name") or "النظام", "details": details or "",
	}
	logs = state.setdefault("controlLog", [])
	logs.append(entry)
	if len(logs) > 15000:
		state["controlLog"] = logs[-12000:]
	return entry


def _notify_admins(state, kind, rec, title, message, severity="danger"):
	spec = _spec(kind)
	return engine.notify(state, {
		"key": "control:%s:%s:%s" % (kind, (rec or {}).get("id") or "", _now()),
		"type": "control_tamper", "moduleKey": spec["module"], "severity": severity,
		"title": title, "message": message,
		"link": "#/compensation?tab=%s" % kind,
		"employeeId": (rec or {}).get("employeeId") or "",
	})


def _queue_message(state, user, purpose, body, kind, rec, recipient=None, link=""):
	settings = state.get("settings") or {}
	recipient = recipient or {}
	rec = rec or {}
	msg = {
		"id": uid("cm_"), "createdAt": _now(), "createdByName": (user or {}).get("name") or "النظام",
		"channel": "sms_whatsapp", "purpose": purpose, "kind": kind,
		"sender": (settings.get("notes") or {}).get("smsSenderName") or "TShahathiEx",
		"recipientUserId": recipient.get("userId") or "",
		"recipientEmployeeId": recipient.get("employeeId") or "",
		"recipientName": recipient.get("name") or "",
		"recipientPhone": recipient.get("phone") or "",
		"recordId": rec.get("id") or "", "recordNumber": rec.get("number") or "",
		"body": body or "", "link": link or "",
		"status": "not_configured", "statusLabel": MESSAGE_STATUS_LABELS["not_configured"],
		"gateway": "not_connected", "gatewayLabel": GATEWAY_LABEL,
		"attempts": 0, "lastAttemptAt": "", "lastError": "بوابة الرسائل غير متصلة — قيد التطوير",
		"sentAt": None, "confirmed": False,
	}
	msgs = state.setdefault("controlMessages", [])
	msgs.append(msg)
	if len(msgs) > 4000:
		state["controlMessages"] = msgs[-3000:]
	return msg


def _employee_recipient(state, emp):
	emp = emp or {}
	user = next((u for u in state.get("users") or []
	             if u.get("employeeId") == emp.get("id") and not u.get("disabled")), None)
	return {
		"userId": (user or {}).get("id") or "", "employeeId": emp.get("id") or "",
		"name": emp.get("name") or "", "phone": emp.get("phone") or "",
	}


# ───────────────────────── التهيئة والتسلسل ─────────────────────────
def ensure_tables():
	if frappe.db.table_exists("Tageephr Control Sequence", cached=False):
		return
	frappe.db.commit()
	frappe.db.sql(
		"""CREATE TABLE IF NOT EXISTS `tabTageephr Control Sequence` (
			`kind` VARCHAR(80) NOT NULL,
			`year` INT NOT NULL,
			`last_no` INT NOT NULL,
			`modified` DATETIME(6) NOT NULL,
			PRIMARY KEY (`kind`, `year`)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"""
	)
	frappe.db.commit()


def next_number(seq_kind, prefix, year):
	"""حجز رقم تسلسلي ذري لكل نافذة/سنة/نوع بصيغة <البادئة>-<السنة>-<الرقم ثلاثي>."""
	ensure_tables()
	year = int(year)
	seq_kind = str(seq_kind or "general")
	import time as _time
	last_exc = None
	for attempt in range(6):
		try:
			frappe.db.sql(
				"""INSERT INTO `tabTageephr Control Sequence` (`kind`, `year`, `last_no`, `modified`)
				   VALUES (%s, %s, LAST_INSERT_ID(1), NOW(6))
				   ON DUPLICATE KEY UPDATE `last_no` = LAST_INSERT_ID(`last_no` + 1), `modified` = NOW(6)""",
				(seq_kind, year),
			)
			row = frappe.db.sql("SELECT LAST_INSERT_ID()")
			seq = int(row[0][0]) if row else 0
			if seq < 1:
				raise ControlError("تعذر توليد الرقم التسلسلي — أعد المحاولة", 500)
			return "%s-%d-%03d" % (prefix, year, seq), seq
		except ControlError:
			raise
		except Exception as exc:
			last_exc = exc
			text = str(exc).lower()
			if "deadlock" not in text and "lock wait timeout" not in text:
				raise
			try:
				frappe.db.rollback()
			except Exception:
				pass
			_time.sleep(0.05 * (attempt + 1))
	raise ControlError("تعذر توليد الرقم التسلسلي — أعد المحاولة (%s)" % str(last_exc)[:80], 503)


@contextlib.contextmanager
def transaction(ctx):
	ensure_tables()
	got = frappe.db.sql("SELECT GET_LOCK(%s, 20)", (_LOCK,))
	if not got or int(got[0][0] or 0) != 1:
		raise ControlError("الخادم مشغول بطلب آخر، أعد المحاولة بعد لحظات", 503)
	saved = False
	try:
		setattr(frappe.local, "tageephr_state", None)
		ctx.state = store.load_state()
		_fix_state(ctx.state)
		yield ctx.state
		store.save(ctx.state)
		frappe.db.commit()
		saved = True
	finally:
		if not saved:
			try:
				setattr(frappe.local, "tageephr_state", None)
			except Exception:
				pass
		try:
			frappe.db.sql("SELECT RELEASE_LOCK(%s)", (_LOCK,))
		except Exception:
			pass


def _fix_state(state):
	for key in ("violations", "violationDegrees", "financialVariables", "variableTypes",
	            "circulars", "circularTypes", "incentiveTypes", "controlLog", "controlMessages"):
		if not isinstance(state.get(key), list):
			state[key] = []
	if not state.get("violationDegrees"):
		state["violationDegrees"] = json.loads(json.dumps(DEFAULT_VIOLATION_DEGREES))
	if not state.get("variableTypes"):
		state["variableTypes"] = json.loads(json.dumps(DEFAULT_VARIABLE_TYPES))
	if not state.get("circularTypes"):
		state["circularTypes"] = json.loads(json.dumps(DEFAULT_CIRCULAR_TYPES))
	if not state.get("incentiveTypes"):
		state["incentiveTypes"] = json.loads(json.dumps(DEFAULT_INCENTIVE_TYPES))
	settings = state.setdefault("settings", {})
	settings["control"] = {**DEFAULT_CONTROL_SETTINGS, **((settings.get("control") or {}))}
	settings["control"]["smsSenderName"] = "TShahathiEx"
	settings["control"]["gatewayConnected"] = False


def find_type(state, kind, type_id):
	return next((t for t in state.get(_spec(kind)["types"]) or [] if t.get("id") == type_id), None)


def list_types(state, kind):
	rows = list(state.get(_spec(kind)["types"]) or [])
	rows.sort(key=lambda t: (int(num(t.get("order"), 99)), str(t.get("name") or "")))
	return rows


def find_record(state, kind, rec_id):
	return next((r for r in state.get(_spec(kind)["collection"]) or [] if r.get("id") == rec_id), None)


def _find_by_number(state, kind, number):
	field = "noteNumber" if kind == "notes" else "number"
	key = "notes" if kind == "notes" else _spec(kind)["collection"]
	return next((r for r in state.get(key) or [] if str(r.get(field) or "") == str(number or "")), None)


# ───────────────────────── المرفقات والأدلة ─────────────────────────
def _control_dir():
	path = frappe.get_site_path(*_CONTROL_SUBDIR)
	os.makedirs(path, exist_ok=True)
	return path


def _ext_of(filename):
	name = os.path.basename(str(filename or "")).strip()
	ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
	return "".join(ch for ch in ext if ch.isalnum())[:8]


def _safe_stored(name):
	base = os.path.basename(str(name or "").strip())
	if not base or not re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]*$", base) or ".." in base:
		return ""
	return base


def attachment_path(stored_name):
	safe = _safe_stored(stored_name)
	if not safe:
		return ""
	path = os.path.join(_control_dir(), safe)
	return path if os.path.isfile(path) else ""


def save_file(content, filename, mime="", user=None):
	content = content or b""
	if not content:
		raise ControlError("الملف فارغ")
	name = os.path.basename(str(filename or "file"))[:180]
	ext = _ext_of(name)
	mime = str(mime or "").split(";")[0].strip().lower()
	if mime.startswith("video/") or ext in VIDEO_REJECT_EXTS:
		raise ControlError("رفع ملفات الفيديو غير مسموح. استخدم رابط الفيديو وصورة منه ومكان الفيديو الأصلي.")
	if ext in IMAGE_EXTS and (not mime or mime.startswith("image/")):
		kind = "image"
		if len(content) > MAX_IMAGE_BYTES:
			raise ControlError("حجم الصورة يتجاوز الحد الأقصى 10 ميجابايت")
		mime = mime or ("image/" + ("jpeg" if ext in ("jpg", "jpeg") else ext))
	elif ext in AUDIO_EXTS and (not mime or mime.startswith("audio/") or mime in ("application/octet-stream",)):
		kind = "audio"
		if len(content) > MAX_AUDIO_BYTES:
			raise ControlError("حجم التسجيل الصوتي يتجاوز الحد الأقصى 25 ميجابايت")
		mime = mime or ("audio/" + ext)
	elif ext in PDF_EXTS and (not mime or mime in ("application/pdf", "application/octet-stream")):
		kind = "pdf"
		if len(content) > MAX_PDF_BYTES:
			raise ControlError("حجم ملف PDF يتجاوز الحد الأقصى 20 ميجابايت")
		mime = "application/pdf"
	else:
		raise ControlError("نوع الملف غير مسموح — يُسمح بالصور والتسجيلات الصوتية وملفات PDF، والفيديو يُرافق برابط وصورة ومكان")
	file_id = uid("cf_")
	stored = "%s.%s" % (file_id, ext) if ext else file_id
	stored = "".join(ch for ch in stored if ch.isalnum() or ch in "._-")
	with open(os.path.join(_control_dir(), stored), "wb") as handle:
		handle.write(content)
	return {
		"id": file_id, "storedName": stored, "fileName": name, "ext": ext,
		"kind": kind, "mime": mime, "size": len(content),
		"uploadedAt": _now(), "uploadedBy": (user or {}).get("name") or "",
	}


def _clean_attachment(state, meta, allow_kinds=("image", "audio", "pdf")):
	if not isinstance(meta, dict):
		raise ControlError("مرفق غير صالح")
	stored = _safe_stored(meta.get("storedName"))
	if not stored:
		raise ControlError("اسم ملف المرفق غير صالح")
	path = attachment_path(stored)
	if not path:
		raise ControlError("المرفق غير موجود فعلياً على الخادم — أعد رفعه")
	ext = _ext_of(stored)
	if ext in IMAGE_EXTS:
		kind = "image"
	elif ext in AUDIO_EXTS:
		kind = "audio"
	elif ext in PDF_EXTS:
		kind = "pdf"
	else:
		raise ControlError("نوع ملف المرفق غير مسموح")
	if kind not in allow_kinds:
		raise ControlError("نوع المرفق غير مسموح في هذا الحقل")
	size = os.path.getsize(path)
	if size <= 0:
		raise ControlError("المرفق فارغ")
	return {
		"id": str(meta.get("id") or uid("cf_")), "storedName": stored,
		"fileName": os.path.basename(str(meta.get("fileName") or stored))[:180],
		"ext": ext, "kind": kind, "mime": str(meta.get("mime") or ""),
		"size": size, "uploadedAt": meta.get("uploadedAt") or _now(),
		"uploadedBy": meta.get("uploadedBy") or "",
	}


def _clean_attachments(state, raw, video_image=None):
	if raw is None:
		raw = []
	if not isinstance(raw, list):
		raise ControlError("قائمة المرفقات غير صالحة")
	if len(raw) > MAX_ATTACHMENTS:
		raise ControlError("عدد المرفقات يتجاوز الحد الأقصى %d" % MAX_ATTACHMENTS)
	seen = set()
	out = []
	for meta in raw:
		clean = _clean_attachment(state, meta)
		if clean["storedName"] in seen:
			continue
		seen.add(clean["storedName"])
		out.append(clean)
	v_image = None
	if video_image:
		v_image = _clean_attachment(state, video_image, allow_kinds=("image",))
		v_image["kind"] = "video_image"
	return out, v_image


def _evidence_fields(state, body, existing=None):
	base = existing or {}

	def pick(key, default=""):
		if key in body and body.get(key) is not None:
			return body.get(key)
		return base.get(key, default)

	raw_atts = body.get("attachments") if "attachments" in body else base.get("attachments")
	raw_vimage = body.get("videoImage") if "videoImage" in body else base.get("videoImage")
	attachments, video_image = _clean_attachments(state, raw_atts or [], raw_vimage or None)
	transcript = str(pick("audioTranscript") or "").strip()
	if len(transcript) > MAX_TEXT:
		raise ControlError("التفريغ النصي طويل جدًا")
	video_url = str(pick("videoUrl") or "").strip()[:1000]
	if video_url and not re.match(r"^https?://\S+$", video_url, re.I):
		raise ControlError("رابط الفيديو يجب أن يبدأ بـ http:// أو https://")
	video_location = str(pick("videoLocation") or "").strip()[:500]
	return {
		"attachments": attachments, "videoImage": video_image,
		"audioTranscript": transcript, "videoUrl": video_url, "videoLocation": video_location,
	}


def _evidence(rec):
	atts = rec.get("attachments") or []
	images = [a for a in atts if isinstance(a, dict) and a.get("kind") == "image"]
	pdfs = [a for a in atts if isinstance(a, dict) and a.get("kind") == "pdf"]
	audios = [a for a in atts if isinstance(a, dict) and a.get("kind") == "audio"]
	video_image = rec.get("videoImage") or None
	video_url = str(rec.get("videoUrl") or "").strip()
	video_loc = str(rec.get("videoLocation") or "").strip()
	transcript = str(rec.get("audioTranscript") or "").strip()
	keys = []
	if images or video_image:
		keys.append("image")
	if pdfs:
		keys.append("pdf")
	if audios:
		keys.append("audio")
	if transcript:
		keys.append("transcript")
	if video_url or video_image or video_loc:
		keys.append("video")
	if video_url:
		keys.append("link")
	if not keys:
		keys.append("none")
	return {
		"keys": keys, "hasEvidence": keys != ["none"],
		"imageCount": len(images) + (1 if video_image else 0),
		"pdfCount": len(pdfs), "audioCount": len(audios),
	}


def file_for_user(state, stored_name, user):
	stored = _safe_stored(stored_name)
	if not stored:
		raise ControlError("الملف غير موجود", 404)
	for kind, spec in KINDS.items():
		for rec in state.get(spec["collection"]) or []:
			candidates = list(rec.get("attachments") or [])
			if rec.get("videoImage"):
				candidates.append(rec["videoImage"])
			for item in candidates:
				if not isinstance(item, dict) or item.get("storedName") != stored:
					continue
				if kind == "incentives" and rec.get("confidential") and not _can_secret(user):
					raise ControlError("لا تملك صلاحية الوصول إلى هذا المرفق", 403)
				allowed = _can(kind, user, "view")
				if not allowed and kind == "circulars" and user and user.get("employeeId"):
					emp = _employee(state, user["employeeId"])
					if emp and rec.get("status") in ("active", "pending_signature") and _circular_matches_employee(state, rec, emp):
						allowed = True
				if not allowed:
					raise ControlError("لا تملك صلاحية الوصول إلى هذا المرفق", 403)
				path = attachment_path(stored)
				if not path:
					raise ControlError("الملف غير موجود على الخادم", 404)
				with open(path, "rb") as handle:
					content = handle.read()
				return {"content": content, "fileName": item.get("fileName") or stored, "kind": kind, "record": rec}
	raise ControlError("الملف غير موجود", 404)


# ───────────────────────── الأنواع/الدرجات ─────────────────────────
def save_type(ctx, kind, body, type_id=""):
	kind = _kind(kind)
	if not _can(kind, ctx.user, "edit"):
		raise ControlError("لا تملك صلاحية إدارة أنواع هذه النافذة", 403)
	body = body or {}
	spec = _spec(kind)
	with transaction(ctx) as state:
		types = state.setdefault(spec["types"], [])
		existing = next((t for t in types if t.get("id") == type_id), None) if type_id else None
		if type_id and not existing:
			raise ControlError("النوع غير موجود", 404)
		name = str(body.get("name") if "name" in body else (existing or {}).get("name") or "").strip()
		if not name:
			raise ControlError("اسم النوع مطلوب")
		if len(name) > 120:
			raise ControlError("اسم النوع طويل جدًا")
		if any(t.get("id") != type_id and str(t.get("name") or "").strip() == name for t in types):
			raise ControlError("يوجد نوع بنفس الاسم مسبقًا")
		now = _now()
		if existing:
			rec = existing
		else:
			max_order = max([int(num(t.get("order"), 0)) for t in types] + [0])
			rec = {"id": uid("ct_"), "order": max_order + 1, "createdAt": now,
			       "createdById": ctx.user.get("id") or "", "createdByName": ctx.user.get("name") or ""}
			types.append(rec)
		rec["name"] = name
		rec["active"] = bool(body.get("active", rec.get("active", True)))
		if "order" in body:
			rec["order"] = int(num(body.get("order"), rec.get("order") or 99))
		rec["updatedAt"] = now
		rec["updatedByName"] = ctx.user.get("name") or ""
		if kind == "violations":
			rec["deduction"] = bool(body.get("deduction", rec.get("deduction", False)))
			rec["suspension"] = bool(body.get("suspension", rec.get("suspension", False)))
			rec["warning"] = bool(body.get("warning", rec.get("warning", False)))
		elif kind == "variables":
			direction = str(body.get("direction", rec.get("direction", "deduction")) or "deduction")
			if direction not in ("addition", "deduction"):
				raise ControlError("اتجاه المتغير غير صالح")
			rec["direction"] = direction
			link_kind = str(body.get("linkKind", rec.get("linkKind", "either")) or "either")
			if link_kind not in ("violation", "note", "either"):
				raise ControlError("نوع الربط غير صالح")
			rec["linkKind"] = link_kind
			rec["isAdvance"] = bool(body.get("isAdvance", rec.get("isAdvance", False)))
			rec["allowDirectionFlip"] = bool(body.get("allowDirectionFlip", rec.get("allowDirectionFlip", False)))
			rec["requiresAmount"] = True
		elif kind == "circulars":
			prefix = str(body.get("prefix", rec.get("prefix", "")) or "").strip()
			if not prefix:
				prefix = "تعميم " + name
			rec["prefix"] = prefix[:60]
		elif kind == "incentives":
			rec["confidential"] = bool(body.get("confidential", rec.get("confidential", False)))
		action = "type_update" if existing else "type_create"
		label = "تعديل" if existing else "إضافة"
		_log(state, kind, None, action, "%s نوع/درجة" % label, ctx.user, "النوع: %s" % name)
		_audit(state, ctx.user, kind, action, rec.get("id") or "", "%s نوع: %s" % (label, name))
		result = dict(rec)
	return {"data": result, "message": "تم حفظ النوع"}


def delete_type(ctx, kind, type_id):
	kind = _kind(kind)
	if not _can(kind, ctx.user, "edit"):
		raise ControlError("لا تملك صلاحية إدارة أنواع هذه النافذة", 403)
	spec = _spec(kind)
	missing = False
	with transaction(ctx) as state:
		ntype = find_type(state, kind, type_id)
		if not ntype:
			missing = True
		else:
			_log(state, kind, None, "type_delete_blocked", "محاولة حذف نوع/درجة (مرفوضة)", ctx.user,
			     "الحذف ممنوع (%s) — يُوقف الاستخدام فقط" % (ntype.get("name") or type_id))
			_audit(state, ctx.user, kind, "type_delete_blocked", type_id,
			       "محاولة حذف نوع %s — مرفوضة" % (ntype.get("name") or type_id))
	if missing:
		raise ControlError("النوع غير موجود", 404)
	raise ControlError("لا يمكن حذف النوع — أوقف استخدامه للإبقاء على السجلات القديمة", 403)


# ───────────────────────── تحضير السجلات ─────────────────────────
def _pick(body, base, key, default=""):
	if key in body and body.get(key) is not None:
		return body.get(key)
	return (base or {}).get(key, default)


def _valid_date(value, label):
	day = date_only(value) or today_iso()
	try:
		datetime.strptime(day, "%Y-%m-%d")
	except Exception:
		raise ControlError("%s غير صالح" % label)
	return day


def _valid_time(value, label="الوقت"):
	text = str(value or _local_time()).strip()[:5]
	if text and not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", text):
		raise ControlError("%s غير صالح — الصيغة HH:MM" % label)
	return text


def _add_months(day, months):
	try:
		d = datetime.strptime(day, "%Y-%m-%d")
		m = d.month - 1 + int(months)
		y = d.year + m // 12
		m = m % 12 + 1
		d = d.replace(year=y, month=m, day=min(d.day, monthrange(y, m)[1]))
		return d.strftime("%Y-%m-%d")
	except Exception:
		return day


def _emp_fields(state, emp):
	branch_id = (emp or {}).get("branchId") or ""
	return {
		"employeeId": (emp or {}).get("id") or "",
		"employeeName": (emp or {}).get("name") or "",
		"employeeNumber": (emp or {}).get("employeeNumber") or "",
		"branchId": branch_id,
		"branchName": _branch_name(state, branch_id),
		"fundName": _branch_name(state, branch_id),
		"jobTitle": (emp or {}).get("jobTitle") or "",
	}


def _prepare_violation(state, body, user, existing=None):
	base = existing or {}
	emp_id = str(_pick(body, base, "employeeId") or "").strip()
	emp = _employee(state, emp_id) if emp_id else None
	if not emp:
		raise ControlError("الموظف مطلوب أو غير موجود")
	degree_id = str(_pick(body, base, "degreeId") or "").strip()
	degree = find_type(state, "violations", degree_id) if degree_id else None
	if not degree:
		raise ControlError("درجة المخالفة مطلوبة")
	if not existing and degree.get("active") is False:
		raise ControlError("درجة المخالفة موقوفة — اختر درجة نشطة")
	v_date = _valid_date(_pick(body, base, "violationDate", today_iso()), "تاريخ المخالفة")
	v_time = _valid_time(_pick(body, base, "violationTime", _local_time()), "وقت المخالفة")
	description = str(_pick(body, base, "description") or "").strip()
	if len(description) < 3:
		raise ControlError("وصف المخالفة مطلوب")
	if len(description) > MAX_TEXT:
		raise ControlError("وصف المخالفة طويل جدًا")
	penalty = str(_pick(body, base, "penalty") or "").strip()[:4000]
	if len(penalty) < 2:
		raise ControlError("العقوبة بالضبط مطلوبة")
	note_number = str(_pick(body, base, "noteNumber") or "").strip()[:120]
	circular_number = str(_pick(body, base, "circularNumber") or "").strip()[:120]
	article_ref = str(_pick(body, base, "articleRef") or "").strip()[:200]
	note = None
	if note_number:
		note = _find_by_number(state, "notes", note_number)
		if not note or note.get("status") in ("cancelled", "draft"):
			raise ControlError("رقم الملاحظة غير موجود أو ملغاة — اختر ملاحظة سارية")
		if note.get("employeeId") != emp.get("id"):
			raise ControlError("الملاحظة المختارة تخص موظفًا آخر")
		if not circular_number:
			circular_number = note.get("circularNumber") or ""
	if circular_number:
		cir = _find_by_number(state, "circulars", circular_number)
		if not cir or cir.get("status") == "cancelled":
			raise ControlError("رقم التعميم غير موجود أو ملغي")
	raw_ded = _pick(body, base, "deductionAmount", "")
	deduction_amount = None
	if raw_ded not in (None, ""):
		try:
			deduction_amount = round2(float(raw_ded))
		except Exception:
			raise ControlError("قيمة الخصم غير صالحة")
		if deduction_amount < 0:
			raise ControlError("قيمة الخصم لا يمكن أن تكون سالبة")
	raw_days = _pick(body, base, "suspensionDays", "")
	suspension_days = 0
	if raw_days not in (None, ""):
		try:
			suspension_days = int(float(raw_days))
		except Exception:
			raise ControlError("مدة الإيقاف غير صالحة")
		if suspension_days < 0:
			raise ControlError("مدة الإيقاف لا يمكن أن تكون سالبة")
	warning_months = int(num(_pick(body, base, "warningMonths", 0), 0))
	if warning_months and warning_months not in (3, 6):
		raise ControlError("مدة الإنذار النهائي يجب أن تكون 3 أو 6 شهور")
	warning_start = str(_pick(body, base, "warningStartDate") or "").strip()[:10]
	warning_end = str(_pick(body, base, "warningEndDate") or "").strip()[:10]
	if warning_months:
		warning_start = _valid_date(warning_start or v_date, "تاريخ بداية الإنذار")
		if not warning_end:
			warning_end = _add_months(warning_start, warning_months)
		else:
			warning_end = _valid_date(warning_end, "تاريخ نهاية الإنذار")
		if warning_end < warning_start:
			raise ControlError("تاريخ نهاية الإنذار قبل بدايته")
	evidence = _evidence_fields(state, body, base)
	fields = {
		**_emp_fields(state, emp),
		"violationDate": v_date, "violationTime": v_time,
		"noteNumber": note_number, "noteId": (note or {}).get("id") or "",
		"circularNumber": circular_number, "articleRef": article_ref,
		"degreeId": degree.get("id") or "", "degreeName": degree.get("name") or "",
		"degreeDeduction": bool(degree.get("deduction")),
		"degreeSuspension": bool(degree.get("suspension")),
		"degreeWarning": bool(degree.get("warning")),
		"description": description, "penalty": penalty,
		"deductionAmount": deduction_amount, "suspensionDays": suspension_days,
		"warningMonths": warning_months, "warningStartDate": warning_start, "warningEndDate": warning_end,
		"replacesViolationId": str(_pick(body, base, "replacesViolationId") or "").strip(),
		**evidence,
	}
	return fields, note


def _prepare_variable(state, body, user, existing=None):
	base = existing or {}
	emp_id = str(_pick(body, base, "employeeId") or "").strip()
	emp = _employee(state, emp_id) if emp_id else None
	if not emp:
		raise ControlError("الموظف مطلوب أو غير موجود")
	type_id = str(_pick(body, base, "typeId") or "").strip()
	vtype = find_type(state, "variables", type_id) if type_id else None
	if not vtype:
		raise ControlError("نوع المتغير مطلوب")
	if not existing and vtype.get("active") is False:
		raise ControlError("نوع المتغير موقوف — اختر نوعًا نشطًا")
	direction = str(_pick(body, base, "direction", vtype.get("direction") or "deduction") or "deduction")
	if direction not in ("addition", "deduction"):
		raise ControlError("اتجاه المتغير غير صالح")
	if direction != (vtype.get("direction") or "deduction") and not vtype.get("allowDirectionFlip"):
		raise ControlError("اتجاه المتغير محدد من النوع ولا يمكن تغييره")
	raw_amount = _pick(body, base, "amount", "")
	try:
		amount = round2(float(raw_amount))
	except Exception:
		raise ControlError("مبلغ المتغير غير صالح")
	if amount <= 0:
		raise ControlError("مبلغ المتغير يجب أن يكون أكبر من صفر")
	var_date = _valid_date(_pick(body, base, "variableDate", today_iso()), "تاريخ المتغير")
	now = datetime.now()
	salary_month = int(num(_pick(body, base, "salaryMonth", now.month), now.month))
	salary_year = int(num(_pick(body, base, "salaryYear", now.year), now.year))
	if salary_month < 1 or salary_month > 12:
		raise ControlError("شهر الراتب غير صالح")
	if salary_year < 2000 or salary_year > 2100:
		raise ControlError("سنة الراتب غير صالحة")
	currency = str(_pick(body, base, "currency", (state.get("settings") or {}).get("currency") or "ر.ي") or "ر.ي").strip()[:20]
	violation_number = str(_pick(body, base, "violationNumber") or "").strip()[:120]
	note_number = str(_pick(body, base, "noteNumber") or "").strip()[:120]
	link_kind = vtype.get("linkKind") or "either"
	if link_kind == "violation" and not violation_number:
		raise ControlError("هذا النوع يتطلب ربطه برقم مخالفة")
	if link_kind == "note" and not note_number:
		raise ControlError("هذا النوع يتطلب ربطه برقم ملاحظة")
	if not violation_number and not note_number:
		raise ControlError("لا يُحفظ أي متغير دون رقم مخالفة أو رقم ملاحظة")
	if violation_number:
		vio = _find_by_number(state, "violations", violation_number)
		if not vio or vio.get("status") == "cancelled":
			raise ControlError("رقم المخالفة غير موجود أو ملغاة")
		if vio.get("employeeId") != emp.get("id"):
			raise ControlError("المخالفة المختارة تخص موظفًا آخر")
	if note_number:
		note = _find_by_number(state, "notes", note_number)
		if not note or note.get("status") in ("cancelled", "draft"):
			raise ControlError("رقم الملاحظة غير موجود أو ملغاة")
		if note.get("employeeId") != emp.get("id"):
			raise ControlError("الملاحظة المختارة تخص موظفًا آخر")
	reason = str(_pick(body, base, "reason") or "").strip()
	if len(reason) < 3:
		raise ControlError("سبب المتغير مطلوب")
	if len(reason) > MAX_TEXT:
		raise ControlError("سبب المتغير طويل جدًا")
	monthly_payment = None
	if vtype.get("isAdvance"):
		try:
			monthly_payment = round2(float(_pick(body, base, "monthlyPayment", amount)))
		except Exception:
			raise ControlError("القسط الشهري غير صالح")
		if monthly_payment <= 0:
			raise ControlError("القسط الشهري للسلفة يجب أن يكون أكبر من صفر")
		if monthly_payment > amount:
			raise ControlError("القسط الشهري لا يمكن أن يتجاوز مبلغ السلفة")
	evidence = _evidence_fields(state, body, base)
	fields = {
		**_emp_fields(state, emp),
		"variableDate": var_date, "salaryMonth": salary_month, "salaryYear": salary_year,
		"typeId": vtype.get("id") or "", "typeName": vtype.get("name") or "",
		"direction": direction, "directionLabel": "إضافة" if direction == "addition" else "خصم",
		"amount": amount, "currency": currency,
		"violationNumber": violation_number, "noteNumber": note_number,
		"reason": reason, "isAdvance": bool(vtype.get("isAdvance")),
		"monthlyPayment": monthly_payment,
		"remainingAmount": amount if vtype.get("isAdvance") else None,
		**evidence,
	}
	return fields


def _prepare_circular(state, body, user, existing=None):
	base = existing or {}
	type_id = str(_pick(body, base, "typeId") or "").strip()
	ctype = find_type(state, "circulars", type_id) if type_id else None
	if not ctype:
		raise ControlError("نوع التعميم مطلوب")
	if not existing and ctype.get("active") is False:
		raise ControlError("نوع التعميم موقوف — اختر نوعًا نشطًا")
	title = str(_pick(body, base, "title") or "").strip()
	if len(title) < 3:
		raise ControlError("عنوان التعميم مطلوب")
	if len(title) > 250:
		raise ControlError("عنوان التعميم طويل جدًا")
	body_text = str(_pick(body, base, "body") or "").strip()
	if len(body_text) < 3:
		raise ControlError("نص التعميم مطلوب ويكتب داخل النظام")
	if len(body_text) > MAX_TEXT:
		raise ControlError("نص التعميم طويل جدًا")
	issue_date = _valid_date(_pick(body, base, "issueDate", today_iso()), "تاريخ الإصدار")
	start_date = str(_pick(body, base, "startDate") or issue_date).strip()[:10]
	if start_date:
		start_date = _valid_date(start_date, "تاريخ بداية السريان")
	end_date = str(_pick(body, base, "endDate") or "").strip()[:10]
	if end_date:
		end_date = _valid_date(end_date, "تاريخ الانتهاء")
		if start_date and end_date < start_date:
			raise ControlError("تاريخ الانتهاء قبل تاريخ السريان")
	audience_type = str(_pick(body, base, "audienceType") or "all_branches").strip()
	if audience_type not in AUDIENCE_LABELS:
		raise ControlError("جهة التوجيه غير صالحة")
	branch_id = str(_pick(body, base, "audienceBranchId") or "").strip()
	fund_name = str(_pick(body, base, "audienceFundName") or "").strip()[:160]
	emp_id = str(_pick(body, base, "audienceEmployeeId") or "").strip()
	if audience_type == "branch" and not any(b.get("id") == branch_id for b in state.get("branches") or []):
		raise ControlError("اختر الفرع الموجه إليه التعميم")
	if audience_type == "fund" and not fund_name:
		raise ControlError("اسم الصندوق مطلوب")
	if audience_type == "employee" and not _employee(state, emp_id):
		raise ControlError("اختر الموظف الموجه إليه التعميم")
	requires_signature = bool(_pick(body, base, "requiresSignature", False))
	cancels_number = str(_pick(body, base, "cancelsCircularNumber") or "").strip()[:120]
	if cancels_number:
		old = _find_by_number(state, "circulars", cancels_number)
		if not old:
			raise ControlError("التعميم الذي يُلغى غير موجود")
		if old.get("status") == "cancelled":
			raise ControlError("التعميم المختار ملغي مسبقًا")
		if existing and old.get("id") == existing.get("id"):
			raise ControlError("لا يمكن أن يلغي التعميم نفسه")
	evidence = _evidence_fields(state, body, base)
	fields = {
		"typeId": ctype.get("id") or "", "typeName": ctype.get("name") or "",
		"typePrefix": ctype.get("prefix") or ("تعميم " + (ctype.get("name") or "")),
		"title": title, "body": body_text,
		"issueDate": issue_date, "startDate": start_date, "endDate": end_date,
		"issuedByName": str(_pick(body, base, "issuedByName") or (user or {}).get("name") or "").strip()[:120],
		"issuedById": (existing or {}).get("issuedById") or (user or {}).get("id") or "",
		"audienceType": audience_type, "audienceLabel": AUDIENCE_LABELS.get(audience_type, audience_type),
		"audienceBranchId": branch_id, "audienceBranchName": _branch_name(state, branch_id) if branch_id else "",
		"audienceFundName": fund_name, "audienceEmployeeId": emp_id,
		"audienceEmployeeName": (_employee(state, emp_id) or {}).get("name") or "",
		"requiresSignature": requires_signature,
		"cancelsCircularNumber": cancels_number,
		**evidence,
	}
	return fields


def _prepare_incentive(state, body, user, existing=None):
	base = existing or {}
	type_id = str(_pick(body, base, "typeId") or "").strip()
	itype = find_type(state, "incentives", type_id) if type_id else None
	if not itype:
		raise ControlError("نوع الحافز/المكافأة مطلوب")
	if not existing and itype.get("active") is False:
		raise ControlError("نوع الحافز موقوف — اختر نوعًا نشطًا")
	confidential = bool(itype.get("confidential"))
	if confidential and not _can_secret(user):
		raise ControlError("الحافز الخاص السري لا يدخله أو يراه إلا المخولون بذلك", 403)
	emp_id = str(_pick(body, base, "employeeId") or "").strip()
	emp = _employee(state, emp_id) if emp_id else None
	if not emp:
		raise ControlError("الموظف مطلوب أو غير موجود")
	raw_amount = _pick(body, base, "amount", "")
	try:
		amount = round2(float(raw_amount))
	except Exception:
		raise ControlError("المبلغ غير صالح")
	if amount <= 0:
		raise ControlError("المبلغ يجب أن يكون أكبر من صفر")
	inc_date = _valid_date(_pick(body, base, "date", today_iso()), "تاريخ الحافز")
	now = datetime.now()
	month = int(num(_pick(body, base, "month", int(str(inc_date)[5:7])), int(str(inc_date)[5:7])))
	year = int(num(_pick(body, base, "year", int(str(inc_date)[:4])), int(str(inc_date)[:4])))
	if month < 1 or month > 12:
		raise ControlError("شهر الاستحقاق غير صالح")
	if year < 2000 or year > 2100:
		raise ControlError("سنة الاستحقاق غير صالحة")
	reason = str(_pick(body, base, "reason") or "").strip()[:4000]
	if confidential and len(reason) < 3:
		raise ControlError("سبب الحافز السري مطلوب")
	evidence = _evidence_fields(state, body, base)
	fields = {
		**_emp_fields(state, emp),
		"typeId": itype.get("id") or "", "typeName": itype.get("name") or "",
		"type": itype.get("name") or "",
		"amount": amount, "date": inc_date, "month": month, "year": year,
		"confidential": confidential,
		"reason": reason,
		"directiveBy": str(_pick(body, base, "directiveBy") or "").strip()[:160],
		"directiveText": str(_pick(body, base, "directiveText") or "").strip()[:2000],
		"noteNumber": str(_pick(body, base, "noteNumber") or "").strip()[:120],
		"notes": str(_pick(body, base, "notes") or "").strip()[:2000],
		**evidence,
	}
	return fields


# ───────────────────────── الترقيم والإنشاء ─────────────────────────
def _number_for(state, kind, rec):
	if kind == "violations":
		year = int(str(rec.get("violationDate") or today_iso())[:4])
		return next_number("violation", "مخالفة", year)
	if kind == "variables":
		year = int(str(rec.get("variableDate") or today_iso())[:4])
		return next_number("variable", "متغير", year)
	if kind == "circulars":
		year = int(str(rec.get("issueDate") or today_iso())[:4])
		prefix = rec.get("typePrefix") or "تعميم"
		return next_number("circular:%s" % (rec.get("typeId") or "general"), prefix, year)
	year = int(num(rec.get("year"), datetime.now().year))
	return next_number("incentive", "حافز", year)


def _link_note_to_violation(state, note, violation, user):
	if not note:
		return
	if note.get("status") == "converted" and note.get("violationId") and note.get("violationId") != violation.get("id"):
		raise ControlError("الملاحظة مرتبطة بمخالفة أخرى: %s" % (note.get("violationNumber") or ""))
	now = _now()
	note["status"] = "converted"
	note["statusLabel"] = "تحولت لمخالفة"
	note["locked"] = True
	note["violationNumber"] = violation.get("number") or ""
	note["violationId"] = violation.get("id") or ""
	note["violationLink"] = "#/compensation?tab=violations"
	note["convertedAt"] = now
	note["convertedById"] = user.get("id") or ""
	note["convertedByName"] = user.get("name") or ""
	note["updatedAt"] = now
	logs = state.setdefault("noteLog", [])
	logs.append({"id": uid("nl_"), "noteId": note.get("id") or "", "noteNumber": note.get("noteNumber") or "",
	             "action": "status_converted", "actionLabel": "تحويل الملاحظة إلى مخالفة", "at": now,
	             "byId": user.get("id") or "", "byName": user.get("name") or "النظام",
	             "details": "رقم المخالفة: %s" % (violation.get("number") or "")})
	engine.add_audit(state, {"userId": user.get("id") or "", "userName": user.get("name") or "النظام",
	                         "action": "status_converted", "module": "notes", "collection": "notes",
	                         "recordId": note.get("noteNumber") or "", "details": "تحويل الملاحظة %s إلى المخالفة %s" % (
	                             note.get("noteNumber") or "", violation.get("number") or "")})


def _link_replacement(state, kind, rec, old_id_field, old, user):
	if not old:
		return
	if old.get("status") != "cancelled":
		raise ControlError("يمكن الربط بسجل ملغي فقط — ألغِ السجل القديم أولًا")
	rec["replacesRecordId"] = old.get("id") or ""
	rec["replacesNumber"] = old.get("number") or ""
	rec["replacesDate"] = old.get("violationDate") or old.get("variableDate") or old.get("issueDate") or old.get("date") or ""
	old["replacedById"] = rec.get("id") or ""
	old["replacedByNumber"] = rec.get("number") or ""
	old["replacedByAt"] = _now()
	_log(state, kind, old, "linked_replacement", "ربط بسجل بديل", user,
	     "السجل البديل: %s" % (rec.get("number") or ""))
	_log(state, kind, rec, "created_as_replacement", "سجل بديل", user,
	     "بديل عن: %s" % (old.get("number") or ""))


def create_record(ctx, kind, body):
	kind = _kind(kind)
	if not _can(kind, ctx.user, "add"):
		raise ControlError("لا تملك صلاحية إضافة سجلات في هذه النافذة", 403)
	body = body or {}
	spec = _spec(kind)
	with transaction(ctx) as state:
		now = _now()
		rec = {"id": uid(spec["logPrefix"]), "createdAt": now, "createdById": ctx.user.get("id") or "",
		       "createdByName": ctx.user.get("name") or "", "updatedAt": now}
		if kind == "violations":
			fields, note = _prepare_violation(state, body, ctx.user)
			rec.update(fields)
			rec.update({"status": "pending_signature", "statusLabel": STATUS_MAPS[kind]["pending_signature"],
			            "signatureStatus": "pending", "signatureLabel": SIGNATURE_LABELS["pending"],
			            "signedAt": "", "signedByName": "", "refusedAt": "", "refusedByName": "",
			            "refusalWitness": "", "refusalNote": "", "approvedById": "", "approvedByName": "",
			            "approvedAt": "", "variableId": "", "variableNumber": "", "variableLink": "",
			            "cancelledAt": "", "cancelledById": "", "cancelledByName": "", "cancelReason": "",
			            "archived": False, "locked": False, "replacedById": "", "replacedByNumber": "",
			            "replacedByAt": "", "replacesRecordId": "", "replacesNumber": "", "replacesDate": ""})
			rec["number"], _ = _number_for(state, kind, rec)
			state.setdefault(spec["collection"], []).append(rec)
			_log(state, kind, rec, "create", "إنشاء مخالفة", ctx.user, "الرقم: %s" % rec["number"])
			_audit(state, ctx.user, kind, "create", rec["number"], "إنشاء مخالفة %s" % rec["number"])
			_link_note_to_violation(state, note, rec, ctx.user)
			old_id = str(body.get("replacesViolationId") or rec.get("replacesViolationId") or "").strip()
			if old_id:
				old = find_record(state, kind, old_id)
				if old:
					_link_replacement(state, kind, rec, "replacesViolationId", old, ctx.user)
		elif kind == "variables":
			fields = _prepare_variable(state, body, ctx.user)
			rec.update(fields)
			rec.update({"status": "pending", "statusLabel": STATUS_MAPS[kind]["pending"],
			            "approvedAt": "", "approvedById": "", "approvedByName": "",
			            "calculatedAt": "", "payslipId": "", "linkedAdvanceId": "", "linkedAdvanceNumber": "",
			            "cancelledAt": "", "cancelledById": "", "cancelledByName": "", "cancelReason": "",
			            "archived": False, "locked": False, "replacedById": "", "replacedByNumber": "", "replacedByAt": ""})
			rec["number"], _ = _number_for(state, kind, rec)
			state.setdefault(spec["collection"], []).append(rec)
			_log(state, kind, rec, "create", "إنشاء متغير مالي", ctx.user, "الرقم: %s" % rec["number"])
			_audit(state, ctx.user, kind, "create", rec["number"], "إنشاء متغير مالي %s" % rec["number"])
		elif kind == "circulars":
			fields = _prepare_circular(state, body, ctx.user)
			rec.update(fields)
			rec.update({"status": "pending_signature" if rec.get("requiresSignature") else "active",
			            "statusLabel": STATUS_MAPS[kind]["pending_signature" if rec.get("requiresSignature") else "active"],
			            "acknowledgements": [], "locked": False, "archived": False,
			            "activatedAt": "", "activatedByName": "", "archivedAt": "", "archivedByName": "",
			            "cancelledAt": "", "cancelledById": "", "cancelledByName": "", "cancelReason": "",
			            "replacedById": "", "replacedByNumber": "", "replacedByAt": "",
			            "replacesRecordId": "", "replacesNumber": "", "replacesDate": ""})
			rec["number"], _ = _number_for(state, kind, rec)
			# إلغاء التعميم الذي يشير إليه هذا التعميم تلقائيًا (مع بقائه في الأرشيف)
			cancels = str(rec.get("cancelsCircularNumber") or "").strip()
			old = _find_by_number(state, "circulars", cancels) if cancels else None
			if old:
				if old.get("status") == "cancelled":
					raise ControlError("التعميم الذي يُلغى ملغي مسبقًا")
				old.update({"status": "cancelled", "statusLabel": STATUS_MAPS[kind]["cancelled"], "archived": True,
				            "locked": True, "cancelledAt": now, "cancelledById": ctx.user.get("id") or "",
				            "cancelledByName": ctx.user.get("name") or "",
				            "cancelReason": "ألغي بالتعميم الجديد %s" % rec["number"],
				            "replacedById": rec["id"], "replacedByNumber": rec["number"], "replacedByAt": now})
				rec["replacesRecordId"] = old.get("id") or ""
				rec["replacesNumber"] = old.get("number") or ""
				rec["replacesDate"] = old.get("issueDate") or ""
				_log(state, kind, old, "cancelled_by_new", "إلغاء بالتعميم الجديد", ctx.user,
				     "التعميم الجديد: %s" % rec["number"])
			state.setdefault(spec["collection"], []).append(rec)
			_log(state, kind, rec, "create", "إصدار تعميم", ctx.user, "الرقم: %s" % rec["number"])
			_audit(state, ctx.user, kind, "create", rec["number"], "إصدار تعميم %s" % rec["number"])
			_queue_circular_messages(state, ctx.user, rec)
		elif kind == "incentives":
			fields = _prepare_incentive(state, body, ctx.user)
			rec.update(fields)
			rec.update({"status": "pending", "statusLabel": STATUS_MAPS[kind]["pending"],
			            "approvedAt": "", "approvedById": "", "approvedByName": "",
			            "rejectedAt": "", "rejectedById": "", "rejectedByName": "", "rejectReason": "",
			            "cancelledAt": "", "cancelledById": "", "cancelledByName": "", "cancelReason": "",
			            "paidInPayslip": False, "payslipId": "", "locked": False,
			            "replacedById": "", "replacedByNumber": "", "replacedByAt": ""})
			rec["number"], _ = _number_for(state, kind, rec)
			state.setdefault(spec["collection"], []).append(rec)
			_log(state, kind, rec, "create", "إنشاء حافز/مكافأة", ctx.user, "الرقم: %s" % rec["number"])
			_audit(state, ctx.user, kind, "create", rec["number"], "إنشاء حافز/مكافأة %s" % rec["number"])
		result = serialize_record(state, kind, rec, ctx.user, include_log=True)
	return result


# ───────────────────────── التعديل ─────────────────────────
def _editable(kind, rec):
	status = rec.get("status")
	if kind == "violations":
		return status == "pending_signature"
	if kind == "variables":
		return status == "pending"
	if kind == "circulars":
		return status in ("active", "pending_signature")
	if kind == "incentives":
		return status == "pending"
	return False


def update_record(ctx, kind, rec_id, body):
	kind = _kind(kind)
	if not _can(kind, ctx.user, "edit"):
		raise ControlError("لا تملك صلاحية تعديل سجلات هذه النافذة", 403)
	body = body or {}
	blocked = False
	spec = _spec(kind)
	with transaction(ctx) as state:
		rec = find_record(state, kind, rec_id)
		if not rec:
			raise ControlError("السجل غير موجود", 404)
		if kind == "incentives" and rec.get("confidential") and not _can_secret(ctx.user):
			raise ControlError("لا تملك صلاحية الوصول إلى هذا السجل السري", 403)
		if not _editable(kind, rec):
			blocked = True
			_log(state, kind, rec, "locked_edit_blocked", "محاولة تعديل سجل مقفل (مرفوضة)", ctx.user,
			     "محاولة تعديل سجل مقفل/مؤرشف — رُفضت وسُجلت")
			_audit(state, ctx.user, kind, "locked_edit_blocked", rec.get("number") or rec_id,
			       "محاولة تعديل سجل مقفل %s — مرفوضة" % (rec.get("number") or rec_id))
			_notify_admins(state, kind, rec, "محاولة تعديل سجل مقفل",
			               "حاول %s تعديل %s المقفل %s — رُفض التعديل وسُجلت المحاولة" % (
			                   ctx.user.get("name") or "", spec["label"], rec.get("number") or ""))
		else:
			if kind == "violations":
				fields, note = _prepare_violation(state, body, ctx.user, existing=rec)
				old_degree = rec.get("degreeId")
				old_note_id = rec.get("noteId") or ""
				rec.update(fields)
				if fields.get("degreeId") != old_degree:
					rec["degreeName"] = fields.get("degreeName")
				_log(state, kind, rec, "update", "تعديل مسودة مخالفة", ctx.user, "تحديث بيانات المخالفة")
				_audit(state, ctx.user, kind, "update", rec.get("number") or rec_id,
				       "تعديل المخالفة %s" % (rec.get("number") or ""))
				if note and old_note_id != note.get("id"):
					_link_note_to_violation(state, note, rec, ctx.user)
			elif kind == "variables":
				fields = _prepare_variable(state, body, ctx.user, existing=rec)
				rec.update(fields)
				_log(state, kind, rec, "update", "تعديل متغير مالي", ctx.user, "تحديث بيانات المتغير")
				_audit(state, ctx.user, kind, "update", rec.get("number") or rec_id,
				       "تعديل المتغير المالي %s" % (rec.get("number") or ""))
			elif kind == "circulars":
				fields = _prepare_circular(state, body, ctx.user, existing=rec)
				rec.update(fields)
				_log(state, kind, rec, "update", "تعديل تعميم", ctx.user, "تحديث بيانات التعميم")
				_audit(state, ctx.user, kind, "update", rec.get("number") or rec_id,
				       "تعديل التعميم %s" % (rec.get("number") or ""))
			elif kind == "incentives":
				fields = _prepare_incentive(state, body, ctx.user, existing=rec)
				rec.update(fields)
				_log(state, kind, rec, "update", "تعديل حافز/مكافأة", ctx.user, "تحديث بيانات الحافز")
				_audit(state, ctx.user, kind, "update", rec.get("number") or rec_id,
				       "تعديل الحافز %s" % (rec.get("number") or ""))
			rec["updatedAt"] = _now()
			rec["updatedByName"] = ctx.user.get("name") or ""
			result = serialize_record(state, kind, rec, ctx.user, include_log=True)
	if blocked:
		raise ControlError("السجل مقفل ولا يمكن تعديله — استخدم الإجراءات المعتمدة أو الإلغاء مع السبب", 409)
	return result


# ───────────────────────── الإجراءات ─────────────────────────
def _reason_text(body):
	code = str((body or {}).get("reasonCode") or "").strip()
	reason = next((r for r in CANCEL_REASONS if r["code"] == code), None)
	text = str((body or {}).get("reasonText") or (body or {}).get("reason") or "").strip()[:1000]
	if reason and not text and code not in ("other", "admin_decision"):
		text = reason["label"]
	if len(text) < 3:
		raise ControlError("سبب الإلغاء مطلوب (اكتب السبب)")
	return text


def _queue_circular_messages(state, user, circ):
	emps = _circular_targets(state, circ)
	settings = state.get("settings") or {}
	sender = (settings.get("notes") or {}).get("smsSenderName") or "TShahathiEx"
	body = "%s: صدر تعميم جديد رقم %s — %s" % (sender, circ.get("number") or "", circ.get("title") or "")
	for emp in emps[:300]:
		_queue_message(state, user, "circular_issued", body, "circulars", circ,
		               recipient=_employee_recipient(state, emp), link="")


def action_record(ctx, kind, rec_id, action, body):
	kind = _kind(kind)
	body = body or {}
	spec = _spec(kind)
	if not _can(kind, ctx.user, "edit"):
		raise ControlError("لا تملك صلاحية تنفيذ هذا الإجراء", 403)
	action = str(action or "").strip().lower()
	message = "تم تنفيذ الإجراء"
	extra = {}
	with transaction(ctx) as state:
		rec = find_record(state, kind, rec_id)
		if not rec:
			raise ControlError("السجل غير موجود", 404)
		if kind == "incentives" and rec.get("confidential") and not _can_secret(ctx.user):
			raise ControlError("لا تملك صلاحية الوصول إلى هذا السجل السري", 403)
		now = _now()
		if action == "cancel":
			if rec.get("status") == "cancelled":
				raise ControlError("السجل ملغي مسبقًا", 409)
			if kind == "variables" and rec.get("status") == "calculated":
				raise ControlError("المتغير انحسب في الراتب ومقفل — صحح بمتغير جديد في الشهر التالي", 409)
			if kind == "incentives" and rec.get("paidInPayslip"):
				raise ControlError("الحافز انحسب في كشف الراتب ومقفل", 409)
			text = _reason_text(body)
			rec.update({"status": "cancelled", "statusLabel": STATUS_MAPS[kind]["cancelled"],
			            "archived": True, "locked": True, "cancelledAt": now,
			            "cancelledById": ctx.user.get("id") or "", "cancelledByName": ctx.user.get("name") or "",
			            "cancelReason": text, "updatedAt": now})
			if kind == "variables" and rec.get("linkedAdvanceId"):
				adv = next((a for a in state.get("advances") or [] if a.get("id") == rec.get("linkedAdvanceId")), None)
				if adv:
					adv.update({"status": "closed", "remainingAmount": 0,
					            "notes": "%s — ألغيت السلفة مع المتغير %s" % (adv.get("notes") or "", rec.get("number") or "")})
			_log(state, kind, rec, "cancel", "إلغاء السجل", ctx.user, "السبب: %s" % text)
			_audit(state, ctx.user, kind, "cancel_%s" % kind[:-1], rec.get("number") or rec_id,
			       "إلغاء %s %s — %s" % (spec["label"], rec.get("number") or "", text))
			message = "تم إلغاء السجل ونقله إلى الأرشيف المغلق"
		elif kind == "violations" and action == "sign":
			if rec.get("status") == "cancelled":
				raise ControlError("المخالفة ملغاة", 409)
			rec.update({"status": "signed_archived", "statusLabel": STATUS_MAPS[kind]["signed_archived"],
			            "signatureStatus": "signed", "signatureLabel": SIGNATURE_LABELS["signed"],
			            "signedAt": now, "signedByName": ctx.user.get("name") or "",
			            "locked": True, "updatedAt": now})
			_log(state, kind, rec, "sign", "توقيع المخالفة وأرشفتها", ctx.user, "تم تسجيل التوقيع")
			_audit(state, ctx.user, kind, "sign_violation", rec.get("number") or rec_id,
			       "توقيع المخالفة %s وأرشفتها" % (rec.get("number") or ""))
			message = "تم تسجيل التوقيع وأرشفة المخالفة"
		elif kind == "violations" and action == "refuse":
			if rec.get("status") == "cancelled":
				raise ControlError("المخالفة ملغاة", 409)
			rec.update({"status": "refused_signature", "statusLabel": STATUS_MAPS[kind]["refused_signature"],
			            "signatureStatus": "refused", "signatureLabel": SIGNATURE_LABELS["refused"],
			            "refusedAt": now, "refusedByName": ctx.user.get("name") or "",
			            "refusalWitness": str(body.get("witness") or "").strip()[:160],
			            "refusalNote": str(body.get("note") or "").strip()[:1000],
			            "updatedAt": now})
			_log(state, kind, rec, "refuse", "رفض التوقيع", ctx.user,
			     "شاهد: %s — %s" % (rec.get("refusalWitness") or "—", rec.get("refusalNote") or ""))
			_audit(state, ctx.user, kind, "refuse_violation", rec.get("number") or rec_id,
			       "رفض توقيع المخالفة %s" % (rec.get("number") or ""))
			emp = _employee(state, rec.get("employeeId"))
			sender = ((state.get("settings") or {}).get("notes") or {}).get("smsSenderName") or "TShahathiEx"
			msg = _queue_message(state, ctx.user, "violation_refused",
			                     "%s: المخالفة %s — تم تسجيل رفض التوقيع. راجع الموارد البشرية." % (
			                         sender, rec.get("number") or ""),
			                     kind, rec, recipient=_employee_recipient(state, emp))
			extra["delivery"] = msg
			extra["gateway"] = {"connected": False, "sender": sender, "label": GATEWAY_LABEL}
			message = "تم تسجيل رفض التوقيع. لم تُرسل رسالة SMS: %s." % GATEWAY_LABEL
		elif kind == "violations" and action == "activate":
			if rec.get("status") == "cancelled":
				raise ControlError("المخالفة ملغاة", 409)
			rec.update({"status": "active", "statusLabel": STATUS_MAPS[kind]["active"],
			            "approvedById": ctx.user.get("id") or "", "approvedByName": ctx.user.get("name") or "",
			            "approvedAt": now, "updatedAt": now})
			_log(state, kind, rec, "activate", "اعتماد المخالفة سارية", ctx.user, "اعتمدها %s" % (ctx.user.get("name") or ""))
			_audit(state, ctx.user, kind, "activate_violation", rec.get("number") or rec_id,
			       "اعتماد المخالفة %s سارية" % (rec.get("number") or ""))
			message = "المخالفة سارية الآن"
		elif kind == "violations" and action == "create_variable":
			if rec.get("status") == "cancelled":
				raise ControlError("المخالفة ملغاة", 409)
			if rec.get("variableId"):
				raise ControlError("توجد مخالفة مالية مرتبطة مسبقًا: %s" % (rec.get("variableNumber") or ""), 409)
			amount = body.get("amount") if body.get("amount") not in (None, "") else rec.get("deductionAmount")
			try:
				amount = round2(float(amount))
			except Exception:
				raise ControlError("أدخل قيمة الخصم المالي أولًا")
			if amount <= 0:
				raise ControlError("قيمة الخصم المالي يجب أن تكون أكبر من صفر")
			vtype = next((t for t in state.get("variableTypes") or []
			              if t.get("active") is not False and (t.get("name") or "") == "خصم مخالفة"), None)
			if not vtype:
				vtype = {"id": "vt_violation", "name": "خصم مخالفة", "direction": "deduction", "linkKind": "violation"}
			now_dt = datetime.now()
			month = int(num(body.get("salaryMonth"), now_dt.month)) or now_dt.month
			year = int(num(body.get("salaryYear"), now_dt.year)) or now_dt.year
			var_fields = {
				**_emp_fields(state, _employee(state, rec.get("employeeId"))),
				"variableDate": today_iso(), "salaryMonth": month, "salaryYear": year,
				"typeId": vtype.get("id") or "", "typeName": vtype.get("name") or "خصم مخالفة",
				"direction": "deduction", "directionLabel": "خصم", "amount": amount,
				"currency": (state.get("settings") or {}).get("currency") or "ر.ي",
				"violationNumber": rec.get("number") or "", "noteNumber": rec.get("noteNumber") or "",
				"reason": "خصم مالي بسبب المخالفة %s — %s" % (rec.get("number") or "", rec.get("degreeName") or ""),
				"isAdvance": False, "monthlyPayment": None, "remainingAmount": None,
				"attachments": [], "videoImage": None, "audioTranscript": "", "videoUrl": "", "videoLocation": "",
			}
			var_rec = {"id": uid("var_"), "createdAt": now, "createdById": ctx.user.get("id") or "",
			           "createdByName": ctx.user.get("name") or "", "updatedAt": now, **var_fields,
			           "status": "pending", "statusLabel": STATUS_MAPS["variables"]["pending"],
			           "approvedAt": "", "approvedById": "", "approvedByName": "", "calculatedAt": "",
			           "payslipId": "", "linkedAdvanceId": "", "linkedAdvanceNumber": "",
			           "cancelledAt": "", "cancelledById": "", "cancelledByName": "", "cancelReason": "",
			           "archived": False, "locked": False}
			var_rec["number"], _ = _number_for(state, "variables", var_rec)
			state.setdefault("financialVariables", []).append(var_rec)
			rec.update({"variableId": var_rec["id"], "variableNumber": var_rec["number"],
			            "variableLink": "#/compensation?tab=variables", "updatedAt": now})
			_log(state, "variables", var_rec, "create", "إنشاء متغير خصم مخالفة", ctx.user,
			     "مرتبط بالمخالفة %s" % (rec.get("number") or ""))
			_log(state, kind, rec, "create_variable", "إنشاء خصم مالي مرتبط", ctx.user,
			     "رقم المتغير: %s" % var_rec["number"])
			_audit(state, ctx.user, kind, "create_variable", rec.get("number") or rec_id,
			       "إنشاء متغير خصم %s مرتبط بالمخالفة %s" % (var_rec["number"], rec.get("number") or ""))
			extra["variable"] = serialize_record(state, "variables", var_rec, ctx.user)
			message = "تم إنشاء المتغير المالي %s بحالة بانتظار الاعتماد" % var_rec["number"]
		elif kind == "variables" and action == "approve":
			if rec.get("status") != "pending":
				raise ControlError("يمكن اعتماد متغير بانتظار الاعتماد فقط", 409)
			rec.update({"status": "approved", "statusLabel": STATUS_MAPS[kind]["approved"],
			            "approvedAt": now, "approvedById": ctx.user.get("id") or "",
			            "approvedByName": ctx.user.get("name") or "", "updatedAt": now})
			if rec.get("isAdvance"):
				adv = {
					"id": uid("adv_"), "employeeId": rec.get("employeeId"),
					"employeeName": rec.get("employeeName"), "branchId": rec.get("branchId"),
					"totalAmount": rec.get("amount"), "monthlyDeduction": rec.get("monthlyPayment"),
					"remainingAmount": rec.get("amount"), "startDate": rec.get("variableDate") or today_iso(),
					"status": "active", "notes": "سلفة من المتغير المالي %s" % (rec.get("number") or ""),
					"variableId": rec.get("id"), "variableNumber": rec.get("number") or "",
					"createdBy": ctx.user.get("name") or "", "createdAt": now,
				}
				state.setdefault("advances", []).append(adv)
				rec.update({"linkedAdvanceId": adv["id"], "linkedAdvanceNumber": rec.get("number") or ""})
				_log(state, kind, rec, "advance_created", "إنشاء سلفة من المتغير", ctx.user,
				     "القسط الشهري: %s" % rec.get("monthlyPayment"))
			emp = _employee(state, rec.get("employeeId"))
			sender = ((state.get("settings") or {}).get("notes") or {}).get("smsSenderName") or "TShahathiEx"
			link_text = rec.get("violationNumber") or rec.get("noteNumber") or ""
			msg = _queue_message(state, ctx.user, "variable_approved",
			                     "%s: تم اعتماد %s — النوع: %s — المبلغ: %s %s — شهر الراتب: %s/%s — المرجع: %s" % (
			                         sender, rec.get("directionLabel") or "", rec.get("typeName") or "",
			                         rec.get("amount"), rec.get("currency") or "", rec.get("salaryMonth"),
			                         rec.get("salaryYear"), link_text),
			                     kind, rec, recipient=_employee_recipient(state, emp))
			extra["delivery"] = msg
			extra["gateway"] = {"connected": False, "sender": sender, "label": GATEWAY_LABEL}
			_log(state, kind, rec, "approve", "اعتماد متغير مالي", ctx.user, "اعتمده %s" % (ctx.user.get("name") or ""))
			_audit(state, ctx.user, kind, "approve_variable", rec.get("number") or rec_id,
			       "اعتماد المتغير المالي %s — لم تُرسل SMS (البوابة غير متصلة)" % (rec.get("number") or ""))
			message = "تم اعتماد المتغير المالي. لم تُرسل رسالة SMS: %s." % GATEWAY_LABEL
		elif kind == "circulars" and action == "activate":
			if rec.get("status") not in ("pending_signature", "active"):
				raise ControlError("لا يمكن تفعيل تعميم ملغي أو مؤرشف", 409)
			rec.update({"status": "active", "statusLabel": STATUS_MAPS[kind]["active"],
			            "activatedAt": now, "activatedByName": ctx.user.get("name") or "", "updatedAt": now})
			_log(state, kind, rec, "activate", "تفعيل التعميم ساري", ctx.user, "التعميم ساري الآن")
			_audit(state, ctx.user, kind, "activate_circular", rec.get("number") or rec_id,
			       "تفعيل التعميم %s ساري" % (rec.get("number") or ""))
			message = "التعميم ساري الآن"
		elif kind == "circulars" and action == "archive":
			if rec.get("status") == "cancelled":
				raise ControlError("التعميم ملغي — موجود في الأرشيف المغلق", 409)
			rec.update({"status": "archived", "statusLabel": STATUS_MAPS[kind]["archived"],
			            "archived": True, "locked": True, "archivedAt": now,
			            "archivedByName": ctx.user.get("name") or "", "updatedAt": now})
			_log(state, kind, rec, "archive", "أرشفة التعميم", ctx.user, "نُقل إلى الأرشيف")
			_audit(state, ctx.user, kind, "archive_circular", rec.get("number") or rec_id,
			       "أرشفة التعميم %s" % (rec.get("number") or ""))
			message = "تمت أرشفة التعميم"
		elif kind == "incentives" and action == "approve":
			if rec.get("status") != "pending":
				raise ControlError("يمكن اعتماد حافز بانتظار الاعتماد فقط", 409)
			if rec.get("confidential") and not _can_secret(ctx.user):
				raise ControlError("الحافز الخاص السري لا يعتمده إلا المخول بذلك", 403)
			rec.update({"status": "approved", "statusLabel": STATUS_MAPS[kind]["approved"],
			            "approvedAt": now, "approvedById": ctx.user.get("id") or "",
			            "approvedByName": ctx.user.get("name") or "", "updatedAt": now})
			emp = _employee(state, rec.get("employeeId"))
			sender = ((state.get("settings") or {}).get("notes") or {}).get("smsSenderName") or "TShahathiEx"
			msg = _queue_message(state, ctx.user, "incentive_approved",
			                     "%s: تم اعتماد مبلغ %s لشهر %s/%s" % (
			                         sender, rec.get("amount"), rec.get("month"), rec.get("year")),
			                     kind, rec, recipient=_employee_recipient(state, emp))
			extra["delivery"] = msg
			extra["gateway"] = {"connected": False, "sender": sender, "label": GATEWAY_LABEL}
			_log(state, kind, rec, "approve", "اعتماد حافز/مكافأة", ctx.user, "اعتمده %s" % (ctx.user.get("name") or ""))
			_audit(state, ctx.user, kind, "approve_incentive", rec.get("number") or rec_id,
			       "اعتماد الحافز %s — لم تُرسل SMS (البوابة غير متصلة)" % (rec.get("number") or ""))
			message = "تم اعتماد الحافز. لم تُرسل رسالة SMS: %s." % GATEWAY_LABEL
		elif kind == "incentives" and action == "reject":
			if rec.get("status") != "pending":
				raise ControlError("يمكن رفض حافز بانتظار الاعتماد فقط", 409)
			reason = str(body.get("reason") or "").strip()
			if len(reason) < 3:
				raise ControlError("سبب الرفض مطلوب")
			rec.update({"status": "rejected", "statusLabel": STATUS_MAPS[kind]["rejected"],
			            "rejectedAt": now, "rejectedById": ctx.user.get("id") or "",
			            "rejectedByName": ctx.user.get("name") or "", "rejectReason": reason[:1000],
			            "updatedAt": now})
			_log(state, kind, rec, "reject", "رفض حافز/مكافأة", ctx.user, "السبب: %s" % reason)
			_audit(state, ctx.user, kind, "reject_incentive", rec.get("number") or rec_id,
			       "رفض الحافز %s — %s" % (rec.get("number") or "", reason))
			message = "تم رفض الحافز"
		else:
			raise ControlError("الإجراء المطلوب غير مدعوم", 400)
		rec["updatedByName"] = ctx.user.get("name") or ""
		result = serialize_record(state, kind, rec, ctx.user, include_log=True)
	out = {"data": result, "message": message}
	out.update(extra)
	return out


# ───────────────────────── الحذف الممنوع ─────────────────────────
def delete_record(ctx, kind, rec_id):
	kind = _kind(kind)
	if not _can(kind, ctx.user, "edit"):
		raise ControlError("لا تملك صلاحية لهذا الإجراء", 403)
	spec = _spec(kind)
	missing = False
	with transaction(ctx) as state:
		rec = find_record(state, kind, rec_id)
		if not rec:
			missing = True
		else:
			_log(state, kind, rec, "delete_blocked", "محاولة حذف نهائي (مرفوضة)", ctx.user,
			     "ممنوع الحذف النهائي — استخدم الإلغاء مع تسجيل السبب")
			_audit(state, ctx.user, kind, "delete_blocked", rec.get("number") or rec_id,
			       "محاولة حذف %s %s نهائيًا — مرفوضة" % (spec["label"], rec.get("number") or rec_id))
			_notify_admins(state, kind, rec, "محاولة حذف سجل نهائيًا",
			               "حاول %s حذف %s %s نهائيًا — الحذف ممنوع، استخدم الإلغاء مع السبب" % (
			                   ctx.user.get("name") or "", spec["label"], rec.get("number") or ""))
	if missing:
		raise ControlError("السجل غير موجود", 404)
	raise ControlError("لا يمكن الحذف النهائي — استخدم الإلغاء مع تسجيل السبب", 403)


# ───────────────────────── القراءة والعرض ─────────────────────────
def _circular_matches_employee(state, circ, emp):
	atype = circ.get("audienceType") or "all_branches"
	if atype in ("all_branches", "transfers"):
		return True
	if atype == "branch":
		return emp.get("branchId") == circ.get("audienceBranchId")
	if atype == "fund":
		return (_branch_name(state, emp.get("branchId")) == circ.get("audienceFundName")
		        or emp.get("branchId") == circ.get("audienceBranchId"))
	if atype == "employee":
		return emp.get("id") == circ.get("audienceEmployeeId")
	return False


def _circular_targets(state, circ):
	emps = []
	for emp in state.get("employees") or []:
		if emp.get("status") == "terminated":
			continue
		if _circular_matches_employee(state, circ, emp):
			emps.append(emp)
	emps.sort(key=lambda e: str(e.get("name") or ""))
	return emps


def _log_for(state, kind, rec_id):
	rows = [l for l in state.get("controlLog") or [] if l.get("kind") == kind and l.get("recordId") == rec_id]
	return list(reversed(rows))


def serialize_record(state, kind, rec, user=None, include_log=False, include_targets=False):
	item = dict(rec)
	spec = _spec(kind)
	item["kind"] = kind
	status_map = STATUS_MAPS.get(kind, {})
	item["statusLabel"] = status_map.get(rec.get("status"), rec.get("statusLabel") or rec.get("status") or "")
	if kind in ("violations", "variables", "incentives"):
		emp = _employee(state, rec.get("employeeId"))
		if emp:
			item["employeeName"] = emp.get("name") or item.get("employeeName") or ""
			item["employeeNumber"] = emp.get("employeeNumber") or item.get("employeeNumber") or ""
			item["branchId"] = emp.get("branchId") or item.get("branchId") or ""
			item["branchName"] = _branch_name(state, item.get("branchId")) or item.get("branchName") or ""
			item["fundName"] = _branch_name(state, item.get("branchId")) or item.get("fundName") or ""
			item["jobTitle"] = emp.get("jobTitle") or item.get("jobTitle") or ""
		item["branchName"] = item.get("branchName") or _branch_name(state, item.get("branchId"))
	ev = _evidence(rec)
	item["evidenceKeys"] = ev["keys"]
	item["hasEvidence"] = ev["hasEvidence"]
	item["locked"] = bool(rec.get("locked")) or not _editable(kind, rec)
	if kind == "violations":
		degree = find_type(state, "violations", rec.get("degreeId"))
		if degree:
			item["degreeName"] = degree.get("name") or item.get("degreeName") or ""
			item["degreeDeduction"] = bool(degree.get("deduction"))
			item["degreeSuspension"] = bool(degree.get("suspension"))
			item["degreeWarning"] = bool(degree.get("warning"))
			item["degreeActive"] = degree.get("active") is not False
		item["signatureLabel"] = SIGNATURE_LABELS.get(rec.get("signatureStatus"), rec.get("signatureStatus") or "")
		prev = [v for v in state.get("violations") or []
		        if v.get("id") != rec.get("id") and v.get("employeeId") == rec.get("employeeId")
		        and v.get("status") != "cancelled"]
		prev.sort(key=lambda v: (v.get("violationDate") or "", v.get("createdAt") or ""))
		item["previousCount"] = len(prev)
		item["previous"] = [{"number": v.get("number") or "", "date": v.get("violationDate") or "",
		                     "degreeName": v.get("degreeName") or ""} for v in prev[-6:]]
		warn = None
		if rec.get("degreeWarning") or rec.get("warningEndDate"):
			end = rec.get("warningEndDate") or ""
			if end and rec.get("status") == "active":
				days_left = (datetime.strptime(end, "%Y-%m-%d").date() - datetime.now().date()).days
				warn = "expired" if days_left < 0 else ("soon" if days_left <= 30 else "ok")
				item["warningDaysLeft"] = days_left
		item["warningAlert"] = warn
		can_edit = _can(kind, user, "edit") if user else False
		item["can"] = {
			"view": True, "add": _can(kind, user, "add") if user else False,
			"edit": can_edit and rec.get("status") == "pending_signature",
			"sign": can_edit and rec.get("status") not in ("cancelled", "signed_archived"),
			"refuse": can_edit and rec.get("status") not in ("cancelled", "refused_signature"),
			"activate": can_edit and rec.get("status") not in ("cancelled", "active"),
			"cancel": can_edit and rec.get("status") != "cancelled",
			"createVariable": can_edit and rec.get("status") == "active" and bool(degree.get("deduction") if degree else rec.get("degreeDeduction"))
			                   and not rec.get("variableId"),
			"delete": False,
		}
		item["canCreateVariable"] = item["can"]["createVariable"]
	elif kind == "variables":
		vtype = find_type(state, "variables", rec.get("typeId"))
		if vtype:
			item["typeName"] = vtype.get("name") or item.get("typeName") or ""
			item["typeDirection"] = vtype.get("direction") or ""
			item["typeActive"] = vtype.get("active") is not False
		item["directionLabel"] = "إضافة" if rec.get("direction") == "addition" else "خصم"
		can_edit = _can(kind, user, "edit") if user else False
		item["can"] = {
			"view": True, "add": _can(kind, user, "add") if user else False,
			"edit": can_edit and rec.get("status") == "pending",
			"approve": can_edit and rec.get("status") == "pending",
			"cancel": can_edit and rec.get("status") in ("pending", "approved"),
			"delete": False,
		}
	elif kind == "circulars":
		ctype = find_type(state, "circulars", rec.get("typeId"))
		if ctype:
			item["typeName"] = ctype.get("name") or item.get("typeName") or ""
			item["typeActive"] = ctype.get("active") is not False
		item["audienceLabel"] = AUDIENCE_LABELS.get(rec.get("audienceType"), rec.get("audienceLabel") or "")
		acks = list(rec.get("acknowledgements") or [])
		item["ackCount"] = len(acks)
		item["signedCount"] = len([a for a in acks if a.get("method") == "signed"])
		if include_targets:
			targets = _circular_targets(state, rec)
			ack_by_emp = {a.get("employeeId"): a for a in acks}
			item["targets"] = [{
				"employeeId": e.get("id"), "employeeName": e.get("name") or "",
				"employeeNumber": e.get("employeeNumber") or "",
				"branchName": _branch_name(state, e.get("branchId")),
				"ackAt": (ack_by_emp.get(e.get("id")) or {}).get("at") or "",
				"ackMethod": (ack_by_emp.get(e.get("id")) or {}).get("method") or "",
				"acked": bool(ack_by_emp.get(e.get("id"))),
				"signed": (ack_by_emp.get(e.get("id")) or {}).get("method") == "signed",
			} for e in targets]
			item["targetCount"] = len(targets)
		else:
			item["targetCount"] = len(_circular_targets(state, rec))
		item["cancelledByName"] = rec.get("cancelledByName") or ""
		can_edit = _can(kind, user, "edit") if user else False
		item["can"] = {
			"view": True, "add": _can(kind, user, "add") if user else False,
			"edit": can_edit and rec.get("status") in ("active", "pending_signature"),
			"activate": can_edit and rec.get("status") == "pending_signature",
			"archive": can_edit and rec.get("status") in ("active", "pending_signature"),
			"cancel": can_edit and rec.get("status") in ("active", "pending_signature", "archived"),
			"delete": False,
		}
	elif kind == "incentives":
		itype = find_type(state, "incentives", rec.get("typeId"))
		if itype:
			item["typeName"] = itype.get("name") or item.get("typeName") or item.get("type") or ""
			item["confidential"] = bool(itype.get("confidential")) or bool(rec.get("confidential"))
			item["typeActive"] = itype.get("active") is not False
		can_edit = _can(kind, user, "edit") if user else False
		secret = _can_secret(user)
		item["can"] = {
			"view": True, "add": _can(kind, user, "add") if user else False,
			"edit": can_edit and rec.get("status") == "pending" and (secret or not item.get("confidential")),
			"approve": can_edit and rec.get("status") == "pending" and (secret or not item.get("confidential")),
			"reject": can_edit and rec.get("status") == "pending" and (secret or not item.get("confidential")),
			"cancel": can_edit and rec.get("status") in ("pending", "approved") and (secret or not item.get("confidential")),
			"delete": False,
		}
	if include_log:
		item["log"] = _log_for(state, kind, rec.get("id"))
	return item


def detail(state, user, kind, rec_id):
	kind = _kind(kind)
	if not _can(kind, user, "view"):
		raise ControlError("لا تملك صلاحية عرض هذه النافذة", 403)
	rec = find_record(state, kind, rec_id)
	if not rec:
		raise ControlError("السجل غير موجود", 404)
	if kind == "incentives" and rec.get("confidential") and not _can_secret(user):
		raise ControlError("لا تملك صلاحية الوصول إلى هذا السجل السري", 403)
	return serialize_record(state, kind, rec, user, include_log=True, include_targets=(kind == "circulars"))


def _matches(kind, rec, params):
	for key in ("employeeId", "branchId", "status", "typeId", "degreeId", "direction"):
		value = str(params.get(key) or "").strip()
		if value and str(rec.get(key) or "") != value:
			return False
	from_date = str(params.get("from") or "").strip()[:10]
	to_date = str(params.get("to") or "").strip()[:10]
	date_field = {"violations": "violationDate", "variables": "variableDate", "circulars": "issueDate",
	              "incentives": "date"}.get(kind, "createdAt")
	day = str(rec.get(date_field) or "")[:10]
	if from_date and day < from_date:
		return False
	if to_date and day > to_date:
		return False
	if kind == "variables":
		if params.get("salaryMonth") and num(rec.get("salaryMonth")) != num(params.get("salaryMonth")):
			return False
		if params.get("salaryYear") and num(rec.get("salaryYear")) != num(params.get("salaryYear")):
			return False
	if kind == "incentives":
		if params.get("month") and num(rec.get("month")) != num(params.get("month")):
			return False
		if params.get("year") and num(rec.get("year")) != num(params.get("year")):
			return False
	q = str(params.get("q") or "").strip().lower()
	if q:
		hay = " ".join(str(rec.get(k) or "") for k in (
			"number", "employeeName", "employeeNumber", "typeName", "degreeName", "description", "penalty",
			"noteNumber", "violationNumber", "circularNumber", "reason", "title", "body", "articleRef",
			"directiveBy", "directiveText", "issuedByName", "cancelReason",
		)).lower()
		if q not in hay:
			return False
	return True


def summary_counts(state, kind, user=None):
	rows = state.get(_spec(kind)["collection"]) or []
	if kind == "violations":
		soon = len([r for r in rows if r.get("status") == "active" and r.get("warningEndDate")
		            and 0 <= (datetime.strptime(r["warningEndDate"], "%Y-%m-%d").date() - datetime.now().date()).days <= 30])
		expired = len([r for r in rows if r.get("status") == "active" and r.get("warningEndDate")
		               and (datetime.strptime(r["warningEndDate"], "%Y-%m-%d").date() - datetime.now().date()).days < 0])
		return {
			"total": len(rows), "active": len([r for r in rows if r.get("status") != "cancelled"]),
			"pending_signature": len([r for r in rows if r.get("status") == "pending_signature"]),
			"effective": len([r for r in rows if r.get("status") == "active"]),
			"signed": len([r for r in rows if r.get("status") == "signed_archived"]),
			"refused": len([r for r in rows if r.get("status") == "refused_signature"]),
			"cancelled": len([r for r in rows if r.get("status") == "cancelled"]),
			"warningSoon": soon, "warningExpired": expired,
		}
	if kind == "variables":
		active = [r for r in rows if r.get("status") in ("approved", "calculated")]
		return {
			"total": len(rows), "active": len([r for r in rows if r.get("status") != "cancelled"]),
			"pending": len([r for r in rows if r.get("status") == "pending"]),
			"approved": len([r for r in rows if r.get("status") == "approved"]),
			"calculated": len([r for r in rows if r.get("status") == "calculated"]),
			"cancelled": len([r for r in rows if r.get("status") == "cancelled"]),
			"additionsTotal": round2(sum(num(r.get("amount")) for r in active if r.get("direction") == "addition")),
			"deductionsTotal": round2(sum(num(r.get("amount")) for r in active if r.get("direction") != "addition")),
		}
	if kind == "circulars":
		return {
			"total": len(rows), "active": len([r for r in rows if r.get("status") in ("active", "pending_signature")]),
			"activeNow": len([r for r in rows if r.get("status") == "active"]),
			"pending_signature": len([r for r in rows if r.get("status") == "pending_signature"]),
			"archived": len([r for r in rows if r.get("status") == "archived"]),
			"cancelled": len([r for r in rows if r.get("status") == "cancelled"]),
			"acks": sum(len(r.get("acknowledgements") or []) for r in rows),
		}
	secret = _can_secret(user)
	public_rows = [r for r in rows if not r.get("confidential") or secret]
	conf_rows = [r for r in rows if r.get("confidential")]
	return {
		"total": len(public_rows), "active": len([r for r in public_rows if r.get("status") != "cancelled"]),
		"pending": len([r for r in public_rows if r.get("status") == "pending"]),
		"approved": len([r for r in public_rows if r.get("status") == "approved"]),
		"rejected": len([r for r in public_rows if r.get("status") == "rejected"]),
		"cancelled": len([r for r in public_rows if r.get("status") == "cancelled"]),
		"approvedTotal": round2(sum(num(r.get("amount")) for r in public_rows
		                           if r.get("status") == "approved" and not r.get("paidInPayslip"))),
		"confidentialTotal": round2(sum(num(r.get("amount")) for r in conf_rows if r.get("status") == "approved")) if secret else 0,
	}


def list_records(state, user, kind, params):
	kind = _kind(kind)
	if not _can(kind, user, "view"):
		raise ControlError("لا تملك صلاحية عرض هذه النافذة", 403)
	params = params or {}
	scope = str(params.get("scope") or "active").lower()
	rows = list(state.get(_spec(kind)["collection"]) or [])
	if kind == "incentives" and not _can_secret(user):
		rows = [r for r in rows if not r.get("confidential")]
	if scope == "archive":
		if kind in ("violations", "variables", "incentives"):
			rows = [r for r in rows if r.get("status") == "cancelled"]
		elif kind == "circulars":
			rows = [r for r in rows if r.get("status") in ("cancelled", "archived")]
	else:
		if kind in ("violations", "variables", "incentives"):
			rows = [r for r in rows if r.get("status") != "cancelled"]
		elif kind == "circulars":
			rows = [r for r in rows if r.get("status") not in ("cancelled", "archived")]
	rows = [r for r in rows if _matches(kind, r, params)]
	date_field = {"violations": "violationDate", "variables": "variableDate", "circulars": "issueDate",
	              "incentives": "date"}.get(kind, "createdAt")
	rows.sort(key=lambda r: ((r.get(date_field) or ""), (r.get("createdAt") or "")), reverse=True)
	try:
		limit = int(num(params.get("limit"), 0))
		offset = int(num(params.get("offset"), 0))
	except Exception:
		limit, offset = 0, 0
	total = len(rows)
	if offset > 0:
		rows = rows[offset:]
	if limit > 0:
		rows = rows[:limit]
	return {
		"data": [serialize_record(state, kind, r, user) for r in rows],
		"total": total, "counts": summary_counts(state, kind, user), "scope": scope,
	}


def _list_options(state):
	notes_opts = []
	for n in state.get("notes") or []:
		if n.get("noteNumber") and n.get("status") not in ("cancelled", "draft"):
			notes_opts.append({"number": n.get("noteNumber"), "label": "%s — %s — %s" % (
				n.get("noteNumber"), n.get("employeeName") or "", n.get("typeName") or "")})
	notes_opts.sort(key=lambda x: x["number"], reverse=True)
	vios = []
	for v in state.get("violations") or []:
		if v.get("number") and v.get("status") != "cancelled":
			vios.append({"number": v.get("number"), "label": "%s — %s — %s" % (
				v.get("number"), v.get("employeeName") or "", v.get("degreeName") or "")})
	vios.sort(key=lambda x: x["number"], reverse=True)
	cirs = []
	for c in state.get("circulars") or []:
		if c.get("number") and c.get("status") not in ("cancelled",):
			cirs.append({"number": c.get("number"), "label": "%s — %s" % (c.get("number"), c.get("title") or "")})
	cirs.sort(key=lambda x: x["number"], reverse=True)
	return notes_opts[:300], vios[:300], cirs[:300]


def meta(state, user, kind):
	kind = _kind(kind)
	if not _can(kind, user, "view"):
		raise ControlError("لا تملك صلاحية عرض هذه النافذة", 403)
	_fix_state(state)
	types = list_types(state, kind)
	employees = []
	for e in state.get("employees") or []:
		employees.append({
			"id": e.get("id"), "name": e.get("name") or "",
			"employeeNumber": e.get("employeeNumber") or "",
			"branchId": e.get("branchId") or "", "branchName": _branch_name(state, e.get("branchId")),
			"jobTitle": e.get("jobTitle") or "", "status": e.get("status") or "active",
			"fundName": _branch_name(state, e.get("branchId")),
		})
	employees.sort(key=lambda e: str(e.get("name") or ""))
	# [تعديل 2026-12-27] تضمين الملاحظات أيضًا في نموذج الحافز (حقل رقم الملاحظة المرتبط)
	note_opts, vio_opts, cir_opts = _list_options(state) if kind in ("violations", "variables", "circulars", "incentives") else ([], [], [])
	statuses = {"violations": VIOLATION_STATUSES, "variables": VARIABLE_STATUSES,
	            "circulars": CIRCULAR_STATUSES, "incentives": INCENTIVE_STATUSES}[kind]
	alerts = []
	if kind == "violations":
		for v in state.get("violations") or []:
			if v.get("status") == "active" and v.get("warningEndDate"):
				days_left = (datetime.strptime(v["warningEndDate"], "%Y-%m-%d").date() - datetime.now().date()).days
				if days_left <= 30:
					alerts.append({"id": v.get("id"), "number": v.get("number"), "employeeName": v.get("employeeName") or "",
					               "warningEndDate": v.get("warningEndDate"), "daysLeft": days_left,
					               "level": "danger" if days_left < 0 else "warning",
					               "message": ("انتهى الإنذار النهائي — يستحق فصل" if days_left < 0
					                           else "الإنذار النهائي قارب على الانتهاء — متبقٍ %d يوم" % days_left)})
	confidential_total = None
	if kind == "incentives" and _can_secret(user):
		confidential_total = round2(sum(num(r.get("amount")) for r in state.get("incentives") or []
		                                if r.get("confidential") and r.get("status") == "approved"))
	return {
		"kind": kind, "label": _spec(kind)["label"], "module": _spec(kind)["module"],
		"types": [{**t, "active": t.get("active") is not False} for t in types],
		"employees": employees,
		"branches": [{"id": b.get("id"), "name": b.get("name") or ""} for b in state.get("branches") or []],
		"statuses": statuses, "cancelReasons": CANCEL_REASONS, "evidenceTypes": EVIDENCE_TYPES,
		"currencies": CURRENCIES, "audiences": [{"value": k, "label": v} for k, v in AUDIENCE_LABELS.items()],
		"notes": note_opts, "violations": vio_opts, "circulars": cir_opts,
		"alerts": alerts,
		"counts": summary_counts(state, kind, user),
		"canSecret": _can_secret(user), "confidentialTotal": confidential_total,
		"permissions": {
			"view": _can(kind, user, "view"), "add": _can(kind, user, "add"),
			"edit": _can(kind, user, "edit"), "manageTypes": _can(kind, user, "edit"),
			"delete": False, "secret": _can_secret(user),
		},
		"gateway": {"connected": False, "sender": "TShahathiEx", "label": GATEWAY_LABEL,
		            "note": "لا تُرسل رسائل SMS أو واتس الآن؛ تُسجل الرسائل كغير مرسلة إلى حين ربط البوابة."},
		"settings": {"currency": (state.get("settings") or {}).get("currency") or "ر.ي",
		             "companyName": (state.get("settings") or {}).get("companyName") or ""},
		"currentUser": {"id": (user or {}).get("id"), "name": (user or {}).get("name")},
	}


# ───────────────────────── التعميمات للموظف ─────────────────────────
def _serialize_public_circular(state, circ, emp):
	acks = [a for a in circ.get("acknowledgements") or [] if a.get("employeeId") == (emp or {}).get("id")]
	return {
		"id": circ.get("id"), "number": circ.get("number") or "", "title": circ.get("title") or "",
		"body": circ.get("body") or "", "typeName": circ.get("typeName") or "",
		"issueDate": circ.get("issueDate") or "", "startDate": circ.get("startDate") or "",
		"endDate": circ.get("endDate") or "", "issuedByName": circ.get("issuedByName") or "",
		"audienceLabel": AUDIENCE_LABELS.get(circ.get("audienceType"), ""),
		"requiresSignature": bool(circ.get("requiresSignature")), "status": circ.get("status") or "",
		"statusLabel": STATUS_MAPS["circulars"].get(circ.get("status"), ""),
		"attachments": circ.get("attachments") or [], "videoImage": circ.get("videoImage"),
		"audioTranscript": circ.get("audioTranscript") or "", "videoUrl": circ.get("videoUrl") or "",
		"videoLocation": circ.get("videoLocation") or "",
		"acked": bool(acks), "ackAt": (acks[0].get("at") if acks else ""),
		"ackMethod": (acks[0].get("method") if acks else ""),
		"ackCount": len([a for a in circ.get("acknowledgements") or []]),
		"signedCount": len([a for a in circ.get("acknowledgements") or [] if a.get("method") == "signed"]),
		"evidenceKeys": _evidence(circ)["keys"],
	}


def my_circulars(state, user):
	emp_id = (user or {}).get("employeeId") or ""
	emp = _employee(state, emp_id) if emp_id else None
	if not emp:
		return {"data": []}
	rows = []
	for c in state.get("circulars") or []:
		if c.get("status") not in ("active", "pending_signature"):
			continue
		if not _circular_matches_employee(state, c, emp):
			continue
		rows.append(c)
	rows.sort(key=lambda c: ((c.get("issueDate") or ""), (c.get("createdAt") or "")), reverse=True)
	return {"data": [_serialize_public_circular(state, c, emp) for c in rows]}


def ack_circular(ctx, circ_id, body):
	body = body or {}
	emp_id = (ctx.user or {}).get("employeeId") or ""
	emp = _employee(ctx.state, emp_id) if emp_id else None
	if not emp:
		raise ControlError("حسابك غير مرتبط بملف موظف", 400)
	with transaction(ctx) as state:
		circ = find_record(state, "circulars", circ_id)
		if not circ:
			raise ControlError("التعميم غير موجود", 404)
		if circ.get("status") not in ("active", "pending_signature"):
			raise ControlError("التعميم غير متاح حاليًا", 409)
		if not _circular_matches_employee(state, circ, emp):
			raise ControlError("هذا التعميم غير موجه إليك", 403)
		method = "signed" if str(body.get("method") or "").lower() == "signed" else "read"
		acks = circ.setdefault("acknowledgements", [])
		existing = next((a for a in acks if a.get("employeeId") == emp.get("id")), None)
		if not existing:
			acks.append({"id": uid("ca_"), "userId": ctx.user.get("id") or "",
			             "employeeId": emp.get("id") or "", "name": emp.get("name") or "",
			             "at": _now(), "method": method})
			_log(state, "circulars", circ, "ack", "قرأت وفهمت / توقيع", ctx.user,
			     "%s — %s" % (emp.get("name") or "", "توقيع" if method == "signed" else "إقرار قراءة وفهم"))
			_audit(state, ctx.user, "circulars", "ack_circular", circ.get("number") or circ_id,
			       "إقرار الموظف %s بقراءة التعميم %s وفهمه" % (emp.get("name") or "", circ.get("number") or ""))
		elif method == "signed" and existing.get("method") != "signed":
			existing["method"] = "signed"
			existing["signedAt"] = _now()
			_log(state, "circulars", circ, "sign", "توقيع الموظف على التعميم", ctx.user, emp.get("name") or "")
		result = _serialize_public_circular(state, circ, emp)
	out = {"data": result, "message": "تم تسجيل قراءتك وفهمك للتعميم"}
	return out


def file_kind_allowed(state, stored_name, user):
	# تُستخدم للتحقق من صلاحية عرض ملفات المرفقات من واجهة التعميم للموظف
	for kind, spec in KINDS.items():
		for rec in state.get(spec["collection"]) or []:
			candidates = list(rec.get("attachments") or []) + ([rec["videoImage"]] if rec.get("videoImage") else [])
			if any(isinstance(a, dict) and a.get("storedName") == stored_name for a in candidates):
				return kind, rec
	return None, None
