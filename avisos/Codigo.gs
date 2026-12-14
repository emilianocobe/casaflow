/* =========================================================
   CasaFlow · Avisos por mail (Google Apps Script)

   Lee la agenda de la app nueva (Firestore) y manda, desde el Gmail
   de quien creó la casa:
     - todos los días a las 19 h: a cada persona que mañana tiene un bloque,
       un recordatorio (los domingos no, porque ya le llegó la semana);
     - los domingos a las 18 h: a cada persona, su semana y el plan del equipo;
     - a la administración: un resumen con los cambios del equipo y los
       bloques sin cubrir (el diario, solo si hay algo para contar).

   Instalación (una sola vez): ver avisos/LEEME.md en el repositorio.
   Funciones para ejecutar a mano desde el editor:
     instalar()  → programa los envíos y te manda los mails de prueba a vos
     probar()    → solo te manda los mails de prueba a vos (no a ellas)
     desinstalar() → deja de mandar avisos
   ========================================================= */

var CONFIG = {
  PROJECT_ID: 'casaflow-7c970',
  HOGAR_ID: '',                 // vacío = se busca solo la casa que creó esta cuenta de Google
  APP_URL: 'https://emilianocobe.github.io/casaflow/nueva/',
  TZ: 'America/Argentina/Buenos_Aires',
  HORA_DIARIO: 19,
  HORA_SEMANAL: 18,
  FIRMA: '',                    // vacío = el nombre de quien creó la casa, como figura en la app
};

var BLOQUES = {
  M: { label: 'Mañana', range: '8 a 13', hours: 5 },
  T: { label: 'Tarde', range: '13 a 19', hours: 6 },
};
var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* ================= funciones para ejecutar ================= */

function instalar() {
  desinstalar();
  ScriptApp.newTrigger('avisoDiario').timeBased().everyDays(1).atHour(CONFIG.HORA_DIARIO).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('avisoSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(CONFIG.HORA_SEMANAL).inTimezone(CONFIG.TZ).create();
  var n = probar();
  Logger.log('Listo: avisos programados (diario a las ' + CONFIG.HORA_DIARIO + ' h, semanal los domingos a las ' +
    CONFIG.HORA_SEMANAL + ' h). Te mandé ' + n + ' mails de prueba.');
  marcarEstado_({ instalado: new Date().toISOString() });
}

function desinstalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['avisoDiario', 'avisoSemanal'].indexOf(t.getHandlerFunction()) > -1) ScriptApp.deleteTrigger(t);
  });
}

/** Te manda a vos (y solo a vos) cómo se ven los mails, con los datos reales. */
function probar() {
  var yo = Session.getEffectiveUser().getEmail();
  var hoy = hoyAR_();
  var datos = cargar_(hoy, addDays_(hoy, 21));
  var n = 0;
  // el próximo día con bloques, para el recordatorio diario
  for (var i = 1; i <= 14; i++) {
    var d = addDays_(hoy, i);
    var del = datos.reservas.filter(function (r) { return r.date === d; });
    if (!del.length) continue;
    var p = persona_(datos, del[0].staffId);
    var m = mailDiario_(datos, p, del.filter(function (r) { return r.staffId === p._id; }), d, hoy);
    enviar_(yo, '[Prueba] ' + m.subject, m.html, datos); n++;
    break;
  }
  var lunes = proximoLunes_(hoy);
  var semana = rango_(lunes, 7);
  var alguien = datos.reservas.filter(function (r) { return semana.indexOf(r.date) > -1; })[0];
  if (alguien) {
    var ms = mailSemanal_(datos, persona_(datos, alguien.staffId), semana, hoy);
    enviar_(yo, '[Prueba] ' + ms.subject, ms.html, datos); n++;
  }
  var ma = mailAdminSemanal_(datos, semana, hoy);
  enviar_(yo, '[Prueba] ' + ma.subject, ma.html, datos); n++;
  return n;
}

/* ================= lo que corre solo ================= */

function avisoDiario() {
  var hoy = hoyAR_();
  var manana = addDays_(hoy, 1);
  var datos = cargar_(addDays_(hoy, -1), addDays_(hoy, 4));
  var n = 0;
  // los domingos no: ya les llegó la semana entera, que arranca mañana
  if (diaSemana_(hoy) !== 0) {
    agrupar_(datos.reservas.filter(function (r) { return r.date === manana; })).forEach(function (g) {
      var p = persona_(datos, g.sid);
      if (!recibe_(p)) return;
      var m = mailDiario_(datos, p, g.list, manana, hoy);
      enviar_(p.email, m.subject, m.html, datos); n++;
    });
  }
  var ma = mailAdminDiario_(datos, hoy);
  if (ma) { admins_(datos).forEach(function (e) { enviar_(e, ma.subject, ma.html, datos); n++; }); }
  marcarEstado_({ diario: new Date().toISOString(), enviados: n });
}

function avisoSemanal() {
  var hoy = hoyAR_();
  var semana = rango_(proximoLunes_(hoy), 7);
  var datos = cargar_(addDays_(hoy, -7), semana[6]);
  var n = 0;
  agrupar_(datos.reservas.filter(function (r) { return semana.indexOf(r.date) > -1; })).forEach(function (g) {
    var p = persona_(datos, g.sid);
    if (!recibe_(p)) return;
    var m = mailSemanal_(datos, p, semana, hoy);
    enviar_(p.email, m.subject, m.html, datos); n++;
  });
  var ma = mailAdminSemanal_(datos, semana, hoy);
  admins_(datos).forEach(function (e) { enviar_(e, ma.subject, ma.html, datos); n++; });
  marcarEstado_({ semanal: new Date().toISOString(), enviados: n });
}

/* ================= armado de los mails (sin acceso a internet) ================= */

function mailDiario_(datos, p, list, d, hoy) {
  var nombre = primerNombre_(p.name);
  var cuando = d === addDays_(hoy, 1) ? 'mañana, ' + fechaLarga_(d) : 'el ' + fechaLarga_(d);
  var items = list.map(function (r) { return cajaBloque_(r, p.color); }).join('');
  var b = list[0] ? BLOQUES[list[0].b] : BLOQUES.M;
  return {
    subject: 'Recordatorio: ' + (d === addDays_(hoy, 1) ? 'mañana ' : '') + fechaCorta_(d) + ' de ' + b.range + ' h',
    html: marco_(datos,
      '<p style="font-size:16px;margin:0 0 12px">Hola ' + esc_(nombre) + ' 👋</p>' +
      '<p style="margin:0 0 14px">Te recordamos que ' + esc_(cuando) + ' tenés:</p>' + items +
      '<p style="margin:16px 0 0;color:#555">Si te surge algo y no podés venir, avisanos cuanto antes por WhatsApp.</p>' +
      boton_('Ver mi agenda')),
  };
}

function mailSemanal_(datos, p, semana, hoy) {
  var nombre = primerNombre_(p.name);
  var mias = datos.reservas.filter(function (r) { return r.staffId === p._id && semana.indexOf(r.date) > -1; })
    .sort(porFecha_);
  var horas = mias.reduce(function (a, r) { return a + BLOQUES[r.b].hours; }, 0);
  var lista = mias.map(function (r) { return cajaBloque_(r, p.color, true); }).join('');
  var lunes = mias.filter(function (r) { return r.date === semana[0]; });
  var aviso = lunes.length && semana[0] === addDays_(hoy, 1)
    ? '<p style="margin:0 0 14px;padding:10px 12px;background:#fff6e5;border-radius:10px">⏰ <b>Mañana lunes arrancás:</b> ' +
      lunes.map(function (r) { return BLOQUES[r.b].label.toLowerCase() + ', de ' + BLOQUES[r.b].range + ' h'; }).join(' y ') + '.</p>'
    : '';
  return {
    subject: 'Tu semana del ' + rangoTxt_(semana) + ' en CasaFlow',
    html: marco_(datos,
      '<p style="font-size:16px;margin:0 0 12px">Hola ' + esc_(nombre) + ' 👋</p>' + aviso +
      '<p style="margin:0 0 12px">Esta semana venís ' + (mias.length === 1 ? '1 vez' : mias.length + ' veces') +
      ' (<b>' + fmtNum_(horas) + ' h</b>):</p>' + lista +
      '<h3 style="font-size:15px;margin:22px 0 8px">Así queda el equipo esta semana</h3>' + grilla_(datos, semana) +
      '<p style="margin:16px 0 0;color:#555">¿Necesitás un cambio? Desde la app podés liberar o cambiar un bloque hasta 24 h antes, ' +
      'o tomar uno libre. Avisanos también por WhatsApp.</p>' + boton_('Abrir mi agenda')),
  };
}

function mailAdminSemanal_(datos, semana, hoy) {
  var libres = sinCubrir_(datos, semana);
  var cambios = datos.cambios.filter(function (c) { return c.at >= addDays_(hoy, -7); });
  var mesSig = mesSiguiente_(hoy);
  var falta = diasHastaFinDeMes_(hoy) <= 10 && (datos.meses[mesSig] || {}).status !== 'cerrado';
  return {
    subject: 'CasaFlow · semana del ' + rangoTxt_(semana),
    html: marco_(datos,
      '<p style="margin:0 0 12px">Este es el plan de la semana que arranca mañana. A cada una le llegó su semana por mail.</p>' +
      grilla_(datos, semana) + bloqueLibres_(libres) + bloqueCambios_(datos, cambios, 'Cambios del equipo en los últimos 7 días') +
      (falta ? '<p style="margin:16px 0 0;padding:10px 12px;background:#fff6e5;border-radius:10px">📅 La agenda de <b>' +
        MESES[Number(mesSig.slice(5)) - 1] + '</b> todavía no está armada: en Planificación tocá “Armar la agenda con el esquema”.</p>' : '') +
      boton_('Abrir CasaFlow')),
  };
}

/** Resumen diario para la administración: solo si hubo cambios o hay bloques sin cubrir en los próximos días. */
function mailAdminDiario_(datos, hoy) {
  var desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  var cambios = datos.cambios.filter(function (c) { return c.at >= desde; });
  var libres = sinCubrir_(datos, rango_(addDays_(hoy, 1), 3));
  if (!cambios.length && !libres.length) return null;
  return {
    subject: 'CasaFlow · ' + (libres.length ? libres.length + ' sin cubrir en los próximos días' : 'cambios del equipo'),
    html: marco_(datos, bloqueLibres_(libres) + bloqueCambios_(datos, cambios, 'Cambios de las últimas 24 h') + boton_('Abrir CasaFlow')),
  };
}

/* ---------- piezas ---------- */

function cajaBloque_(r, color, conFecha) {
  var b = BLOQUES[r.b];
  return '<div style="border-left:5px solid ' + esc_(color || '#7c5cff') + ';background:#f6f5fb;border-radius:10px;padding:10px 14px;margin:0 0 8px">' +
    (conFecha ? '<div style="font-size:13px;color:#666">' + esc_(cap_(fechaLarga_(r.date))) + '</div>' : '') +
    '<b style="font-size:15px">' + b.label + ' · ' + b.range + ' h</b> <span style="color:#666">(' + b.hours + ' h' +
    (r.role === 'shadow' ? ', de shadow' : '') + ')</span></div>';
}

function grilla_(datos, semana) {
  var filas = semana.map(function (d) {
    var celdas = ['M', 'T'].map(function (b) {
      var blk = datos.bloques[d + '_' + b] || {};
      var tit = datos.reservas.filter(function (r) { return r.date === d && r.b === b && r.role === 'titular'; })[0];
      var sh = datos.reservas.filter(function (r) { return r.date === d && r.b === b && r.role === 'shadow'; })[0];
      if (blk.closed && !tit) return { html: '<span style="color:#aaa">—</span>', vacio: true };
      if (!tit) {
        var armado = (datos.meses[d.slice(0, 7)] || {}).status === 'cerrado';
        return { html: armado ? '<span style="color:#c0392b;font-weight:700">sin cubrir</span>' : '<span style="color:#aaa">—</span>', vacio: !armado };
      }
      return { html: chip_(persona_(datos, tit.staffId)) + (sh ? ' <small style="color:#666">+ ' + esc_(primerNombre_(persona_(datos, sh.staffId).name)) + ' (shadow)</small>' : ''), vacio: false };
    });
    if (celdas[0].vacio && celdas[1].vacio) return '';
    return '<tr><td style="padding:6px 8px;border-top:1px solid #eee;white-space:nowrap">' + esc_(cap_(fechaCorta_(d))) + '</td>' +
      celdas.map(function (c) { return '<td style="padding:6px 8px;border-top:1px solid #eee">' + c.html + '</td>'; }).join('') + '</tr>';
  }).join('');
  return '<table style="border-collapse:collapse;width:100%;font-size:14px"><tr style="color:#666;font-size:12px;text-align:left">' +
    '<th style="padding:4px 8px">Día</th><th style="padding:4px 8px">Mañana · 8 a 13</th><th style="padding:4px 8px">Tarde · 13 a 19</th></tr>' +
    filas + '</table>';
}

function chip_(p) {
  return '<span style="display:inline-block;padding:2px 9px;border-radius:99px;background:' + esc_(p.color || '#7c5cff') +
    ';color:#fff;font-weight:700;font-size:13px">' + esc_(primerNombre_(p.name)) + '</span>';
}

function bloqueLibres_(libres) {
  if (!libres.length) return '';
  return '<h3 style="font-size:15px;margin:20px 0 6px;color:#c0392b">Sin cubrir (' + libres.length + ')</h3><ul style="margin:0;padding-left:18px">' +
    libres.map(function (x) { return '<li>' + esc_(cap_(fechaLarga_(x.d))) + ' · ' + BLOQUES[x.b].label.toLowerCase() + '</li>'; }).join('') +
    '</ul><p style="margin:6px 0 0;color:#666;font-size:13px">Asignalos desde Planificación, o esperá a que alguien los tome desde su agenda.</p>';
}

function bloqueCambios_(datos, cambios, titulo) {
  if (!cambios.length) return '';
  var txt = function (c) {
    var n = esc_(primerNombre_(persona_(datos, c.staffId).name));
    var blk = function (d, b) { return fechaLarga_(d) + ' (' + BLOQUES[b].label.toLowerCase() + ')'; };
    if (c.tipo === 'libero') return '<b>' + n + '</b> liberó el ' + esc_(blk(c.date, c.b));
    if (c.tipo === 'tomo') return '<b>' + n + '</b> tomó el ' + esc_(blk(c.date, c.b));
    return '<b>' + n + '</b> cambió el ' + esc_(blk(c.date, c.b)) + ' por el ' + esc_(blk(c.nd, c.nb));
  };
  return '<h3 style="font-size:15px;margin:20px 0 6px">' + esc_(titulo) + '</h3><ul style="margin:0;padding-left:18px">' +
    cambios.map(function (c) { return '<li>' + txt(c) + '</li>'; }).join('') + '</ul>';
}

function boton_(txt) {
  return '<p style="margin:22px 0 0"><a href="' + CONFIG.APP_URL + '" style="display:inline-block;background:#6d4aff;color:#fff;' +
    'text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:700">' + esc_(txt) + ' →</a></p>';
}

function marco_(datos, cuerpo) {
  var firma = CONFIG.FIRMA || (datos.casa && datos.casa.ownerName) || 'La administración';
  return '<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:560px;line-height:1.45">' + cuerpo +
    '<p style="margin:24px 0 0">Gracias,<br>' + esc_(firma) + '</p>' +
    '<p style="margin:18px 0 0;color:#999;font-size:12px">Aviso automático de CasaFlow.</p></div>';
}

/* ---------- consultas sobre los datos ---------- */

function sinCubrir_(datos, dias) {
  var out = [];
  dias.forEach(function (d) {
    if ((datos.meses[d.slice(0, 7)] || {}).status !== 'cerrado') return;
    ['M', 'T'].forEach(function (b) {
      if ((datos.bloques[d + '_' + b] || {}).closed) return;
      var tit = datos.reservas.some(function (r) { return r.date === d && r.b === b && r.role === 'titular'; });
      if (!tit) out.push({ d: d, b: b });
    });
  });
  return out;
}

function agrupar_(reservas) {
  var g = {};
  reservas.slice().sort(porFecha_).forEach(function (r) { (g[r.staffId] = g[r.staffId] || []).push(r); });
  return Object.keys(g).map(function (sid) { return { sid: sid, list: g[sid] }; });
}

function persona_(datos, sid) { return datos.equipo[sid] || { _id: sid, name: 'Alguien', color: '#888' }; }
function recibe_(p) { return p && p.email && p.active !== false && p.avisos !== false; }
function admins_(datos) {
  var out = [];
  if (datos.casa.ownerEmail) out.push(datos.casa.ownerEmail);
  Object.keys(datos.casa.admins || {}).forEach(function (e) { if (out.indexOf(e) < 0) out.push(e); });
  if (!out.length) out.push(Session.getEffectiveUser().getEmail());
  return out;
}
function porFecha_(a, b) { return (a.date + a.b).localeCompare(b.date + b.b); }

/* ---------- fechas (todo en hora de Argentina, como strings AAAA-MM-DD) ---------- */

function hoyAR_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }
function aFecha_(iso) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)); }
function aISO_(dt) { return dt.toISOString().slice(0, 10); }
function addDays_(iso, n) { var dt = aFecha_(iso); dt.setUTCDate(dt.getUTCDate() + n); return aISO_(dt); }
function diaSemana_(iso) { return aFecha_(iso).getUTCDay(); }
function rango_(desde, n) { var out = []; for (var i = 0; i < n; i++) out.push(addDays_(desde, i)); return out; }
function proximoLunes_(iso) { var d = addDays_(iso, 1); while (diaSemana_(d) !== 1) d = addDays_(d, 1); return d; }
function fechaLarga_(iso) { return DIAS[diaSemana_(iso)] + ' ' + Number(iso.slice(8)) + ' de ' + MESES[Number(iso.slice(5, 7)) - 1]; }
function fechaCorta_(iso) { return DIAS[diaSemana_(iso)] + ' ' + Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7)); }
function rangoTxt_(dias) {
  var a = dias[0], b = dias[dias.length - 1];
  return Number(a.slice(8)) + (a.slice(5, 7) === b.slice(5, 7) ? '' : ' de ' + MESES[Number(a.slice(5, 7)) - 1]) +
    ' al ' + Number(b.slice(8)) + ' de ' + MESES[Number(b.slice(5, 7)) - 1];
}
function mesSiguiente_(iso) { var y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return m === 12 ? (y + 1) + '-01' : y + '-' + ('0' + (m + 1)).slice(-2); }
function diasHastaFinDeMes_(iso) { var n = 0, d = iso; while (d.slice(0, 7) === iso.slice(0, 7)) { d = addDays_(d, 1); n++; } return n - 1; }

function cap_(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function primerNombre_(n) { return String(n || '').trim().split(/\s+/)[0] || 'equipo'; }
function fmtNum_(n) { return String(n).replace('.', ','); }
function esc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/* ================= Firestore y Gmail ================= */

function enviar_(to, subject, html, datos) {
  MailApp.sendEmail({ to: to, subject: subject, htmlBody: html, name: 'CasaFlow',
    replyTo: (datos && datos.casa && datos.casa.ownerEmail) || undefined });
}

var BASE_ = 'https://firestore.googleapis.com/v1/projects/' + CONFIG.PROJECT_ID + '/databases/(default)/documents';
var HID_ = null;

function fs_(url, opt) {
  opt = opt || {};
  var params = {
    method: opt.method || 'get', muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': CONFIG.PROJECT_ID },
  };
  if (opt.body) params.payload = JSON.stringify(opt.body);
  var r = UrlFetchApp.fetch(url, params);
  // si la cuenta no puede usar el proyecto para la cuota, se prueba sin ese encabezado
  if (r.getResponseCode() === 403 && /user.?project|serviceusage/i.test(r.getContentText())) {
    delete params.headers['x-goog-user-project'];
    r = UrlFetchApp.fetch(url, params);
  }
  if (r.getResponseCode() === 404 && opt.opcional) return null;
  if (r.getResponseCode() >= 300) throw new Error('Firestore ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 400));
  return JSON.parse(r.getContentText() || '{}');
}

function valor_(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return campos_(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor_);
  return null;
}
function campos_(f) { var o = {}; Object.keys(f || {}).forEach(function (k) { o[k] = valor_(f[k]); }); return o; }
function doc_(d) { var o = campos_(d.fields); o._id = d.name.split('/').pop(); return o; }

function listar_(coleccion) {
  var out = [], token = '';
  do {
    var r = fs_(BASE_ + '/hogares/' + hid_() + '/' + coleccion + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    (r.documents || []).forEach(function (d) { out.push(doc_(d)); });
    token = r.nextPageToken || '';
  } while (token);
  return out;
}

function consultar_(padre, query) {
  var r = fs_(BASE_ + padre + ':runQuery', { method: 'post', body: { structuredQuery: query } });
  return (r || []).filter(function (x) { return x.document; }).map(function (x) { return doc_(x.document); });
}

function hid_() {
  if (HID_) return HID_;
  if (CONFIG.HOGAR_ID) return (HID_ = CONFIG.HOGAR_ID);
  var email = Session.getEffectiveUser().getEmail().toLowerCase();
  var r = consultar_('', { from: [{ collectionId: 'hogares' }],
    where: { fieldFilter: { field: { fieldPath: 'ownerEmail' }, op: 'EQUAL', value: { stringValue: email } } }, limit: 1 });
  if (!r.length) throw new Error('No encontré una casa creada con ' + email + '. Ejecutá el script con la misma cuenta que creó la casa en CasaFlow.');
  return (HID_ = r[0]._id);
}

/** Todo lo necesario para los mails, entre dos fechas. */
function cargar_(desde, hasta) {
  var hid = hid_();
  var casa = doc_(fs_(BASE_ + '/hogares/' + hid));
  var equipo = {};
  listar_('equipo').forEach(function (p) { equipo[p._id] = p; });
  var reservas = consultar_('/hogares/' + hid, { from: [{ collectionId: 'reservas' }], where: { compositeFilter: { op: 'AND', filters: [
    { fieldFilter: { field: { fieldPath: 'date' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: desde } } },
    { fieldFilter: { field: { fieldPath: 'date' }, op: 'LESS_THAN_OR_EQUAL', value: { stringValue: hasta } } }] } } });
  var bloques = {};
  listar_('bloques').forEach(function (b) { if (b._id >= desde && b._id <= hasta + '_Z') bloques[b._id] = b; });
  var meses = {};
  listar_('meses').forEach(function (m) { meses[m._id] = m; });
  var cambios = [];
  try {
    cambios = consultar_('/hogares/' + hid, { from: [{ collectionId: 'cambios' }], where: { fieldFilter: { field: { fieldPath: 'at' },
      op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(Date.now() - 8 * 864e5).toISOString() } } } });
  } catch (e) { Logger.log('Sin registro de cambios: ' + e.message); }
  return { casa: casa, equipo: equipo, reservas: reservas, bloques: bloques, meses: meses, cambios: cambios };
}

/** Deja anotado en la casa cuándo salieron los avisos (la app lo muestra en Equipo). */
function marcarEstado_(p) {
  try {
    var fields = {}, mask = [];
    Object.keys(p).forEach(function (k) {
      fields[k] = typeof p[k] === 'number' ? { integerValue: String(p[k]) } : { stringValue: String(p[k]) };
      mask.push('updateMask.fieldPaths=avisos.' + k);
    });
    fs_(BASE_ + '/hogares/' + hid_() + '?' + mask.join('&'), { method: 'patch', body: { fields: { avisos: { mapValue: { fields: fields } } } } });
  } catch (e) { Logger.log('No se pudo anotar el estado: ' + e.message); }
}
