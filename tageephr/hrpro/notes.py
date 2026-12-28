# -*- coding: utf-8 -*-
"""نافذة الملاحظات — توثيق وقائع الموظفين بالأدلة (إيجابية / سلبية / مالية).

[إضافة 2026-12-26] وحدة مستقلة لنافذة «الملاحظات» ضمن نظام Tageep HRMS:
- الملاحظة توثيق فقط، ولا تنشئ خصماً أو مكافأة أو مخالفة تلقائياً.
- الترقيم ثابت عبر جدول تسلسل في قاعدة البيانات (GET_LOCK + LAST_INSERT_ID) لكل سنة.
- المرفقات تُحفظ في private/files/tageephr/notes وتُتحقق فعلياً على الخادم.
- لا يُسمح برفع الفيديو؛ يُسجَّل رابط الفيديو وصورته ومكانه الأصلي فقط.
- الحذف النهائي ممنوع؛ الإلغاء ينقل السجل إلى أرشيف مغلق مع سبب ومن ألغاه.
- SMS والوتس قيد التطوير: تُسجَّل الرسائل كغير مرسلة ولا يُعلن نجاح الإرسال.
"""
from __future__ import annotations

import contextlib
import os
import re
import secrets
from datetime import datetime, timedelta

import frappe

from . import engine, store
from .defaults import DEFAULT_NOTE_SETTINGS, DEFAULT_NOTE_TYPES
from .utils import add_days, date_only, num, round2, today_iso, uid

# ───────────────────────── الثوابت ─────────────────────────
NOTE_STATUSES = [
	{"value": "draft", "label": "مسودة"},
	{"value": "new", "label": "جديدة"},
	{"value": "reviewed", "label": "تمت مراجعتها"},
	{"value": "converted", "label": "تحولت لمخالفة"},
	{"value": "saved", "label": "محفوظة"},
	{"value": "cancelled", "label": "ملغاة"},
]
NOTE_STATUS_LABELS = {item["value"]: item["label"] for item in NOTE_STATUSES}
POLARITY_LABELS = {
	"positive": "إيجابية",
	"negative": "سلبية",
	"financial": "مالية",
	"neutral": "عامة",
}
# الانتقالات المنظمة للحالة — تُسجَّل كلها في سجل عمليات الملاحظة
STATUS_TRANSITIONS = {
	"new": ("reviewed", "saved", "converted"),
	"reviewed": ("saved", "converted"),
	"saved": ("converted",),
}
STATUS_ACTION_LABELS = {
	"reviewed": "مراجعة الملاحظة",
	"saved": "حفظ الملاحظة نهائيًا",
	"converted": "تحويل الملاحظة إلى مخالفة",
}
CANCEL_REASONS = [
	{"code": "wrong_employee", "label": "اسم الموظف الخطأ", "inputError": True, "requiresText": False},
	{"code": "wrong_amount", "label": "المبلغ الخطأ", "inputError": True, "requiresText": False},
	{"code": "wrong_type", "label": "نوع الملاحظة الخطأ", "inputError": True, "requiresText": False},
	{"code": "duplicate_entry", "label": "تكرار الإدخال", "inputError": True, "requiresText": False},
	{"code": "wrong_date", "label": "التاريخ الخطأ", "inputError": True, "requiresText": False},
	{"code": "wrong_details", "label": "تفاصيل الواقعة الخطأ", "inputError": True, "requiresText": False},
	{"code": "other_input", "label": "خطأ إدخال آخر (اكتب السبب)", "inputError": True, "requiresText": True},
	{"code": "admin_decision", "label": "قرار إداري (اكتب السبب)", "inputError": False, "requiresText": True},
]
EVIDENCE_TYPES = [
	{"key": "image", "label": "صورة", "icon": "📷"},
	{"key": "video", "label": "فيديو", "icon": "🎥"},
	{"key": "link", "label": "رابط", "icon": "🔗"},
	{"key": "audio", "label": "تسجيل صوتي", "icon": "🎤"},
	{"key": "transcript", "label": "تفريغ نصي", "icon": "📝"},
	{"key": "none", "label": "بدون دليل", "icon": "🚫"},
]
MESSAGE_STATUS_LABELS = {
	"not_configured": "لم تُرسل — البوابة غير متصلة (قيد التطوير)",
	"pending": "بانتظار الإرسال",
	"failed": "فشل الإرسال",
	"sent": "أُرسلت (مؤكدة)",
}
GATEWAY_LABEL = "بوابة SMS والوتس قيد التطوير — غير متصلة حاليًا"
_LOCK = "tageephr_notes_lock"
_SEQ_TABLE = "tabTageephr Note Sequence"

NOTE_SUBDIR = ("private", "files", "tageephr", "notes")
IMAGE_EXTS = {"png", "jpg", "jpeg", "webp", "gif", "bmp"}
AUDIO_EXTS = {"mp3", "wav", "ogg", "m4a", "webm", "opus", "aac", "amr"}
VIDEO_REJECT_EXTS = {"mp4", "mov", "avi", "mkv", "m4v", "wmv", "flv", "mpg", "mpeg", "3gp"}
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_AUDIO_BYTES = 25 * 1024 * 1024
MAX_ATTACHMENTS = 20
MAX_TEXT = 20000


class NotesError(Exception):
	def __init__(self, message, status=400):
		super().__init__(message)
		self.message = message
		self.status = status


# ───────────────────────── أدوات عامة ─────────────────────────
def _now():
	return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _local_date():
	return datetime.now().strftime("%Y-%m-%d")


def _local_time():
	return datetime.now().strftime("%H:%M")


def _can(user, action):
	# استيراد متأخر لتفادي الاستيراد الدائري مع api.py
	from .api import has_permission
	return has_permission(user, "notes", action)


def _branch_name(state, branch_id):
	return next((b.get("name") for b in state.get("branches") or [] if b.get("id") == branch_id), "") or ""


def _load_employee(state, emp_id):
	return engine.find_employee(state, emp_id) if emp_id else None


def _audit(state, user, action, record_id, details):
	engine.add_audit(state, {
		"userId": (user or {}).get("id") or "",
		"userName": (user or {}).get("name") or "النظام",
		"action": action, "module": "notes", "collection": "notes",
		"recordId": record_id or "", "details": details or "",
	})


def _log(state, note, action, label, user, details=""):
	entry = {
		"id": uid("nl_"), "noteId": (note or {}).get("id") or "",
		"noteNumber": (note or {}).get("noteNumber") or "",
		"action": action, "actionLabel": label, "at": _now(),
		"byId": (user or {}).get("id") or "", "byName": (user or {}).get("name") or "النظام",
		"details": details or "",
	}
	logs = state.setdefault("noteLog", [])
	logs.append(entry)
	if len(logs) > 15000:
		state["noteLog"] = logs[-12000:]
	return entry


def _notify(state, key, type_name, severity, title, message, link="#/notes", employee_id=""):
	return engine.notify(state, {
		"key": key, "type": type_name, "severity": severity,
		"title": title, "message": message, "link": link, "employeeId": employee_id,
	})


# ───────────────────────── التهيئة والتسلسل ─────────────────────────
def ensure_tables():
	"""إنشاء جدول تسلسل أرقام الملاحظات في قاعدة البيانات (آمن للتزامن)."""
	if frappe.db.table_exists("Tageephr Note Sequence", cached=False):
		return
	# [تعديل 2026-12-26] إنهاء أي معاملة معلقة قبل CREATE TABLE لأن Frappe يمنع DDL
	# داخل معاملة بها كتابات (ImplicitCommitError) — الجدول يُنشأ مرة واحدة فقط.
	frappe.db.commit()
	frappe.db.sql(
		"""CREATE TABLE IF NOT EXISTS `tabTageephr Note Sequence` (
			`year` INT NOT NULL PRIMARY KEY,
			`last_no` INT NOT NULL,
			`modified` DATETIME(6) NOT NULL
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"""
	)
	frappe.db.commit()


def next_number(year):
	"""حجز رقم تسلسلي ذري لسنة معينة بصيغة ملاحظة-YYYY-NNN.

	يعتمد على LAST_INSERT_ID(expr) داخل INSERT ... ON DUPLICATE KEY UPDATE،
	وهو ذري على مستوى صف InnoDB، فلا يتكرر الرقم مع المستخدمين المتزامنين.
	"""
	ensure_tables()
	year = int(year)
	# [تعديل 2026-12-26] إعادة المحاولة تلقائيًا عند deadlock نادر على صف التسلسل
	# (المسار الطبيعي محمي بقفل GET_LOCK في transaction فلا يحدث تعارض أصلًا).
	import time as _time
	last_exc = None
	for attempt in range(6):
		try:
			frappe.db.sql(
				"""INSERT INTO `tabTageephr Note Sequence` (`year`, `last_no`, `modified`)
				   VALUES (%s, LAST_INSERT_ID(1), NOW(6))
				   ON DUPLICATE KEY UPDATE `last_no` = LAST_INSERT_ID(`last_no` + 1), `modified` = NOW(6)""",
				(year,),
			)
			row = frappe.db.sql("SELECT LAST_INSERT_ID()")
			seq = int(row[0][0]) if row else 0
			if seq < 1:
				raise NotesError("تعذر توليد رقم الملاحظة — أعد المحاولة", 500)
			return "ملاحظة-%d-%03d" % (year, seq), seq
		except NotesError:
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
	raise NotesError("تعذر توليد رقم الملاحظة — أعد المحاولة (%s)" % str(last_exc)[:80], 503)


@contextlib.contextmanager
def transaction(ctx):
	"""قفل على مستوى MySQL + إعادة تحميل الحالة + حفظ ذري.

	يمنع فقدان الملاحظات أو تكرار الأرقام عند إضافة أكثر من مستخدم في نفس الوقت.
	"""
	ensure_tables()
	got = frappe.db.sql("SELECT GET_LOCK(%s, 20)", (_LOCK,))
	if not got or int(got[0][0] or 0) != 1:
		raise NotesError("الخادم مشغول بطلب آخر، أعد المحاولة بعد لحظات", 503)
	saved = False
	try:
		# قراءة الحالة من قاعدة البيانات داخل القفل لدمج أي تعديلات متزامنة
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
	# ضمان وجود المجموعات الجديدة حتى لو كانت الحالة قديمة
	for key in ("notes", "noteLog", "noteMessages", "noteAlerts"):
		if not isinstance(state.get(key), list):
			state[key] = []
	if not state.get("noteTypes"):
		state["noteTypes"] = [dict(item) for item in DEFAULT_NOTE_TYPES]
	settings = state.setdefault("settings", {})
	settings["notes"] = {**DEFAULT_NOTE_SETTINGS, **((settings.get("notes") or {}))}
	settings["notes"]["smsSenderName"] = "TShahathiEx"


def get_settings(state):
	_fix_state(state)
	return state["settings"]["notes"]


def find_note(state, note_id):
	return next((n for n in state.get("notes") or [] if n.get("id") == note_id), None)


def find_type(state, type_id):
	return next((t for t in state.get("noteTypes") or [] if t.get("id") == type_id), None)


def list_types(state):
	types = list(state.get("noteTypes") or [])
	types.sort(key=lambda t: (int(num(t.get("order"), 99)), str(t.get("name") or "")))
	return types


def _reject_video_upload(mime, ext):
	if mime.startswith("video/") or ext in VIDEO_REJECT_EXTS:
		raise NotesError("رفع ملفات الفيديو غير مسموح. استخدم رابط الفيديو وصورة منه ومكان الفيديو الأصلي.")


# ───────────────────────── الملفات والمرفقات ─────────────────────────
def notes_dir():
	path = frappe.get_site_path(*NOTE_SUBDIR)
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
	path = os.path.join(notes_dir(), safe)
	return path if os.path.isfile(path) else ""


def save_file(content, filename, mime="", user=None):
	"""حفظ صورة أو تسجيل صوتي فعلياً على الخادم مع رفض الفيديو."""
	content = content or b""
	if not content:
		raise NotesError("الملف فارغ")
	name = os.path.basename(str(filename or "file"))[:180]
	ext = _ext_of(name)
	mime = str(mime or "").split(";")[0].strip().lower()
	_reject_video_upload(mime, ext)
	if ext in IMAGE_EXTS and (not mime or mime.startswith("image/")):
		kind = "image"
		if len(content) > MAX_IMAGE_BYTES:
			raise NotesError("حجم الصورة يتجاوز الحد الأقصى 10 ميجابايت")
		mime = mime or ("image/" + ("jpeg" if ext in ("jpg", "jpeg") else ext))
	elif ext in AUDIO_EXTS and (not mime or mime.startswith("audio/") or mime in ("application/octet-stream",)):
		kind = "audio"
		if len(content) > MAX_AUDIO_BYTES:
			raise NotesError("حجم التسجيل الصوتي يتجاوز الحد الأقصى 25 ميجابايت")
		mime = mime or ("audio/" + ext)
	else:
		raise NotesError("نوع الملف غير مسموح — يُسمح بالصور والتسجيلات الصوتية فقط، والفيديو يُرافق برابط وصورة ومكان")
	file_id = uid("nf_")
	stored = "%s.%s" % (file_id, ext) if ext else file_id
	stored = "".join(ch for ch in stored if ch.isalnum() or ch in "._-")
	with open(os.path.join(notes_dir(), stored), "wb") as handle:
		handle.write(content)
	return {
		"id": file_id, "storedName": stored, "fileName": name, "ext": ext,
		"kind": kind, "mime": mime, "size": len(content),
		"uploadedAt": _now(), "uploadedBy": (user or {}).get("name") or "",
	}


def _clean_attachment(state, meta, allow_kinds=("image", "audio")):
	if not isinstance(meta, dict):
		raise NotesError("مرفق غير صالح")
	stored = _safe_stored(meta.get("storedName"))
	if not stored:
		raise NotesError("اسم ملف المرفق غير صالح")
	path = attachment_path(stored)
	if not path:
		raise NotesError("المرفق غير موجود فعلياً على الخادم — أعد رفعه")
	ext = _ext_of(stored)
	kind = str(meta.get("kind") or "").strip().lower()
	if ext in IMAGE_EXTS:
		kind = "image"
	elif ext in AUDIO_EXTS:
		kind = "audio"
	else:
		raise NotesError("نوع ملف المرفق غير مسموح")
	if kind not in allow_kinds:
		raise NotesError("نوع المرفق غير مسموح في هذا الحقل")
	size = os.path.getsize(path)
	if size <= 0:
		raise NotesError("المرفق فارغ")
	return {
		"id": str(meta.get("id") or uid("nf_")), "storedName": stored,
		"fileName": os.path.basename(str(meta.get("fileName") or stored))[:180],
		"ext": ext, "kind": kind, "mime": str(meta.get("mime") or ""),
		"size": size, "uploadedAt": meta.get("uploadedAt") or _now(),
		"uploadedBy": meta.get("uploadedBy") or "",
	}


def _clean_attachments(state, raw, video_image=None):
	if raw is None:
		raw = []
	if not isinstance(raw, list):
		raise NotesError("قائمة المرفقات غير صالحة")
	if len(raw) > MAX_ATTACHMENTS:
		raise NotesError("عدد المرفقات يتجاوز الحد الأقصى %d" % MAX_ATTACHMENTS)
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


def file_for_user(state, stored_name, user):
	"""إيجاد الملف والتحقق من صلاحية المستخدم لتنزيله/معاينته."""
	stored = _safe_stored(stored_name)
	if not stored:
		raise NotesError("الملف غير موجود", 404)
	note = None
	meta = None
	for row in state.get("notes") or []:
		candidates = list(row.get("attachments") or [])
		if row.get("videoImage"):
			candidates.append(row["videoImage"])
		for item in candidates:
			if isinstance(item, dict) and item.get("storedName") == stored:
				note, meta = row, item
				break
		if note:
			break
	if not note:
		raise NotesError("الملف غير موجود", 404)
	allowed = _can(user, "view")
	if not allowed and user and user.get("employeeId") and user.get("employeeId") == note.get("employeeId"):
		allowed = bool(note.get("directedToEmployee")) and note.get("status") not in ("cancelled", "draft")
	if not allowed:
		raise NotesError("لا تملك صلاحية الوصول إلى هذا المرفق", 403)
	path = attachment_path(stored)
	if not path:
		raise NotesError("الملف غير موجود على الخادم", 404)
	with open(path, "rb") as handle:
		content = handle.read()
	return {"note": note, "meta": meta, "content": content,
	        "fileName": (meta or {}).get("fileName") or stored}


# ───────────────────────── الدليل والحالات ─────────────────────────
def _evidence(note):
	atts = note.get("attachments") or []
	images = [a for a in atts if isinstance(a, dict) and a.get("kind") == "image"]
	audios = [a for a in atts if isinstance(a, dict) and a.get("kind") == "audio"]
	video_image = note.get("videoImage") or None
	video_url = str(note.get("videoUrl") or "").strip()
	video_loc = str(note.get("videoLocation") or "").strip()
	transcript = str(note.get("audioTranscript") or "").strip()
	keys = []
	if images or video_image:
		keys.append("image")
	if video_url or video_image or video_loc:
		keys.append("video")
	if video_url:
		keys.append("link")
	if audios:
		keys.append("audio")
	if transcript:
		keys.append("transcript")
	if not keys:
		keys.append("none")
	return {
		"keys": keys, "hasEvidence": keys != ["none"],
		"hasStrongEvidence": bool(atts or video_image or video_url),
		"imageCount": len(images) + (1 if video_image else 0),
		"audioCount": len(audios),
	}


def _prepare_fields(state, body, user, draft=False, existing=None):
	base = existing or {}

	def pick(key, default=""):
		if key in body and body.get(key) is not None:
			return body.get(key)
		return base.get(key, default)

	emp_id = str(pick("employeeId") or "").strip()
	emp = _load_employee(state, emp_id) if emp_id else None
	if emp_id and not emp:
		raise NotesError("الموظف غير موجود")
	if not draft and not emp:
		raise NotesError("الموظف مطلوب")
	type_id = str(pick("typeId") or "").strip()
	ntype = find_type(state, type_id) if type_id else None
	if type_id and not ntype:
		raise NotesError("نوع الملاحظة غير موجود")
	if not draft and not ntype:
		raise NotesError("نوع الملاحظة مطلوب")
	if not draft and ntype and ntype.get("active") is False:
		raise NotesError("هذا النوع موقوف لاستخدامه في سجلات جديدة — اختر نوعًا نشطًا")

	note_date = date_only(pick("noteDate") or today_iso())
	try:
		datetime.strptime(note_date, "%Y-%m-%d")
	except Exception:
		raise NotesError("تاريخ الملاحظة غير صالح")
	note_time = str(pick("noteTime") or _local_time()).strip()[:5]
	if note_time and not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", note_time):
		raise NotesError("وقت الملاحظة غير صالح — الصيغة HH:MM")

	details = str(pick("details") or "").strip()
	if len(details) > MAX_TEXT:
		raise NotesError("تفاصيل الملاحظة طويلة جدًا")
	if not draft and len(details) < 3:
		raise NotesError("تفاصيل الواقعة مطلوبة")

	raw_amount = pick("amount", None)
	amount = None
	if raw_amount not in (None, ""):
		try:
			amount = round2(float(raw_amount))
		except Exception:
			raise NotesError("المبلغ غير صالح")
		if amount < 0:
			raise NotesError("المبلغ لا يمكن أن يكون سالبًا")

	circular = str(pick("circularNumber") or "").strip()[:120]
	fund_name = str(pick("fundName") or "").strip()[:160]
	if not fund_name and emp:
		fund_name = _branch_name(state, emp.get("branchId")) or ""
	transcript = str(pick("audioTranscript") or "").strip()
	if len(transcript) > MAX_TEXT:
		raise NotesError("التفريغ النصي طويل جدًا")
	video_url = str(pick("videoUrl") or "").strip()[:1000]
	if video_url and not re.match(r"^https?://\S+$", video_url, re.I):
		raise NotesError("رابط الفيديو يجب أن يبدأ بـ http:// أو https://")
	video_location = str(pick("videoLocation") or "").strip()[:500]

	raw_atts = body.get("attachments") if "attachments" in body else base.get("attachments")
	raw_vimage = body.get("videoImage") if "videoImage" in body else base.get("videoImage")
	attachments, video_image = _clean_attachments(state, raw_atts or [], raw_vimage or None)

	if not draft:
		if ntype.get("requiresAmount") and (amount is None or amount <= 0):
			raise NotesError("المبلغ مطلوب لهذا النوع من الملاحظات — أدخل مبلغًا أكبر من صفر")
		if ntype.get("requiresEvidence"):
			strong = bool(attachments or video_image or video_url)
			if not strong:
				raise NotesError("هذا النوع من الملاحظات يتطلب دليلاً — أرفق صورة أو تسجيلاً صوتياً أو رابط فيديو، أو غيّر نوع الملاحظة")

	branch_id = (emp or {}).get("branchId") or base.get("branchId") or ""
	return {
		"employeeId": (emp or {}).get("id") or emp_id,
		"employeeName": (emp or {}).get("name") or base.get("employeeName") or "",
		"employeeNumber": (emp or {}).get("employeeNumber") or base.get("employeeNumber") or "",
		"branchId": branch_id,
		"branchName": _branch_name(state, branch_id) or base.get("branchName") or "",
		"jobTitle": (emp or {}).get("jobTitle") or base.get("jobTitle") or "",
		"fundName": fund_name,
		"typeId": (ntype or {}).get("id") or type_id,
		"typeName": (ntype or {}).get("name") or base.get("typeName") or "",
		"typePolarity": (ntype or {}).get("polarity") or base.get("typePolarity") or "",
		"noteDate": note_date, "noteTime": note_time,
		"details": details, "amount": amount, "circularNumber": circular,
		"attachments": attachments, "videoImage": video_image,
		"audioTranscript": transcript, "videoUrl": video_url,
		"videoLocation": video_location,
		"replacesNoteId": str(pick("replacesNoteId") or "").strip(),
	}


def _note_actions(note, user):
	can_view = _can(user, "view")
	can_add = _can(user, "add")
	can_edit = _can(user, "edit")
	status = note.get("status")
	next_statuses = list(STATUS_TRANSITIONS.get(status, ()))
	return {
		"view": can_view,
		"editDraft": can_edit and status == "draft",
		"finalizeDraft": can_edit and status == "draft",
		"review": can_edit and status == "new",
		"save": can_edit and status in ("new", "reviewed"),
		"convert": can_edit and status in ("new", "reviewed", "saved"),
		"cancel": can_edit and status != "cancelled",
		"direct": can_edit and status not in ("draft", "cancelled"),
		"delete": False,  # الحذف النهائي ممنوع دائمًا
		"nextStatuses": next_statuses,
		"add": can_add,
	}


def serialize_note(state, note, user=None, include_log=False):
	item = dict(note)
	ntype = find_type(state, note.get("typeId"))
	if ntype:
		item["typeName"] = ntype.get("name") or item.get("typeName") or ""
		item["typePolarity"] = ntype.get("polarity") or item.get("typePolarity") or ""
		item["typeActive"] = ntype.get("active") is not False
		item["typeRequiresEvidence"] = bool(ntype.get("requiresEvidence"))
		item["typeRequiresAmount"] = bool(ntype.get("requiresAmount"))
		item["typeDescription"] = ntype.get("description") or ""
	else:
		item["typeActive"] = False
		item["typeRequiresEvidence"] = False
		item["typeRequiresAmount"] = False
		item["typeDescription"] = ""
	emp = _load_employee(state, note.get("employeeId"))
	if emp:
		item["employeeName"] = emp.get("name") or item.get("employeeName") or ""
		item["employeeNumber"] = emp.get("employeeNumber") or item.get("employeeNumber") or ""
		item["branchId"] = emp.get("branchId") or item.get("branchId") or ""
		item["branchName"] = _branch_name(state, emp.get("branchId")) or item.get("branchName") or ""
		item["jobTitle"] = emp.get("jobTitle") or item.get("jobTitle") or ""
	item["branchName"] = item.get("branchName") or _branch_name(state, item.get("branchId"))
	item["statusLabel"] = NOTE_STATUS_LABELS.get(note.get("status"), note.get("status") or "")
	item["polarityLabel"] = POLARITY_LABELS.get(item.get("typePolarity"), "")
	ev = _evidence(note)
	item["evidence"] = ev
	item["evidenceKeys"] = ev["keys"]
	item["hasEvidence"] = ev["hasEvidence"]
	item["recorderName"] = note.get("recorderName") or ""
	item["locked"] = note.get("status") != "draft"
	item["can"] = _note_actions(note, user)
	if include_log:
		logs = [l for l in state.get("noteLog") or [] if l.get("noteId") == note.get("id")]
		item["log"] = list(reversed(logs))
	return item


def serialize_public(state, note):
	"""بيانات الملاحظة التي يراها الموظف بعد التوجيه الصريح فقط."""
	ntype = find_type(state, note.get("typeId"))
	emp = _load_employee(state, note.get("employeeId"))
	ev = _evidence(note)
	return {
		"id": note.get("id"), "noteNumber": note.get("noteNumber") or "",
		"noteDate": note.get("noteDate") or "", "noteTime": note.get("noteTime") or "",
		"employeeName": (emp or {}).get("name") or note.get("employeeName") or "",
		"employeeNumber": (emp or {}).get("employeeNumber") or note.get("employeeNumber") or "",
		"jobTitle": (emp or {}).get("jobTitle") or note.get("jobTitle") or "",
		"branchName": _branch_name(state, note.get("branchId")),
		"typeId": note.get("typeId") or "", "typeName": (ntype or {}).get("name") or note.get("typeName") or "",
		"typePolarity": (ntype or {}).get("polarity") or note.get("typePolarity") or "",
		"polarityLabel": POLARITY_LABELS.get((ntype or {}).get("polarity") or note.get("typePolarity"), ""),
		"details": note.get("details") or "", "amount": note.get("amount"),
		"circularNumber": note.get("circularNumber") or "",
		"attachments": note.get("attachments") or [], "videoImage": note.get("videoImage"),
		"audioTranscript": note.get("audioTranscript") or "",
		"videoUrl": note.get("videoUrl") or "", "videoLocation": note.get("videoLocation") or "",
		"recorderName": note.get("recorderName") or "",
		"status": note.get("status") or "", "statusLabel": NOTE_STATUS_LABELS.get(note.get("status"), ""),
		"directedAt": note.get("directedAt") or "", "directedByName": note.get("directedByName") or "",
		"evidenceKeys": ev["keys"], "hasEvidence": ev["hasEvidence"],
	}


# ───────────────────────── الرسائل والتنبيهات ─────────────────────────
def _queue_message(state, user, purpose, body, note=None, recipient=None, link=""):
	settings = get_settings(state)
	recipient = recipient or {}
	rec = {
		"id": uid("nm_"), "createdAt": _now(), "createdByName": (user or {}).get("name") or "النظام",
		"channel": "sms_whatsapp", "purpose": purpose,
		"sender": settings.get("smsSenderName") or "TShahathiEx",
		"recipientUserId": recipient.get("userId") or "",
		"recipientEmployeeId": recipient.get("employeeId") or "",
		"recipientName": recipient.get("name") or "",
		"recipientPhone": recipient.get("phone") or "",
		"noteId": (note or {}).get("id") or "",
		"noteNumber": (note or {}).get("noteNumber") or "",
		"body": body or "", "link": link or "",
		"status": "not_configured", "statusLabel": MESSAGE_STATUS_LABELS["not_configured"],
		"gateway": "not_connected", "gatewayLabel": GATEWAY_LABEL,
		"attempts": 0, "lastAttemptAt": "", "lastError": "بوابة الرسائل غير متصلة — قيد التطوير",
		"sentAt": None, "confirmed": False,
	}
	msgs = state.setdefault("noteMessages", [])
	msgs.append(rec)
	if len(msgs) > 4000:
		state["noteMessages"] = msgs[-3000:]
	return rec


def _admin_recipients(state):
	out = []
	for u in state.get("users") or []:
		if u.get("disabled"):
			continue
		if u.get("role") != "admin" and not _can(u, "edit"):
			continue
		emp = _load_employee(state, u.get("employeeId"))
		out.append({
			"userId": u.get("id"), "employeeId": u.get("employeeId") or "",
			"name": u.get("name") or "", "phone": (emp or {}).get("phone") or "",
			"role": u.get("role") or "",
		})
	return out


def _queue_admin_message(state, user, purpose, body, note=None, link="#/notes"):
	created = []
	for recipient in _admin_recipients(state):
		created.append(_queue_message(state, user, purpose, body, note=note, recipient=recipient, link=link))
	return created


def repetition_groups(state, employee_id="", type_id="", from_date="", to_date=""):
	settings = get_settings(state)
	threshold = max(1, int(num(settings.get("repetitionThreshold"), 3)))
	window = max(0, int(num(settings.get("repetitionWindowDays"), 0)))
	rows = []
	for n in state.get("notes") or []:
		if n.get("status") in ("cancelled", "draft") or not n.get("noteNumber"):
			continue
		if not n.get("employeeId") or not n.get("typeId"):
			continue
		if employee_id and n.get("employeeId") != employee_id:
			continue
		if type_id and n.get("typeId") != type_id:
			continue
		day = n.get("noteDate") or ""
		if from_date and day < from_date:
			continue
		if to_date and day > to_date:
			continue
		rows.append(n)
	buckets = {}
	for n in rows:
		buckets.setdefault((n.get("employeeId"), n.get("typeId")), []).append(n)
	groups = []
	for (emp_id, t_id), items in buckets.items():
		items.sort(key=lambda n: (n.get("noteDate") or "", n.get("createdAt") or ""))
		if window > 0:
			anchor = items[-1].get("noteDate") or today_iso()
			cutoff = add_days(anchor, -(window - 1))
			items = [n for n in items if (n.get("noteDate") or "") >= cutoff]
		if len(items) < threshold:
			continue
		emp = _load_employee(state, emp_id)
		ntype = find_type(state, t_id)
		groups.append({
			"key": "%s:%s" % (emp_id, t_id),
			"employeeId": emp_id,
			"employeeName": (emp or {}).get("name") or items[-1].get("employeeName") or "",
			"employeeNumber": (emp or {}).get("employeeNumber") or items[-1].get("employeeNumber") or "",
			"branchName": _branch_name(state, (emp or {}).get("branchId") or items[-1].get("branchId")),
			"typeId": t_id,
			"typeName": (ntype or {}).get("name") or items[-1].get("typeName") or "",
			"typePolarity": (ntype or {}).get("polarity") or items[-1].get("typePolarity") or "",
			"count": len(items), "threshold": threshold, "windowDays": window,
			"noteNumbers": [n.get("noteNumber") for n in items],
			"dates": [n.get("noteDate") for n in items],
			"noteIds": [n.get("id") for n in items],
			"firstDate": items[0].get("noteDate") or "",
			"lastDate": items[-1].get("noteDate") or "",
		})
	groups.sort(key=lambda g: (-g["count"], g["employeeName"]))
	return groups


def check_repetition_alert(state, note, user):
	if not note or note.get("status") in ("cancelled", "draft"):
		return None
	groups = repetition_groups(state, note.get("employeeId"), note.get("typeId"))
	if not groups:
		return None
	group = groups[0]
	key = "repeat:%s:%s:%s" % (group["employeeId"], group["typeId"], group["threshold"])
	alerts = state.setdefault("noteAlerts", [])
	existing = next((a for a in alerts if a.get("key") == key), None)
	now = _now()
	if existing:
		existing.update({
			"count": group["count"], "noteNumbers": group["noteNumbers"],
			"dates": group["dates"], "noteIds": group["noteIds"],
			"lastNoteId": note.get("id"), "updatedAt": now,
		})
		return existing
	alert = {
		"id": uid("na_"), "key": key, "type": "repeat", "createdAt": now,
		"employeeId": group["employeeId"], "employeeName": group["employeeName"],
		"employeeNumber": group["employeeNumber"], "typeId": group["typeId"],
		"typeName": group["typeName"], "count": group["count"],
		"threshold": group["threshold"], "noteNumbers": group["noteNumbers"],
		"dates": group["dates"], "noteIds": group["noteIds"],
		"lastNoteId": note.get("id"), "status": "open",
	}
	alerts.append(alert)
	if len(alerts) > 2000:
		state["noteAlerts"] = alerts[-1500:]
	message = "تكرار %s على الموظف %s (%s) %d مرات — أرقام الملاحظات: %s — التواريخ: %s" % (
		group["typeName"], group["employeeName"], group["employeeNumber"],
		group["count"], "، ".join(group["noteNumbers"]), "، ".join(group["dates"]),
	)
	_notify(
		state, "notes_repeat:%s:%s" % (group["employeeId"], group["typeId"]),
		"notes_repeat", "warning", "تنبيه تكرار ملاحظات", message,
		link="#/notes", employee_id=group["employeeId"],
	)
	_queue_admin_message(state, user, "repeat_alert", message, note=note, link="#/notes")
	return alert


def quality_rows(state, year=None, month=None):
	now = datetime.now()
	year = int(num(year, now.year)) or now.year
	month = int(num(month, now.month)) or now.month
	prefix = "%04d-%02d" % (year, month)
	notes = [n for n in state.get("notes") or [] if n.get("status") != "draft" and n.get("noteNumber")]
	stats = {}
	for n in notes:
		if not str(n.get("noteDate") or "").startswith(prefix):
			continue
		key = n.get("recorderId") or "unknown"
		row = stats.setdefault(key, {
			"userId": key, "userName": n.get("recorderName") or "غير معروف",
			"year": year, "month": month, "monthLabel": "%02d/%04d" % (month, year),
			"totalNotes": 0, "inputErrors": 0, "reasons": {}, "lastCancelledAt": "",
		})
		row["totalNotes"] += 1
		if n.get("status") == "cancelled" and n.get("cancelReasonInputError"):
			row["inputErrors"] += 1
			label = n.get("cancelReasonLabel") or "غير محدد"
			row["reasons"][label] = row["reasons"].get(label, 0) + 1
			if (n.get("cancelledAt") or "") > row["lastCancelledAt"]:
				row["lastCancelledAt"] = n.get("cancelledAt") or ""
	rows = []
	for row in stats.values():
		reasons = row.pop("reasons")
		common = max(reasons.items(), key=lambda kv: kv[1])[0] if reasons else ""
		total = row["totalNotes"]
		row["commonErrorType"] = common
		row["errorRate"] = round2((row["inputErrors"] * 100.0 / total) if total else 0)
		row["lastCancelledAt"] = row["lastCancelledAt"] or ""
		rows.append(row)
	rows.sort(key=lambda r: (-r["inputErrors"], -r["errorRate"], r["userName"]))
	return rows


def check_quality_alert(state, recorder_id, note_date, user):
	if not recorder_id:
		return None
	try:
		year = int(str(note_date or today_iso())[:4])
		month = int(str(note_date or today_iso())[5:7])
	except Exception:
		year, month = datetime.now().year, datetime.now().month
	settings = get_settings(state)
	threshold = max(1, int(num(settings.get("qualityErrorThreshold"), 3)))
	rate_limit = max(1, int(num(settings.get("qualityErrorRate"), 30)))
	row = next((r for r in quality_rows(state, year, month) if r.get("userId") == recorder_id), None)
	if not row:
		return None
	if row["inputErrors"] < threshold or row["errorRate"] < rate_limit:
		return None
	key = "quality:%s:%04d-%02d" % (recorder_id, year, month)
	alerts = state.setdefault("noteAlerts", [])
	existing = next((a for a in alerts if a.get("key") == key), None)
	now = _now()
	if existing:
		existing.update({"inputErrors": row["inputErrors"], "totalNotes": row["totalNotes"],
		                 "errorRate": row["errorRate"], "commonErrorType": row["commonErrorType"], "updatedAt": now})
		return existing
	alert = {
		"id": uid("na_"), "key": key, "type": "quality", "createdAt": now,
		"userId": recorder_id, "userName": row["userName"], "year": year, "month": month,
		"monthLabel": row["monthLabel"], "totalNotes": row["totalNotes"],
		"inputErrors": row["inputErrors"], "errorRate": row["errorRate"],
		"commonErrorType": row["commonErrorType"], "status": "open",
	}
	alerts.append(alert)
	message = "المستخدم %s: أخطاء إدخال في الملاحظات %d من أصل %d (النسبة %s%%) خلال شهر %s — النوع الأكثر تكرارًا: %s. يُنصح بمراجعة الحاجة إلى تدريب." % (
		row["userName"], row["inputErrors"], row["totalNotes"], row["errorRate"],
		row["monthLabel"], row["commonErrorType"] or "غير محدد",
	)
	_notify(
		state, "notes_quality:%s:%04d-%02d" % (recorder_id, year, month),
		"notes_quality", "warning", "تنبيه جودة إدخال الملاحظات", message,
		link="#/notes",
	)
	_queue_admin_message(state, user, "quality_alert", message, link="#/notes")
	return alert


# ───────────────────────── العمليات (إنشاء/تعديل/حفظ) ─────────────────────────
def create_note(ctx, body):
	user = ctx.user
	body = body or {}
	as_draft = bool(body.get("draft") is True or str(body.get("mode") or "").lower() == "draft")
	with transaction(ctx) as state:
		notes = state.setdefault("notes", [])
		fields = _prepare_fields(state, body, user, draft=as_draft)
		now = _now()
		rec = {"id": uid("nt_"), **fields}
		rec.update({
			"noteNumber": "", "noteSeq": None, "numberYear": None,
			"status": "draft" if as_draft else "new", "statusLabel": NOTE_STATUS_LABELS["draft" if as_draft else "new"],
			"recorderId": user.get("id") or "", "recorderName": user.get("name") or "",
			"createdAt": now, "createdById": user.get("id") or "", "createdByName": user.get("name") or "",
			"updatedAt": now, "updatedById": user.get("id") or "",
			"finalizedAt": "", "finalizedByName": "",
			"locked": not as_draft, "archived": False,
			"directedToEmployee": False, "directedAt": "", "directedById": "", "directedByName": "",
			"accessToken": "", "tokenExpiresAt": "", "directLink": "",
			"violationNumber": "", "violationId": "", "violationLink": "",
			"convertedAt": "", "convertedByName": "",
			"cancelReasonCode": "", "cancelReasonLabel": "", "cancelReasonText": "",
			"cancelReasonInputError": False, "cancelledAt": "", "cancelledById": "", "cancelledByName": "",
			"replacedByNoteId": "", "replacedByNoteNumber": "", "replacedByAt": "",
			"replacesNoteNumber": "", "replacesNoteDate": "",
		})
		notes.append(rec)
		if as_draft:
			_log(state, rec, "create_draft", "إنشاء مسودة", user, "مسودة بدون رقم")
			_audit(state, user, "create_draft", rec["id"], "إنشاء مسودة ملاحظة")
		else:
			_finalize_record(state, rec, user)
		result = serialize_note(state, rec, user, include_log=True)
	return result


def _finalize_record(state, rec, user):
	"""تثبيت الملاحظة: توليد الرقم الذري، القفل، الربط بالبديل، تسجيل العملية والتنبيهات."""
	existing_numbers = {n.get("noteNumber") for n in state.get("notes") or [] if n.get("noteNumber")}
	year = int(str(rec.get("noteDate") or today_iso())[:4])
	number, seq = next_number(year)
	tries = 0
	while number in existing_numbers and tries < 5:
		number, seq = next_number(year)
		tries += 1
	if number in existing_numbers:
		raise NotesError("تعذر توليد رقم فريد للملاحظة — أعد المحاولة", 409)
	rec["noteNumber"] = number
	rec["noteSeq"] = seq
	rec["numberYear"] = year
	rec["status"] = "new"
	rec["statusLabel"] = NOTE_STATUS_LABELS["new"]
	rec["locked"] = True
	rec["finalizedAt"] = _now()
	rec["finalizedById"] = user.get("id") or ""
	rec["finalizedByName"] = user.get("name") or ""
	rec["updatedAt"] = _now()
	rec["updatedById"] = user.get("id") or ""
	_link_replacement(state, rec, user)
	_log(state, rec, "finalize", "حفظ الملاحظة وتوليد الرقم", user, "الرقم: %s" % number)
	_audit(state, user, "finalize", rec["id"], "حفظ الملاحظة %s" % number)
	check_repetition_alert(state, rec, user)


def _link_replacement(state, note, user):
	old_id = str(note.get("replacesNoteId") or "").strip()
	if not old_id:
		return
	old = find_note(state, old_id)
	if not old:
		raise NotesError("الملاحظة القديمة المرتبطة غير موجودة", 404)
	if old.get("status") != "cancelled":
		raise NotesError("يمكن ربط الملاحظة البديلة بملاحظة ملغاة فقط — ألغِ الملاحظة القديمة أولًا")
	if old.get("replacedByNoteId") and old.get("replacedByNoteNumber") and old.get("replacedByNoteId") != note.get("id"):
		raise NotesError("الملاحظة القديمة مرتبطة ببديل بالفعل")
	note["replacesNoteNumber"] = old.get("noteNumber") or ""
	note["replacesNoteDate"] = old.get("noteDate") or ""
	old["replacedByNoteId"] = note.get("id") or ""
	old["replacedByNoteNumber"] = note.get("noteNumber") or ""
	old["replacedByAt"] = _now()
	_log(state, old, "linked_replacement", "ربط بملاحظة بديلة", user,
	     "الملاحظة البديلة: %s بتاريخ %s" % (note.get("noteNumber") or "", note.get("noteDate") or ""))
	_log(state, note, "created_as_replacement", "ملاحظة بديلة", user,
	     "بديلة عن الملاحظة %s بتاريخ %s" % (old.get("noteNumber") or "", old.get("noteDate") or ""))


def update_draft(ctx, note_id, body):
	user = ctx.user
	body = body or {}
	blocked = False
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			raise NotesError("الملاحظة غير موجودة", 404)
		if note.get("status") != "draft":
			blocked = True
			_log(state, note, "locked_edit_blocked", "محاولة تعديل سجل مقفل", user,
			     "محاولة تعديل ملاحظة محفوظة/مقفلة — رُفضت وسُجلت")
			_audit(state, user, "locked_edit_blocked", note.get("noteNumber") or note_id,
			       "محاولة تعديل سجل ملاحظة مقفل %s" % (note.get("noteNumber") or note_id))
			_notify(
				state, "notes_tamper:%s:%s" % (note["id"], _now()),
				"notes_tamper", "danger", "محاولة تعديل سجل ملاحظة مقفل",
				"حاول %s تعديل الملاحظة %s (%s) بعد قفلها — رُفض التعديل وسُجلت المحاولة" % (
					user.get("name") or "", note.get("noteNumber") or "", note.get("statusLabel") or ""),
				link="#/notes", employee_id=note.get("employeeId") or "",
			)
		else:
			fields = _prepare_fields(state, body, user, draft=True, existing=note)
			note.update(fields)
			note["updatedAt"] = _now()
			note["updatedById"] = user.get("id") or ""
			note["updatedByName"] = user.get("name") or ""
			_log(state, note, "update_draft", "تعديل مسودة", user, "تحديث بيانات مسودة الملاحظة")
		if not blocked:
			result = serialize_note(state, note, user, include_log=True)
	if blocked:
		raise NotesError("الملاحظة محفوظة ومقفلة ولا يمكن تعديلها — استخدم الإجراءات المعتمدة أو الإلغاء مع السبب", 409)
	return result


def finalize_draft(ctx, note_id, body):
	user = ctx.user
	body = body or {}
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			raise NotesError("الملاحظة غير موجودة", 404)
		if note.get("status") != "draft":
			raise NotesError("الملاحظة محفوظة ومقفلة مسبقًا", 409)
		merged = dict(note)
		fields = _prepare_fields(state, body, user, draft=False, existing=merged)
		note.update(fields)
		_finalize_record(state, note, user)
		result = serialize_note(state, note, user, include_log=True)
	return result


def change_status(ctx, note_id, body):
	user = ctx.user
	body = body or {}
	target = str(body.get("status") or "").strip()
	if target not in ("reviewed", "saved", "converted"):
		raise NotesError("الحالة المطلوبة غير صالحة — الحالات المتاحة: تمت مراجعتها، محفوظة، تحولت لمخالفة")
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			raise NotesError("الملاحظة غير موجودة", 404)
		current = note.get("status")
		if current in ("cancelled", "draft"):
			raise NotesError("لا يمكن تغيير حالة ملاحظة ملغاة أو مسودة", 409)
		allowed = STATUS_TRANSITIONS.get(current, ())
		if target not in allowed:
			raise NotesError("انتقال الحالة غير مسموح من «%s» إلى «%s»" % (
				NOTE_STATUS_LABELS.get(current, current), NOTE_STATUS_LABELS.get(target, target)), 409)
		now = _now()
		details = ""
		if target == "converted":
			violation_number = str(body.get("violationNumber") or "").strip()[:120]
			if not violation_number:
				raise NotesError("رقم المخالفة المرتبطة مطلوب عند تحويل الملاحظة إلى مخالفة")
			# ربط اختياري بأي نظام مخالفات مستقبلي إن وُجد في الحالة
			violation = None
			for item in state.get("violations") or []:
				if isinstance(item, dict) and str(item.get("number") or "") == violation_number:
					violation = item
					break
			note["violationNumber"] = violation_number
			note["violationId"] = (violation or {}).get("id") or ""
			note["violationLink"] = ("#/violations?id=%s" % violation.get("id")) if violation and violation.get("id") else ""
			note["convertedAt"] = now
			note["convertedById"] = user.get("id") or ""
			note["convertedByName"] = user.get("name") or ""
			details = "رقم المخالفة: %s" % violation_number
		elif target == "reviewed":
			note["reviewedAt"] = now
			note["reviewedById"] = user.get("id") or ""
			note["reviewedByName"] = user.get("name") or ""
			details = "تمت مراجعة الملاحظة"
		elif target == "saved":
			note["savedAt"] = now
			note["savedById"] = user.get("id") or ""
			note["savedByName"] = user.get("name") or ""
			details = "حفظ نهائي للملاحظة"
		note["status"] = target
		note["statusLabel"] = NOTE_STATUS_LABELS[target]
		note["locked"] = True
		note["updatedAt"] = now
		note["updatedById"] = user.get("id") or ""
		note["updatedByName"] = user.get("name") or ""
		_log(state, note, "status_%s" % target, STATUS_ACTION_LABELS[target], user, details)
		_audit(state, user, "status_%s" % target, note.get("noteNumber") or note_id,
		       "%s — الملاحظة %s" % (STATUS_ACTION_LABELS[target], note.get("noteNumber") or ""))
		result = serialize_note(state, note, user, include_log=True)
	return result


def cancel_note(ctx, note_id, body):
	user = ctx.user
	body = body or {}
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			raise NotesError("الملاحظة غير موجودة", 404)
		if note.get("status") == "cancelled":
			raise NotesError("الملاحظة ملغاة مسبقًا", 409)
		reason_code = str(body.get("reasonCode") or "").strip()
		reason = next((r for r in CANCEL_REASONS if r["code"] == reason_code), None)
		if not reason:
			raise NotesError("سبب الإلغاء مطلوب — اختر سببًا من القائمة")
		reason_text = str(body.get("reasonText") or "").strip()[:1000]
		if reason.get("requiresText") and len(reason_text) < 3:
			raise NotesError("اكتب تفاصيل سبب الإلغاء")
		now = _now()
		previous_status = note.get("status")
		note.update({
			"status": "cancelled", "statusLabel": NOTE_STATUS_LABELS["cancelled"],
			"archived": True, "locked": True,
			"cancelledAt": now, "cancelledById": user.get("id") or "", "cancelledByName": user.get("name") or "",
			"cancelReasonCode": reason_code, "cancelReasonLabel": reason["label"],
			"cancelReasonText": reason_text, "cancelReasonInputError": bool(reason.get("inputError")),
			"previousStatus": previous_status,
			"updatedAt": now, "updatedById": user.get("id") or "", "updatedByName": user.get("name") or "",
			# الملاحظة الملغاة لا تظهر للموظف
			"directedToEmployee": False, "accessToken": "", "tokenExpiresAt": "",
		})
		details = "سبب الإلغاء: %s%s" % (reason["label"], (" — " + reason_text) if reason_text else "")
		_log(state, note, "cancel", "إلغاء الملاحظة", user, details)
		_audit(state, user, "cancel_note", note.get("noteNumber") or note_id,
		       "إلغاء الملاحظة %s — %s" % (note.get("noteNumber") or "", details))
		# تنبيه جودة الإدخال لمسجّل الملاحظة إن تجاوز الحدود
		if reason.get("inputError") and note.get("recorderId"):
			check_quality_alert(state, note.get("recorderId"), note.get("noteDate") or today_iso(), user)
		result = serialize_note(state, note, user, include_log=True)
	return result


def direct_note(ctx, note_id, body):
	user = ctx.user
	body = body or {}
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			raise NotesError("الملاحظة غير موجودة", 404)
		if note.get("status") in ("draft", "cancelled"):
			raise NotesError("لا يمكن توجيه مسودة أو ملاحظة ملغاة إلى الموظف", 400)
		if not note.get("noteNumber"):
			raise NotesError("الملاحظة بلا رقم — احفظها أولًا", 400)
		emp = _load_employee(state, note.get("employeeId"))
		if not emp:
			raise NotesError("ملف الموظف غير موجود", 404)
		now = _now()
		token = secrets.token_urlsafe(24)
		expires = (datetime.utcnow() + timedelta(days=90)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
		base = ""
		try:
			req = getattr(frappe.local, "request", None)
			base = str(getattr(req, "host_url", "") or "") if req else ""
		except Exception:
			base = ""
		link = ("%s/hrpro#/self?note=%s" % (base.rstrip("/"), token)) if base else ("/hrpro#/self?note=%s" % token)
		settings = get_settings(state)
		note.update({
			"directedToEmployee": True, "directedAt": now,
			"directedById": user.get("id") or "", "directedByName": user.get("name") or "",
			"accessToken": token, "tokenExpiresAt": expires, "directLink": link,
			"updatedAt": now, "updatedById": user.get("id") or "",
		})
		body_text = "%s: توجد ملاحظة موجهة إليك — رقم الملاحظة: %s — النوع: %s — التاريخ: %s. للاطلاع عليها ادخل عبر الرابط الآمن: %s" % (
			settings.get("smsSenderName") or "TShahathiEx", note.get("noteNumber") or "",
			note.get("typeName") or "", note.get("noteDate") or "", link,
		)
		recipient = {
			"employeeId": emp.get("id") or "", "name": emp.get("name") or "",
			"phone": emp.get("phone") or "",
		}
		emp_user = next((u for u in state.get("users") or []
		                 if u.get("employeeId") == emp.get("id") and not u.get("disabled")), None)
		if emp_user:
			recipient["userId"] = emp_user.get("id") or ""
		msg = _queue_message(state, user, "note_directed", body_text, note=note, recipient=recipient, link=link)
		if emp_user:
			_notify(
				state, "notes_direct:%s" % note.get("id"), "note_directed", "info",
				"ملاحظة موجهة إليك",
				"توجد ملاحظة موجهة إليك برقم %s — افتح خدمتي الذاتية للاطلاع عليها" % (note.get("noteNumber") or ""),
				link="#/self?note=%s" % token, employee_id=emp.get("id") or "",
			)
		_log(state, note, "direct", "توجيه الملاحظة للموظف", user,
		     "توجيه إلى %s — سُجلت رسالة SMS بحالة غير مرسلة (البوابة غير متصلة)" % (emp.get("name") or ""))
		_audit(state, user, "direct_note", note.get("noteNumber") or note_id,
		       "توجيه الملاحظة %s إلى الموظف %s — الرسالة غير مرسلة (البوابة قيد التطوير)" % (
			       note.get("noteNumber") or "", emp.get("name") or ""))
		result = serialize_note(state, note, user, include_log=True)
		delivery = dict(msg)
	return {
		"data": result,
		"message": "تم توجيه الملاحظة للموظف %s وسُجلت رسالة SMS باسم المرسل %s. لم تُرسل الرسالة: %s." % (
			emp.get("name") or "", settings.get("smsSenderName") or "TShahathiEx", GATEWAY_LABEL),
		"delivery": delivery,
		"gateway": {"connected": False, "sender": settings.get("smsSenderName") or "TShahathiEx", "label": GATEWAY_LABEL},
	}


def delete_note(ctx, note_id):
	user = ctx.user
	missing = False
	with transaction(ctx) as state:
		note = find_note(state, note_id)
		if not note:
			missing = True
		else:
			_log(state, note, "delete_blocked", "محاولة حذف نهائي", user,
			     "ممنوع حذف الملاحظات نهائيًا — رُفضت المحاولة وسُجلت")
			_audit(state, user, "delete_blocked", note.get("noteNumber") or note_id,
			       "محاولة حذف الملاحظة %s نهائيًا — مرفوضة" % (note.get("noteNumber") or note_id))
			_notify(
				state, "notes_delete_blocked:%s:%s" % (note["id"], _now()),
				"notes_tamper", "danger", "محاولة حذف ملاحظة نهائيًا",
				"حاول %s حذف الملاحظة %s نهائيًا — الحذف ممنوع، استخدم الإلغاء مع تسجيل السبب" % (
					user.get("name") or "", note.get("noteNumber") or ""),
				link="#/notes", employee_id=note.get("employeeId") or "",
			)
	if missing:
		raise NotesError("الملاحظة غير موجودة", 404)
	raise NotesError("لا يمكن حذف الملاحظة حذفًا نهائيًا — استخدم خيار إلغاء الملاحظة مع تسجيل السبب", 403)


# ───────────────────────── الأنواع والإعدادات ─────────────────────────
def save_type(ctx, body, type_id=""):
	user = ctx.user
	body = body or {}
	with transaction(ctx) as state:
		types = state.setdefault("noteTypes", [])
		existing = next((t for t in types if t.get("id") == type_id), None) if type_id else None
		if type_id and not existing:
			raise NotesError("نوع الملاحظة غير موجود", 404)
		name = str(body.get("name") if "name" in body else (existing or {}).get("name") or "").strip()
		if not name:
			raise NotesError("اسم نوع الملاحظة مطلوب")
		if len(name) > 120:
			raise NotesError("اسم نوع الملاحظة طويل جدًا")
		duplicate = next((t for t in types if t.get("id") != type_id and str(t.get("name") or "").strip() == name), None)
		if duplicate:
			raise NotesError("يوجد نوع ملاحظة بنفس الاسم مسبقًا")
		polarity = str(body.get("polarity") if "polarity" in body else (existing or {}).get("polarity") or "neutral").strip()
		if polarity not in POLARITY_LABELS:
			raise NotesError("تصنيف النوع غير صالح — الاختيارات: إيجابية، سلبية، مالية، عامة")
		description = str(body.get("description") if "description" in body else (existing or {}).get("description") or "").strip()[:300]

		def flag(key, default):
			if key in body:
				return bool(body.get(key))
			if existing and key in existing:
				return bool(existing.get(key))
			return default

		now = _now()
		if existing:
			existing.update({
				"name": name, "description": description, "polarity": polarity,
				"requiresEvidence": flag("requiresEvidence", False),
				"requiresAmount": flag("requiresAmount", False),
				"active": flag("active", True),
				"order": int(num(body.get("order"), existing.get("order") or 99)) if "order" in body else int(num(existing.get("order"), 99)),
				"updatedAt": now, "updatedById": user.get("id") or "", "updatedByName": user.get("name") or "",
			})
			_log(state, None, "type_update", "تعديل نوع ملاحظة", user,
			     "النوع: %s%s" % (name, " — موقوف" if not existing.get("active") else ""))
			_audit(state, user, "type_update", existing.get("id"), "تعديل نوع ملاحظة: %s" % name)
			rec = dict(existing)
		else:
			max_order = max([int(num(t.get("order"), 0)) for t in types] + [0])
			rec = {
				"id": uid("nt_"), "name": name, "description": description, "polarity": polarity,
				"requiresEvidence": flag("requiresEvidence", False),
				"requiresAmount": flag("requiresAmount", False),
				"active": flag("active", True),
				"order": int(num(body.get("order"), max_order + 1)) if "order" in body else max_order + 1,
				"default": False, "createdAt": now,
				"createdById": user.get("id") or "", "createdByName": user.get("name") or "",
			}
			types.append(rec)
			_log(state, None, "type_create", "إضافة نوع ملاحظة", user, "النوع: %s" % name)
			_audit(state, user, "type_create", rec["id"], "إضافة نوع ملاحظة: %s" % name)
	return {**rec, "message": "تم حفظ نوع الملاحظة"}


def delete_type(ctx, type_id):
	user = ctx.user
	missing = False
	with transaction(ctx) as state:
		ntype = find_type(state, type_id)
		if not ntype:
			missing = True
		else:
			_log(state, None, "type_delete_blocked", "محاولة حذف نوع ملاحظة", user,
			     "حذف النوع ممنوع (%s) — يُوقف استخدامه فقط" % (ntype.get("name") or type_id))
			_audit(state, user, "type_delete_blocked", type_id,
			       "محاولة حذف نوع ملاحظة %s — مرفوضة" % (ntype.get("name") or type_id))
	if missing:
		raise NotesError("نوع الملاحظة غير موجود", 404)
	raise NotesError("لا يمكن حذف نوع الملاحظة — أوقف استخدامه للإبقاء على السجلات القديمة", 403)


def update_settings(ctx, body):
	user = ctx.user
	body = body or {}
	with transaction(ctx) as state:
		current = get_settings(state)

		def ival(key, lo, hi, default):
			if key not in body or body.get(key) in (None, ""):
				return max(lo, min(hi, int(num(current.get(key), default))))
			try:
				value = int(float(body.get(key)))
			except Exception:
				raise NotesError("قيمة غير صالحة للحقل %s" % key)
			if value < lo or value > hi:
				raise NotesError("قيمة الحقل %s يجب أن تكون بين %d و %d" % (key, lo, hi))
			return value

		updated = {
			"repetitionThreshold": ival("repetitionThreshold", 1, 100, 3),
			"repetitionWindowDays": ival("repetitionWindowDays", 0, 3650, 0),
			"qualityErrorThreshold": ival("qualityErrorThreshold", 1, 100, 3),
			"qualityErrorRate": ival("qualityErrorRate", 1, 100, 30),
			"smsSenderName": "TShahathiEx",
			"gatewayConnected": False,
		}
		before = {k: current.get(k) for k in updated}
		state["settings"]["notes"] = {**DEFAULT_NOTE_SETTINGS, **current, **updated}
		changed = ", ".join("%s: %s → %s" % (k, before.get(k), updated.get(k)) for k in updated if before.get(k) != updated.get(k))
		_log(state, None, "settings_update", "تعديل إعدادات الملاحظات", user, changed or "حفظ الإعدادات دون تغيير")
		_audit(state, user, "settings_update", "", "تعديل إعدادات الملاحظات: %s" % (changed or "—"))
		result = get_settings(state)
	return {"data": result, "message": "تم حفظ إعدادات الملاحظات"}


# ───────────────────────── القراءة والقوائم ─────────────────────────
def _matches(note, params):
	for key in ("employeeId", "branchId", "typeId", "status", "recorderId"):
		value = str(params.get(key) or "").strip()
		if value and str(note.get(key) or "") != value:
			return False
	for key in ("employeeNumber", "fundName", "circularNumber"):
		value = str(params.get(key) or "").strip().lower()
		if value and value not in str(note.get(key) or "").lower():
			return False
	from_date = str(params.get("from") or "").strip()[:10]
	to_date = str(params.get("to") or "").strip()[:10]
	day = str(note.get("noteDate") or "")[:10]
	if from_date and day < from_date:
		return False
	if to_date and day > to_date:
		return False
	ev_filter = str(params.get("evidence") or "").strip().lower()
	if ev_filter == "with" and not _evidence(note)["hasEvidence"]:
		return False
	if ev_filter == "without" and _evidence(note)["hasEvidence"]:
		return False
	q = str(params.get("q") or "").strip().lower()
	if q:
		hay = " ".join(str(note.get(k) or "") for k in (
			"noteNumber", "employeeName", "employeeNumber", "typeName", "details",
			"circularNumber", "fundName", "recorderName", "branchName", "cancelReasonLabel",
			"violationNumber", "amount",
		)).lower()
		if q not in hay:
			return False
	return True


def summary_counts(state):
	notes = state.get("notes") or []
	settings = get_settings(state)
	now = datetime.now()
	repeat = repetition_groups(state)
	quality = [r for r in quality_rows(state, now.year, now.month) if r["inputErrors"] >= int(num(settings.get("qualityErrorThreshold"), 3)) and r["errorRate"] >= int(num(settings.get("qualityErrorRate"), 30))]
	return {
		"active": len([n for n in notes if n.get("status") not in ("cancelled", "draft")]),
		"drafts": len([n for n in notes if n.get("status") == "draft"]),
		"archive": len([n for n in notes if n.get("status") == "cancelled"]),
		"converted": len([n for n in notes if n.get("status") == "converted"]),
		"new": len([n for n in notes if n.get("status") == "new"]),
		"reviewed": len([n for n in notes if n.get("status") == "reviewed"]),
		"saved": len([n for n in notes if n.get("status") == "saved"]),
		"repeatAlerts": len(repeat),
		"qualityAlerts": len(quality),
		"messagesPending": len([m for m in state.get("noteMessages") or [] if m.get("status") != "sent"]),
		"total": len(notes),
	}


def list_notes(state, user, params):
	params = params or {}
	scope = str(params.get("scope") or "active").lower()
	rows = list(state.get("notes") or [])
	if scope == "active":
		rows = [n for n in rows if n.get("status") != "cancelled"]
	elif scope == "archive":
		rows = [n for n in rows if n.get("status") == "cancelled"]
	elif scope == "drafts":
		rows = [n for n in rows if n.get("status") == "draft"]
	rows = [n for n in rows if _matches(n, params)]
	rows.sort(key=lambda n: ((n.get("noteDate") or ""), (n.get("createdAt") or "")), reverse=True)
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
		"data": [serialize_note(state, n, user) for n in rows],
		"total": total, "counts": summary_counts(state),
		"scope": scope,
	}


def meta(state, user):
	settings = get_settings(state)
	types = list_types(state)
	counts = summary_counts(state)
	emp_list = []
	for e in state.get("employees") or []:
		emp_list.append({
			"id": e.get("id"), "name": e.get("name") or "",
			"employeeNumber": e.get("employeeNumber") or "",
			"branchId": e.get("branchId") or "",
			"branchName": _branch_name(state, e.get("branchId")),
			"jobTitle": e.get("jobTitle") or "",
			"status": e.get("status") or "active",
			"fundName": _branch_name(state, e.get("branchId")),
		})
	emp_list.sort(key=lambda e: str(e.get("name") or ""))
	return {
		"types": [{**t, "polarityLabel": POLARITY_LABELS.get(t.get("polarity"), "")} for t in types],
		"settings": settings,
		"statuses": NOTE_STATUSES,
		"cancelReasons": CANCEL_REASONS,
		"polarities": [{"value": k, "label": v} for k, v in POLARITY_LABELS.items()],
		"evidenceTypes": EVIDENCE_TYPES,
		"messageStatuses": [{"value": k, "label": v} for k, v in MESSAGE_STATUS_LABELS.items()],
		"reports": REPORTS,
		"employees": emp_list,
		"branches": [{"id": b.get("id"), "name": b.get("name") or ""} for b in state.get("branches") or []],
		"permissions": {
			"view": _can(user, "view"), "add": _can(user, "add"),
			"edit": _can(user, "edit"), "manageTypes": _can(user, "edit"),
			"manageSettings": _can(user, "edit"), "reports": _can(user, "view"),
			"messages": _can(user, "view"), "direct": _can(user, "edit"),
			"cancel": _can(user, "edit"),
		},
		"gateway": {
			"connected": False, "sender": "TShahathiEx", "label": GATEWAY_LABEL,
			"note": "لا تُرسل رسائل SMS أو واتس الآن؛ تُسجل الرسائل كغير مرسلة إلى حين ربط البوابة في مرحلة لاحقة.",
		},
		"counts": counts,
		"currentUser": {"id": (user or {}).get("id"), "name": (user or {}).get("name")},
	}


def note_detail(state, note_id, user, params=None):
	note = find_note(state, note_id)
	if not note:
		raise NotesError("الملاحظة غير موجودة", 404)
	item = serialize_note(state, note, user, include_log=True)
	# الملاحظات المرتبطة بالتكرار
	if note.get("employeeId") and note.get("typeId") and note.get("status") not in ("cancelled", "draft"):
		groups = repetition_groups(state, note.get("employeeId"), note.get("typeId"))
		item["repetition"] = groups[0] if groups else None
	else:
		item["repetition"] = None
	return item


def list_alerts(state, user):
	now = datetime.now()
	quality = [r for r in quality_rows(state, now.year, now.month)]
	settings = get_settings(state)
	threshold = int(num(settings.get("qualityErrorThreshold"), 3))
	rate_limit = int(num(settings.get("qualityErrorRate"), 30))
	quality_alerts = [
		{**r, "isAlert": r["inputErrors"] >= threshold and r["errorRate"] >= rate_limit,
		 "threshold": threshold, "rateThreshold": rate_limit}
		for r in quality if r["inputErrors"] > 0
	]
	msgs = list_messages(state, {"limit": 10})
	return {
		"repeat": repetition_groups(state),
		"repeatThreshold": int(num(settings.get("repetitionThreshold"), 3)),
		"repeatWindowDays": int(num(settings.get("repetitionWindowDays"), 0)),
		"quality": quality_alerts,
		"qualityThreshold": threshold,
		"qualityRateThreshold": rate_limit,
		"alerts": list(reversed((state.get("noteAlerts") or [])[-100:])),
		"messages": msgs["data"][:10],
		"messagesCounts": msgs["counts"],
		"gateway": {"connected": False, "sender": "TShahathiEx", "label": GATEWAY_LABEL},
	}


def list_messages(state, params):
	params = params or {}
	rows = list(reversed(state.get("noteMessages") or []))
	status = str(params.get("status") or "").strip()
	purpose = str(params.get("purpose") or "").strip()
	if status:
		rows = [m for m in rows if m.get("status") == status]
	if purpose:
		rows = [m for m in rows if m.get("purpose") == purpose]
	q = str(params.get("q") or "").strip().lower()
	if q:
		rows = [m for m in rows if q in (" ".join(str(m.get(k) or "") for k in (
			"recipientName", "recipientPhone", "noteNumber", "body", "purpose", "statusLabel",
		))).lower()]
	counts = {}
	for m in state.get("noteMessages") or []:
		st = m.get("status") or "unknown"
		counts[st] = counts.get(st, 0) + 1
	limit = int(num(params.get("limit"), 300))
	return {"data": rows[:limit], "total": len(rows), "counts": counts,
	        "gateway": {"connected": False, "sender": "TShahathiEx", "label": GATEWAY_LABEL}}


def retry_message(ctx, msg_id):
	user = ctx.user
	with transaction(ctx) as state:
		msg = next((m for m in state.get("noteMessages") or [] if m.get("id") == msg_id), None)
		if not msg:
			raise NotesError("الرسالة غير موجودة", 404)
		msg["attempts"] = int(num(msg.get("attempts"))) + 1
		msg["lastAttemptAt"] = _now()
		msg["status"] = "not_configured"
		msg["statusLabel"] = MESSAGE_STATUS_LABELS["not_configured"]
		msg["lastError"] = "بوابة الرسائل غير متصلة — قيد التطوير"
		msg["confirmed"] = False
		msg["sentAt"] = None
		_audit(state, user, "message_retry", msg.get("id") or msg_id,
		       "محاولة إعادة إرسال رسالة ملاحظات — البوابة غير متصلة ولم تُرسل")
		result = dict(msg)
	return {"data": result, "message": "لم تُرسل الرسالة: %s" % GATEWAY_LABEL, "gateway": {"connected": False, "label": GATEWAY_LABEL}}


def list_log(state, params):
	params = params or {}
	rows = list(reversed(state.get("noteLog") or []))
	note_id = str(params.get("noteId") or "").strip()
	if note_id:
		rows = [l for l in rows if l.get("noteId") == note_id]
	action = str(params.get("action") or "").strip()
	if action:
		rows = [l for l in rows if l.get("action") == action]
	q = str(params.get("q") or "").strip().lower()
	if q:
		rows = [l for l in rows if q in (" ".join(str(l.get(k) or "") for k in (
			"noteNumber", "byName", "actionLabel", "details",
		))).lower()]
	from_date = str(params.get("from") or "").strip()[:10]
	to_date = str(params.get("to") or "").strip()[:10]
	if from_date:
		rows = [l for l in rows if str(l.get("at") or "")[:10] >= from_date]
	if to_date:
		rows = [l for l in rows if str(l.get("at") or "")[:10] <= to_date]
	limit = int(num(params.get("limit"), 300))
	return {"data": rows[:limit], "total": len(rows)}


def my_notes(state, user):
	emp_id = (user or {}).get("employeeId") or ""
	if not emp_id:
		return {"data": []}
	rows = [
		n for n in state.get("notes") or []
		if n.get("employeeId") == emp_id
		and n.get("directedToEmployee") is True
		and n.get("status") not in ("cancelled", "draft")
		and n.get("noteNumber")
	]
	rows.sort(key=lambda n: ((n.get("noteDate") or ""), (n.get("createdAt") or "")), reverse=True)
	return {"data": [serialize_public(state, n) for n in rows]}


def shared_note(state, user, token):
	token = str(token or "").strip()
	if not token:
		raise NotesError("رابط غير صالح", 404)
	note = next((n for n in state.get("notes") or []
	             if n.get("accessToken") == token
	             and n.get("directedToEmployee") is True
	             and n.get("status") not in ("cancelled", "draft")), None)
	if not note:
		raise NotesError("الرابط غير صالح أو الملاحظة غير موجهة", 404)
	if not user or not user.get("employeeId") or user.get("employeeId") != note.get("employeeId"):
		raise NotesError("هذه الملاحظة غير موجهة لحسابك", 403)
	expires = str(note.get("tokenExpiresAt") or "")
	if expires and _now() > expires:
		raise NotesError("انتهت صلاحية الرابط — ادخل إلى خدمتي الذاتية لعرض الملاحظات الموجهة إليك", 410)
	return {"data": serialize_public(state, note)}


# ───────────────────────── التقارير ─────────────────────────
REPORTS = [
	{"id": "daily_notes", "name": "تقرير الملاحظات اليومية", "description": "ملاحظات يوم محدد", "filters": ["date"]},
	{"id": "monthly_notes", "name": "تقرير الملاحظات الشهرية", "description": "ملاحظات شهر محدد", "filters": ["year", "month"]},
	{"id": "employee_notes", "name": "تقرير ملاحظات موظف محدد", "description": "جميع ملاحظات موظف خلال فترة", "filters": ["employee", "from", "to"]},
	{"id": "branch_notes", "name": "تقرير ملاحظات فرع محدد", "description": "ملاحظات موظفي فرع خلال فترة", "filters": ["branch", "from", "to"]},
	{"id": "fund_notes", "name": "تقرير ملاحظات صندوق محدد", "description": "ملاحظات صندوق أو فرع محدد", "filters": ["fund", "from", "to"]},
	{"id": "positive_negative", "name": "تقرير الملاحظات الإيجابية والسلبية", "description": "الملاحظات الإيجابية والسلوكية/السلبية", "filters": ["type", "from", "to"]},
	{"id": "financial_notes", "name": "تقرير الملاحظات المالية", "description": "ملاحظات العجز والزيادة والفروقات والأخطاء المالية", "filters": ["type", "from", "to"]},
	{"id": "repeated_notes", "name": "تقرير الملاحظات المتكررة (ثلاث مرات)", "description": "الملاحظات التي بلغت حد التكرار", "filters": ["from", "to"]},
	{"id": "converted_notes", "name": "تقرير الملاحظات المحولة إلى مخالفات", "description": "الملاحظات التي تحولت إلى مخالفة مع رقم المخالفة", "filters": ["from", "to"]},
	{"id": "archive_notes", "name": "تقرير المحفوظة والملغاة (الأرشيف المقفل)", "description": "فصل الأرشيف المقفل للملاحظات الملغاة عن السجلات النشطة", "filters": ["status", "from", "to"]},
	{"id": "quality_notes", "name": "تقرير رقابة جودة إدخال الملاحظات", "description": "عدد ملاحظات كل مستخدم وأخطاء الإدخال ونسبتها الشهرية", "filters": ["year", "month"]},
]

_COMMON_COLUMNS = [
	{"key": "noteNumber", "label": "رقم الملاحظة"},
	{"key": "noteDate", "label": "التاريخ"},
	{"key": "noteTime", "label": "الوقت"},
	{"key": "employeeName", "label": "الموظف"},
	{"key": "employeeNumber", "label": "الرقم الوظيفي"},
	{"key": "branchName", "label": "الفرع"},
	{"key": "fundName", "label": "الصندوق"},
	{"key": "typeName", "label": "نوع الملاحظة"},
	{"key": "polarityLabel", "label": "التصنيف"},
	{"key": "details", "label": "تفاصيل الواقعة"},
	{"key": "amount", "label": "المبلغ", "align": "left"},
	{"key": "circularNumber", "label": "رقم التعميم"},
	{"key": "statusLabel", "label": "الحالة"},
	{"key": "evidenceLabel", "label": "الأدلة"},
	{"key": "recorderName", "label": "مسجل الملاحظة"},
	{"key": "violationNumber", "label": "رقم المخالفة"},
	{"key": "cancelledAt", "label": "تاريخ الإلغاء"},
	{"key": "cancelReason", "label": "سبب الإلغاء"},
	{"key": "scopeLabel", "label": "التصنيف الأرشيفي"},
]


def _report_row(state, note):
	ev = _evidence(note)
	labels = {e["key"]: e["label"] for e in EVIDENCE_TYPES}
	ev_label = "، ".join(labels.get(k, k) for k in ev["keys"]) if ev["keys"] else "بدون دليل"
	ntype = find_type(state, note.get("typeId"))
	emp = _load_employee(state, note.get("employeeId"))
	cancel_reason = ""
	if note.get("status") == "cancelled":
		cancel_reason = note.get("cancelReasonLabel") or ""
		if note.get("cancelReasonText"):
			cancel_reason += " — " + note.get("cancelReasonText")
	return {
		"id": note.get("id"),
		"noteNumber": note.get("noteNumber") or "",
		"noteDate": note.get("noteDate") or "",
		"noteTime": note.get("noteTime") or "",
		"employeeName": (emp or {}).get("name") or note.get("employeeName") or "",
		"employeeNumber": (emp or {}).get("employeeNumber") or note.get("employeeNumber") or "",
		"employeeId": note.get("employeeId") or "",
		"branchName": _branch_name(state, (emp or {}).get("branchId") or note.get("branchId")),
		"fundName": note.get("fundName") or "",
		"typeName": (ntype or {}).get("name") or note.get("typeName") or "",
		"typeId": note.get("typeId") or "",
		"typePolarity": (ntype or {}).get("polarity") or note.get("typePolarity") or "",
		"polarityLabel": POLARITY_LABELS.get((ntype or {}).get("polarity") or note.get("typePolarity"), ""),
		"details": note.get("details") or "",
		"amount": note.get("amount") if note.get("amount") not in (None, "") else "",
		"circularNumber": note.get("circularNumber") or "",
		"status": note.get("status") or "",
		"statusLabel": NOTE_STATUS_LABELS.get(note.get("status"), note.get("status") or ""),
		"evidenceLabel": ev_label,
		"recorderName": note.get("recorderName") or "",
		"violationNumber": note.get("violationNumber") or "",
		"cancelledAt": note.get("cancelledAt") or "",
		"cancelReason": cancel_reason,
		"scopeLabel": "أرشيف مقفل (ملغاة)" if note.get("status") == "cancelled" else (
			"سجل نشط (محفوظة)" if note.get("status") == "saved" else "سجل نشط"),
		"createdAt": note.get("createdAt") or "",
	}


def _active_notes(state):
	return [n for n in state.get("notes") or [] if n.get("status") not in ("cancelled", "draft")]


def _filter_common(state, rows, filters, allow_cancelled=False):
	out = []
	for n in rows:
		if not allow_cancelled and n.get("status") in ("cancelled", "draft"):
			continue
		if str(filters.get("from") or "")[:10] and (n.get("noteDate") or "") < str(filters.get("from"))[:10]:
			continue
		if str(filters.get("to") or "")[:10] and (n.get("noteDate") or "") > str(filters.get("to"))[:10]:
			continue
		if filters.get("typeId") and n.get("typeId") != filters.get("typeId"):
			continue
		if filters.get("branchId") and n.get("branchId") != filters.get("branchId"):
			continue
		if filters.get("employeeId") and n.get("employeeId") != filters.get("employeeId"):
			continue
		if filters.get("recorderId") and n.get("recorderId") != filters.get("recorderId"):
			continue
		out.append(n)
	return out


def run_report(state, report_id, filters=None):
	filters = filters or {}
	report_id = str(report_id or "daily_notes").strip()
	settings = get_settings(state)
	now = datetime.now()
	rows = []
	columns = list(_COMMON_COLUMNS)
	name = next((r["name"] for r in REPORTS if r["id"] == report_id), "")
	if report_id == "daily_notes":
		day = str(filters.get("date") or today_iso())[:10]
		rows = [_report_row(state, n) for n in _active_notes(state) if (n.get("noteDate") or "") == day]
	elif report_id == "monthly_notes":
		year = int(num(filters.get("year"), now.year)) or now.year
		month = int(num(filters.get("month"), now.month)) or now.month
		prefix = "%04d-%02d" % (year, month)
		rows = [_report_row(state, n) for n in _active_notes(state) if str(n.get("noteDate") or "").startswith(prefix)]
	elif report_id == "employee_notes":
		emp_id = str(filters.get("employeeId") or "").strip()
		if not emp_id:
			raise NotesError("اختر الموظف المطلوب لتقرير ملاحظاته")
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if n.get("employeeId") == emp_id]
	elif report_id == "branch_notes":
		branch_id = str(filters.get("branchId") or "").strip()
		if not branch_id:
			raise NotesError("اختر الفرع المطلوب لتقرير ملاحظاته")
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if n.get("branchId") == branch_id]
	elif report_id == "fund_notes":
		fund = str(filters.get("fund") or filters.get("fundName") or "").strip().lower()
		if not fund:
			raise NotesError("اكتب اسم الصندوق المطلوب لتقرير ملاحظاته")
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if fund in str(n.get("fundName") or n.get("branchName") or "").lower()]
	elif report_id == "positive_negative":
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if (find_type(state, n.get("typeId")) or {}).get("polarity") in ("positive", "negative")]
		columns = [{"key": "polarityLabel", "label": "التصنيف"}] + [c for c in columns if c["key"] != "polarityLabel"]
	elif report_id == "financial_notes":
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if (find_type(state, n.get("typeId")) or {}).get("polarity") == "financial"]
	elif report_id == "repeated_notes":
		groups = repetition_groups(state, from_date=str(filters.get("from") or "")[:10],
		                           to_date=str(filters.get("to") or "")[:10])
		columns = [
			{"key": "employeeName", "label": "الموظف"},
			{"key": "employeeNumber", "label": "الرقم الوظيفي"},
			{"key": "branchName", "label": "الفرع"},
			{"key": "typeName", "label": "نوع الملاحظة"},
			{"key": "count", "label": "عدد التكرارات", "align": "left"},
			{"key": "threshold", "label": "حد التنبيه", "align": "left"},
			{"key": "noteNumbersLabel", "label": "أرقام الملاحظات"},
			{"key": "datesLabel", "label": "تواريخ التسجيل"},
			{"key": "windowLabel", "label": "نافذة التكرار"},
		]
		rows = [{
			"employeeName": g["employeeName"], "employeeNumber": g["employeeNumber"],
			"branchName": g["branchName"], "typeName": g["typeName"],
			"count": g["count"], "threshold": g["threshold"],
			"noteNumbersLabel": "، ".join(g["noteNumbers"]),
			"datesLabel": "، ".join(g["dates"]),
			"windowLabel": "كل الفترات" if not g["windowDays"] else "%d يومًا" % g["windowDays"],
		} for g in groups]
	elif report_id == "converted_notes":
		rows = [_report_row(state, n) for n in _filter_common(state, _active_notes(state), filters)
		        if n.get("status") == "converted"]
	elif report_id == "archive_notes":
		mode = str(filters.get("status") or "all").strip()
		rows = []
		for n in _filter_common(state, state.get("notes") or [], filters, allow_cancelled=True):
			if n.get("status") == "draft":
				continue
			if mode == "saved" and n.get("status") != "saved":
				continue
			if mode == "cancelled" and n.get("status") != "cancelled":
				continue
			if mode == "all" and n.get("status") not in ("saved", "cancelled"):
				continue
			rows.append(_report_row(state, n))
		# فصل الأرشيف المقفل عن السجلات النشطة: النشطة أولاً ثم الملغاة
		rows.sort(key=lambda r: (0 if r["status"] == "saved" else 1, r.get("noteDate") or ""), reverse=False)
	elif report_id == "quality_notes":
		year = int(num(filters.get("year"), now.year)) or now.year
		month = int(num(filters.get("month"), now.month)) or now.month
		columns = [
			{"key": "userName", "label": "المستخدم"},
			{"key": "monthLabel", "label": "الشهر"},
			{"key": "totalNotes", "label": "إجمالي الإدخالات", "align": "left"},
			{"key": "inputErrors", "label": "أخطاء الإدخال (ملغاة)", "align": "left"},
			{"key": "commonErrorType", "label": "نوع الخطأ الأكثر تكرارًا"},
			{"key": "errorRate", "label": "نسبة الأخطاء %", "align": "left"},
			{"key": "lastCancelledAt", "label": "آخر إلغاء"},
		]
		rows = quality_rows(state, year, month)
	else:
		raise NotesError("التقرير المطلوب غير موجود", 404)
	# ترتيب موحد للسجلات
	if report_id not in ("quality_notes", "repeated_notes"):
		rows.sort(key=lambda r: ((r.get("noteDate") or ""), (r.get("noteTime") or "")), reverse=True)
		# في تقرير الأرشيف نُبقي النشطة أولاً
		if report_id == "archive_notes":
			rows.sort(key=lambda r: 0 if r.get("status") == "saved" else 1)
	return {
		"id": report_id, "name": name or "تقرير الملاحظات",
		"columns": columns, "rows": rows, "count": len(rows),
		"generatedAt": _now(),
		"threshold": {
			"repetition": int(num(settings.get("repetitionThreshold"), 3)),
			"windowDays": int(num(settings.get("repetitionWindowDays"), 0)),
			"qualityErrors": int(num(settings.get("qualityErrorThreshold"), 3)),
			"qualityRate": int(num(settings.get("qualityErrorRate"), 30)),
		},
	}
