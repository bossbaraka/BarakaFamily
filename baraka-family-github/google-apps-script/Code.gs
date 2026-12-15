/**
 * عائلة بركة — مستقبل تحديث بيانات الأسرة إلى Google Sheets.
 * Google Apps Script Web App · v2.1
 *
 * النشر: Extensions → Apps Script → الصق الملف → Deploy → New deployment
 * النوع Web app، التنفيذ باسمك، ومن لديه صلاحية: Anyone.
 *
 * حافظ على ترتيب COLUMNS مطابقًا لـ index.html وsheet-template.csv.
 */
const SHEET_NAME = 'Submissions';
const SECURITY_SHEET = 'Security';
const SHEET_ID = '';       // ضع هنا معرّف Google Sheet؛ مهم عند النشر كـ Web App
const SECRET = '';         // اختياري: يجب أن يطابق SHEETS_TOKEN في index.html
const ADMIN_KEY = '';      // اختياري: يحمي setup=1 وعمليات الصيانة
const ALLOWED_SOURCES = []; // اختياري: ['https://example.org/']
const MAX_PAYLOAD = 48 * 1024;
const MIN_FILL_SECONDS = 4;
const MAX_FILL_HOURS = 6;
const MAX_LEN = 300;
const MAX_LEN_LONG = 1000;
const GOVERNORATES = ['شمال غزة', 'محافظة غزة', 'المحافظة الوسطى', 'خان يونس', 'رفح', 'خارج قطاع غزة'];
const REQUIRED = ['full_name','family_name','id_number','phone','governorate','family_size','consent','accurate'];
const RATE = { perMinute:40, perHour:400, perId:5, perPhone:5 };

// ترتيب الأعمدة مطابق لمصفوفة COLUMNS في index.html وsheet-template.csv.
const COLUMNS = [
  {key:'ref', label:'الرقم المرجعي', width:150, max:30},
  {key:'submitted_at', label:'تاريخ التحديث', width:160, max:40},
  {key:'status', label:'حالة التحديث', width:120, max:40},
  {key:'full_name', label:'الاسم الكامل', width:170, max:120},
  {key:'id_number', label:'رقم الهوية', width:110, max:20},
  {key:'birth_year', label:'سنة الميلاد', width:90, max:4},
  {key:'gender', label:'الجنس', width:70, max:10},
  {key:'relation', label:'صفة مقدم البيانات', width:150, max:60},
  {key:'husband_name', label:'اسم الزوج', width:150, max:80},
  {key:'phone', label:'رقم الجوال', width:120, max:20},
  {key:'whatsapp', label:'رقم واتساب', width:120, max:20},
  {key:'email', label:'البريد الإلكتروني', width:180, max:120},
  {key:'alt_contact', label:'وسيلة تواصل بديلة', width:180, max:120},
  {key:'family_name', label:'اسم الفرع', width:130, max:60},
  {key:'family_size', label:'عدد أفراد الأسرة', width:110, max:3},
  {key:'children_under18', label:'أطفال دون 18', width:100, max:3},
  {key:'elderly_60plus', label:'كبار السن 60+', width:100, max:3},
  {key:'persons_disability', label:'ذوو إعاقة', width:90, max:3},
  {key:'chronic_illness', label:'أمراض مزمنة', width:100, max:3},
  {key:'infants_or_pregnant', label:'رضّع أو حوامل', width:110, max:6},
  {key:'female_headed', label:'أسرة تعيلها امرأة', width:130, max:6},
  {key:'families_in_shelter', label:'أسر في نفس المأوى', width:130, max:3},
  {key:'governorate', label:'المحافظة', width:120, max:30},
  {key:'city_or_area', label:'البلدة / الحي', width:150, max:80},
  {key:'landmark', label:'أقرب معلم', width:170, max:140},
  {key:'shelter_type', label:'نوع المأوى', width:160, max:60},
  {key:'tenure', label:'وضع السكن', width:130, max:60},
  {key:'displaced_since', label:'بداية النزوح', width:140, max:60},
  {key:'shelter_notes', label:'وصف المأوى', width:220, max:MAX_LEN_LONG},
  {key:'needs', label:'الاحتياجات', width:240, max:MAX_LEN_LONG},
  {key:'top_priority', label:'الأولوية القصوى', width:160, max:80},
  {key:'needs_details', label:'تفاصيل الاحتياج', width:240, max:MAX_LEN_LONG},
  {key:'aid_before', label:'مساعدة سابقة', width:120, max:10},
  {key:'aid_from', label:'الجهة المقدمة للمساعدة', width:200, max:120},
  {key:'injured', label:'مصابون في الأسرة', width:130, max:6},
  {key:'evacuation_needed', label:'إخلاء طبي', width:110, max:6},
  {key:'medical_details', label:'تفاصيل الحالات الطبية', width:240, max:MAX_LEN_LONG},
  {key:'mobility_needs', label:'صعوبة في التنقل', width:140, max:6},
  {key:'notes', label:'ملاحظات إضافية', width:220, max:MAX_LEN_LONG},
  {key:'consent', label:'موافقة على المعالجة', width:150, max:6},
  {key:'accurate', label:'إقرار بصحة البيانات', width:150, max:6},
  {key:'contact_ok', label:'موافقة على التواصل', width:150, max:6},
  {key:'source', label:'المصدر', width:240, max:500}
];

function doPost(e) {
  let p = {};
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    if (!raw || raw.length > MAX_PAYLOAD) return json_({ok:false, error:'حجم البيانات غير مقبول'});
    p = JSON.parse(raw);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return json_({ok:false, error:'بيانات غير صالحة'});
    if (String(p.website || '').trim()) return json_({ok:false, error:'تعذّر إرسال تحديث البيانات'});
    if (SECRET && String(p.token || '') !== SECRET) return json_({ok:false, error:'تعذّر إرسال تحديث البيانات'});
    if (ALLOWED_SOURCES.length && !ALLOWED_SOURCES.some(function (s) { return String(p.source || '').indexOf(s) === 0; })) {
      logAttempt_('مصدر غير مسموح', p);
      return json_({ok:false, error:'تعذّر إرسال تحديث البيانات'});
    }

    const ref = String(p.ref || '').trim();
    if (!/^BRK-\d{4}-\d{5}$/.test(ref)) return json_({ok:false, error:'الرقم المرجعي غير صالح'});
    const submitted = Date.parse(p.submitted_at);
    const started = Date.parse(p.started_at);
    if (!isFinite(submitted) || !isFinite(started)) return json_({ok:false, error:'بيانات التوقيت غير صالحة'});
    const elapsed = submitted - started;
    if (elapsed < MIN_FILL_SECONDS * 1000 || elapsed > MAX_FILL_HOURS * 3600000) {
      logAttempt_('زمن تعبئة غير منطقي', p);
      return json_({ok:false, error:'تعذّر إرسال تحديث البيانات'});
    }
    const missing = REQUIRED.filter(function (k) { return !String(p[k] == null ? '' : p[k]).trim(); });
    if (missing.length) return json_({ok:false, error:'بعض الحقول الإلزامية ناقصة'});
    if (String(p.consent) !== 'نعم' || String(p.accurate) !== 'نعم') return json_({ok:false, error:'يرجى إكمال الإقرار والموافقة'});
    if (String(p.full_name).trim().length < 3 || String(p.family_name).trim().length > 60) return json_({ok:false, error:'الاسم غير صالح'});
    const familyNorm = normText_(p.family_name);
    if (['بركه', 'عايله بركه', 'ال بركه', 'البركه'].indexOf(familyNorm) >= 0) return json_({ok:false, error:'اسم الفرع مطلوب بدلًا من اسم العائلة'});
    const isWife = String(p.gender) === 'أنثى' && String(p.relation) === 'زوج أو زوجة';
    if (isWife && !String(p.husband_name || '').trim()) return json_({ok:false, error:'يرجى إدخال اسم الزوج'});

    const id = String(p.id_number).trim();
    if (!/^[0-9A-Za-z\-]{4,20}$/.test(id)) return json_({ok:false, error:'رقم الهوية غير صالح'});
    const phone = String(p.phone).replace(/[\s\-()]/g, '');
    if (!/^(\+?97[02]|0)?5\d{8}$/.test(phone)) return json_({ok:false, error:'رقم الجوال غير صالح'});
    if (GOVERNORATES.indexOf(String(p.governorate)) < 0) return json_({ok:false, error:'المحافظة غير صالحة'});
    if (!/^\d{1,2}$/.test(String(p.family_size)) || Number(p.family_size) < 1 || Number(p.family_size) > 40) {
      return json_({ok:false, error:'عدد أفراد الأسرة غير صالح'});
    }
    if (!checkRate_(id, phone)) {
      logAttempt_('تجاوز حدّ المعدل', p);
      return json_({ok:false, error:'تم إرسال تحديثات كثيرة، يُرجى المحاولة لاحقًا'});
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sheet = getSheet_();
      ensureHeaders_(sheet);
      const data = sheet.getDataRange().getValues();
      const refCol = index_('ref');
      const idCol = index_('id_number');
      const nameCol = index_('full_name');
      const husbandCol = index_('husband_name');
      const genderCol = index_('gender');
      const idNorm = normId_(id);
      const husbandNorm = normText_(p.husband_name);
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][refCol]) === ref) return json_({ok:true, ref:ref, duplicate:true});
        if (normId_(data[i][idCol]) === idNorm) return json_({ok:false, error:'رقم الهوية هذا مسجل مسبقًا في قاعدة البيانات'});
        if (isWife && husbandNorm) {
          const maleNameMatch = String(data[i][genderCol]) === 'ذكر' && normText_(data[i][nameCol]) === husbandNorm;
          const husbandMatch = normText_(data[i][husbandCol]) === husbandNorm;
          if (maleNameMatch || husbandMatch) {
            return json_({ok:false, error:'لا يمكن تسجيل الزوجة باسمها لأن اسم الزوج مسجل مسبقًا في قاعدة البيانات'});
          }
        }
      }
      const row = COLUMNS.map(function (c) {
        if (c.key === 'ref') return ref;
        if (c.key === 'status') return 'جديد';
        if (c.key === 'submitted_at') return new Date(submitted);
        let v = p[c.key];
        if (Array.isArray(v)) v = v.join('، ');
        if (v === true) v = 'نعم';
        if (v === false) v = 'لا';
        return safeCell_(sanitize_(v, c.max || MAX_LEN));
      });
      sheet.appendRow(row);
      const last = sheet.getLastRow();
      if (last > 2) sheet.getRange(2, 1, last - 1, COLUMNS.length)
        .sort([{column:index_('submitted_at') + 1, ascending:false}]);
      return json_({ok:true, ref:ref, duplicate:false});
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    logAttempt_('خطأ داخلي', p);
    return json_({ok:false, error:'تعذّر حفظ البيانات، حاول مجددًا لاحقًا'});
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.setup === '1') {
      if (ADMIN_KEY && p.key !== ADMIN_KEY) return json_({ok:false, error:'غير مصرّح'});
      const sh = getSheet_();
      ensureHeaders_(sh);
      return ContentService.createTextOutput('تم إعداد سجل تحديث بيانات عائلة بركة: ' + SHEET_NAME)
        .setMimeType(ContentService.MimeType.TEXT);
    }
    if (p.ref) {
      const sh = getSheet_();
      ensureHeaders_(sh);
      const values = sh.getDataRange().getValues();
      const ix = index_('ref');
      const exists = values.slice(1).some(function (row) { return String(row[ix]) === String(p.ref); });
      const result = JSON.stringify({ok:true, exists:exists});
      if (p.callback && /^[A-Za-z_$][\w$]{0,80}$/.test(String(p.callback))) {
        return ContentService.createTextOutput(String(p.callback) + '(' + result + ');')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return json_({ok:true, exists:exists});
    }
    return json_({ok:true, service:'عائلة بركة — استمارة تحديث بيانات الأسرة', version:'2.1', columns:COLUMNS.length});
  } catch (err) {
    return json_({ok:false, error:'خطأ في الخدمة'});
  }
}

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('عائلة بركة')
      .addItem('إنشاء / فحص الترويسة', 'setupHeaders')
      .addSeparator().addItem('حذف التحديثات الأقدم من 365 يومًا', 'deleteOldYear')
      .addToUi();
  } catch (err) {}
}
function setupHeaders() {
  const sh = getSheet_(); ensureHeaders_(sh);
  try { SpreadsheetApp.getUi().alert('الترويسة جاهزة في ورقة: ' + SHEET_NAME); } catch (err) {}
}
function deleteOldYear() {
  if (!ADMIN_KEY) throw new Error('اضبط ADMIN_KEY أولًا لحماية عملية الحذف.');
  const sh = getSheet_(); ensureHeaders_(sh);
  const ix = index_('submitted_at') + 1;
  const cutoff = Date.now() - 365 * 86400000;
  const rows = sh.getDataRange().getValues();
  let removed = 0;
  for (let i = rows.length - 1; i >= 1; i--) {
    const d = rows[i][ix - 1] instanceof Date ? rows[i][ix - 1].getTime() : Date.parse(rows[i][ix - 1]);
    if (isFinite(d) && d < cutoff) { sh.deleteRow(i + 1); removed++; }
  }
  try { SpreadsheetApp.getUi().alert('تم حذف ' + removed + ' صفًا قديمًا.'); } catch (err) {}
}

function getSpreadsheet_() {
  const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('ضع معرّف Google Sheet في SHEET_ID قبل نشر Web App.');
  return ss;
}
function getSheet_() {
  const ss = getSpreadsheet_();
  return ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
}
function ensureHeaders_(sh) {
  const expected = COLUMNS.map(function (c) { return c.label; });
  const lastCol = sh.getLastColumn();
  if (sh.getLastRow() === 0 || lastCol === 0) {
    sh.getRange(1, 1, 1, expected.length).setValues([expected]);
  } else {
    const actual = sh.getRange(1, 1, 1, Math.max(lastCol, expected.length)).getValues()[0];
    const used = actual.slice(0, lastCol).map(String);
    if (used.length !== expected.length || expected.some(function (v, i) { return used[i] !== v; })) {
      throw new Error('ترويسة الشيت لا تطابق إصدار النموذج. أنشئ ورقة Submissions جديدة أو طابق الأعمدة يدويًا دون حذف البيانات.');
    }
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, expected.length).setFontWeight('bold').setBackground('#155B3D').setFontColor('#FFFFFF');
  sh.setRightToLeft(true);
  COLUMNS.forEach(function (c, i) { sh.setColumnWidth(i + 1, c.width); });
}
function index_(key) {
  for (let i = 0; i < COLUMNS.length; i++) if (COLUMNS[i].key === key) return i;
  throw new Error('عمود غير معروف: ' + key);
}
function checkRate_(id, phone) {
  const cache = CacheService.getScriptCache();
  const minute = Math.floor(Date.now() / 60000);
  const hour = Math.floor(Date.now() / 3600000);
  if (hit_(cache, 'm_' + minute, RATE.perMinute, 70)) return false;
  if (hit_(cache, 'h_' + hour, RATE.perHour, 3700)) return false;
  if (id && hit_(cache, 'id_' + id, RATE.perId, 3700)) return false;
  if (phone && hit_(cache, 'ph_' + phone, RATE.perPhone, 3700)) return false;
  return true;
}
function hit_(cache, key, max, ttl) {
  const n = Number(cache.get(key) || 0);
  if (n >= max) return true;
  cache.put(key, String(n + 1), ttl);
  return false;
}
function sanitize_(value, max) {
  let s = value == null ? '' : String(value);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > max ? s.slice(0, max) : s;
}
function normText_(value) {
  return String(value == null ? '' : value)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
function normId_(value) {
  return normText_(translateDigits_(value)).replace(/[\s\-/]+/g, '').toUpperCase();
}
function translateDigits_(value) {
  return String(value == null ? '' : value).replace(/[٠-٩۰-۹]/g, function (d) {
    const c = d.codePointAt(0);
    return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660);
  });
}
function safeCell_(value) {
  const s = String(value == null ? '' : value);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function logAttempt_(reason, p) {
  try {
    const ss = getSpreadsheet_();
    const sh = ss.getSheetByName(SECURITY_SHEET) || ss.insertSheet(SECURITY_SHEET);
    if (sh.getLastRow() === 0) sh.appendRow(['وقت المحاولة','السبب','الرقم المرجعي','المصدر']);
    sh.appendRow([new Date(), String(reason).slice(0,100), String((p || {}).ref || '').slice(0,30), String((p || {}).source || '').slice(0,200)]);
  } catch (err) { console.error(err); }
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
