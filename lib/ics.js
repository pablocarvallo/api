// Lector de calendarios iCalendar (.ics) para la app Calendario: lee los eventos de un calendario publicado (iCloud,
// Google u Outlook), despliega las repeticiones (RRULE, EXDATE y cambios de una sola fecha con RECURRENCE-ID) y
// entrega, para cada día de un rango, los eventos con su hora en la zona de Chile. Sin dependencias.

export const ZONA = 'America/Santiago';
const DIA_MS = 864e5;
const MAX_VUELTAS = 20000;     // tope de periodos revisados por cada evento que se repite
const MAX_DIAS_EVENTO = 62;    // un evento de varios días se muestra a lo más en estos días

// ---------- Fechas sin zona (año, mes 1-12, día) ----------
const n2 = (n) => String(n).padStart(2, '0');
export const claveFecha = (f) => f.y + '-' + n2(f.m) + '-' + n2(f.d);
const diaNum = (f) => Math.round(Date.UTC(f.y, f.m - 1, f.d) / DIA_MS);
const deDiaNum = (n) => { const t = new Date(n * DIA_MS); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const sumarDias = (f, n) => deDiaNum(diaNum(f) + n);
const diasDelMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const diaSemana = (f) => new Date(Date.UTC(f.y, f.m - 1, f.d)).getUTCDay();   // 0 = domingo
const SEMANA = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export function leerFecha(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || ''));
  if (!m) return null;
  const f = { y: +m[1], m: +m[2], d: +m[3] };
  return f.m >= 1 && f.m <= 12 && f.d >= 1 && f.d <= diasDelMes(f.y, f.m) ? f : null;
}

// ---------- Zonas horarias ----------
const formatos = new Map();
function formato(zona) {
  let f = formatos.get(zona);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatos.set(zona, f);
  }
  return f;
}
// Hora de pared de un instante en una zona: { y, m, d, h, mi, s }
export function enZona(ms, zona) {
  const p = {};
  for (const x of formato(zona).formatToParts(new Date(ms))) p[x.type] = +x.value;
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
}
const desfase = (ms, zona) => { const w = enZona(ms, zona); return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - ms; };
// Instante de una hora de pared en una zona. Una hora que no existe (cambio de horario) avanza como en los relojes.
export function aInstante(f, h, zona) {
  const pared = Date.UTC(f.y, f.m - 1, f.d, h.h, h.mi, h.s);
  if (zona === 'UTC') return pared;
  const d1 = desfase(pared, zona);
  let ms = pared - d1;
  const d2 = desfase(ms, zona);
  if (d2 !== d1 && desfase(pared - d2, zona) === d2) ms = pared - d2;
  return ms;
}
// Nombre de zona válido o la de Chile. iCloud usa nombres IANA; otros programas agregan prefijos o usan nombres de Windows.
const WINDOWS = { 'Pacific SA Standard Time': ZONA, 'SA Pacific Standard Time': 'America/Bogota', 'Argentina Standard Time': 'America/Argentina/Buenos_Aires', 'UTC': 'UTC', 'GMT Standard Time': 'Europe/London', 'Eastern Standard Time': 'America/New_York', 'Pacific Standard Time': 'America/Los_Angeles', 'Romance Standard Time': 'Europe/Paris', 'W. Europe Standard Time': 'Europe/Berlin' };
const zonasOk = new Map();
export function zonaValida(tz) {
  if (!tz) return ZONA;
  if (zonasOk.has(tz)) return zonasOk.get(tz);
  let z = ZONA;
  const candidatas = [tz, WINDOWS[tz], (/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/.exec(tz) || [])[1]].filter(Boolean);
  for (const c of candidatas) {
    if (c === 'UTC') { z = 'UTC'; break; }
    try { formato(c); z = c; break; } catch { /* nombre desconocido */ }
  }
  zonasOk.set(tz, z);
  return z;
}

// ---------- Lectura del texto ----------
function lineas(texto) {
  // Las líneas largas siguen en la siguiente si esta empieza con espacio o tabulación
  return String(texto).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}
function propiedad(linea) {
  // NOMBRE;PARAM=valor;PARAM="valor:con:dos:puntos":VALOR
  let i = 0, enComillas = false;
  for (; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') enComillas = !enComillas;
    else if (c === ':' && !enComillas) break;
  }
  const cabeza = linea.slice(0, i), valor = linea.slice(i + 1);
  const partes = cabeza.match(/(?:[^;"]|"[^"]*")+/g) || [''];
  const params = {};
  for (const p of partes.slice(1)) {
    const k = p.indexOf('=');
    if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, '');
  }
  return { nombre: partes[0].toUpperCase(), params, valor };
}
const texto = (v) => String(v || '').replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c)).trim();

// Valor de fecha u hora: { fecha, hora (null si es de día completo), zona ('UTC', IANA o null = sin zona) }
function leerMomento(valor, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(valor).trim());
  if (!m) return null;
  const fecha = { y: +m[1], m: +m[2], d: +m[3] };
  if (!m[4] || params.VALUE === 'DATE') return { fecha, hora: null, zona: null };
  return { fecha, hora: { h: +m[4], mi: +m[5], s: +(m[6] || 0) }, zona: m[7] ? 'UTC' : params.TZID ? zonaValida(params.TZID) : null };
}
const instante = (mo) => aInstante(mo.fecha, mo.hora, mo.zona || ZONA);

function leerDuracion(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const ms = (((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 60000 + +(m[6] || 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

function leerRegla(v) {
  const r = {};
  for (const par of String(v).split(';')) {
    const [k, x] = par.split('=');
    if (k && x !== undefined) r[k.toUpperCase()] = x;
  }
  const lista = (k, f) => (r[k] ? r[k].split(',').map(f).filter((x) => x !== null && !Number.isNaN(x)) : []);
  const byday = lista('BYDAY', (s) => {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s.trim().toUpperCase());
    return m ? { n: m[1] ? +m[1] : 0, dia: SEMANA[m[2]] } : null;
  });
  return {
    freq: String(r.FREQ || '').toUpperCase(),
    intervalo: Math.max(1, +r.INTERVAL || 1),
    cuenta: r.COUNT ? +r.COUNT : null,
    hasta: r.UNTIL ? leerMomento(r.UNTIL, {}) : null,
    byday,
    bymonthday: lista('BYMONTHDAY', Number),
    bymonth: lista('BYMONTH', Number),
    bysetpos: lista('BYSETPOS', Number),
    wkst: SEMANA[String(r.WKST || 'MO').toUpperCase()] ?? 1,
  };
}

// Calendario completo: { nombre, eventos: [...] }
export function leerCalendario(ics) {
  const eventos = [];
  let nombre = null, ev = null, anidado = 0;
  for (const linea of lineas(ics)) {
    if (!linea) continue;
    const p = propiedad(linea);
    if (p.nombre === 'BEGIN') {
      if (p.valor.toUpperCase() === 'VEVENT' && !ev) { ev = { exdates: [] }; anidado = 0; }
      else if (ev) anidado++;   // VALARM y otros bloques dentro del evento
      continue;
    }
    if (p.nombre === 'END') {
      if (ev && anidado) { anidado--; continue; }
      if (ev && p.valor.toUpperCase() === 'VEVENT') { eventos.push(ev); ev = null; }
      continue;
    }
    if (!ev) {
      if (p.nombre === 'X-WR-CALNAME') nombre = texto(p.valor);
      continue;
    }
    if (anidado) continue;
    switch (p.nombre) {
      case 'UID': ev.uid = p.valor.trim(); break;
      case 'SUMMARY': ev.titulo = texto(p.valor); break;
      case 'LOCATION': ev.lugar = texto(p.valor); break;
      case 'STATUS': ev.estado = p.valor.trim().toUpperCase(); break;
      case 'DTSTART': ev.inicio = leerMomento(p.valor, p.params); break;
      case 'DTEND': ev.fin = leerMomento(p.valor, p.params); break;
      case 'DURATION': ev.duracion = leerDuracion(p.valor); break;
      case 'RRULE': ev.regla = leerRegla(p.valor); break;
      case 'RECURRENCE-ID': ev.recurrencia = leerMomento(p.valor, p.params); break;
      case 'EXDATE':
        for (const v of p.valor.split(',')) { const x = leerMomento(v, p.params); if (x) ev.exdates.push(x); }
        break;
      default:
    }
  }
  return { nombre, eventos: eventos.filter((e) => e.inicio) };
}

// Clave de una repetición para cruzar EXDATE y RECURRENCE-ID con la repetición que reemplazan
const claveRepeticion = (mo) => (mo.hora ? 'T' + instante(mo) : 'D' + claveFecha(mo.fecha));

// ---------- Repeticiones ----------
// Fechas candidatas de un periodo (que empieza en «base») según la regla
function candidatas(regla, base, inicio) {
  const { freq, byday, bymonthday, bymonth } = regla;
  const delMes = (y, m) => {
    const dm = diasDelMes(y, m);
    if (bymonthday.length) {
      const dias = bymonthday.map((d) => (d < 0 ? dm + d + 1 : d)).filter((d) => d >= 1 && d <= dm).map((d) => ({ y, m, d }));
      return byday.length ? dias.filter((f) => byday.some((b) => b.dia === diaSemana(f))) : dias;
    }
    if (byday.length) {
      const out = [];
      for (const b of byday) {
        const todos = [];
        for (let d = 1; d <= dm; d++) if (diaSemana({ y, m, d }) === b.dia) todos.push({ y, m, d });
        if (!b.n) out.push(...todos);
        else { const x = b.n > 0 ? todos[b.n - 1] : todos[todos.length + b.n]; if (x) out.push(x); }
      }
      return out;
    }
    return inicio.d <= dm ? [{ y, m, d: inicio.d }] : [];   // el 31 se salta los meses cortos
  };
  let out;
  if (freq === 'DAILY') {
    out = [base];
    if (byday.length) out = out.filter((f) => byday.some((b) => b.dia === diaSemana(f)));
    if (bymonthday.length) out = out.filter((f) => bymonthday.some((d) => d === f.d || diasDelMes(f.y, f.m) + d + 1 === f.d));
  } else if (freq === 'WEEKLY') {
    const dias = byday.length ? byday.map((b) => b.dia) : [diaSemana(inicio)];
    out = [];
    for (let i = 0; i < 7; i++) { const f = sumarDias(base, i); if (dias.includes(diaSemana(f))) out.push(f); }
  } else if (freq === 'MONTHLY') {
    out = delMes(base.y, base.m);
  } else if (freq === 'YEARLY') {
    const meses = bymonth.length ? bymonth : [inicio.m];
    out = [];
    if (byday.some((b) => b.n) && !bymonth.length && !bymonthday.length) {
      // «el n-ésimo lunes del año»
      for (const b of byday) {
        const todos = [];
        for (let f = { y: base.y, m: 1, d: 1 }; f.y === base.y; f = sumarDias(f, 1)) if (diaSemana(f) === b.dia) todos.push(f);
        const x = b.n > 0 ? todos[b.n - 1] : b.n < 0 ? todos[todos.length + b.n] : null;
        if (x) out.push(x); else if (!b.n) out.push(...todos);
      }
    } else {
      for (const m of meses) out.push(...delMes(base.y, m));
    }
  } else {
    return [];
  }
  if (bymonth.length) out = out.filter((f) => bymonth.includes(f.m));
  out.sort((a, b) => diaNum(a) - diaNum(b));
  out = out.filter((f, i) => i === 0 || diaNum(f) !== diaNum(out[i - 1]));
  if (regla.bysetpos.length) out = regla.bysetpos.map((p) => (p > 0 ? out[p - 1] : out[out.length + p])).filter(Boolean);
  return out;
}

// Inicio de cada periodo: día, semana (desde WKST), mes o año
function primerPeriodo(regla, inicio) {
  if (regla.freq === 'WEEKLY') return sumarDias(inicio, -((diaSemana(inicio) - regla.wkst + 7) % 7));
  if (regla.freq === 'MONTHLY') return { y: inicio.y, m: inicio.m, d: 1 };
  if (regla.freq === 'YEARLY') return { y: inicio.y, m: 1, d: 1 };
  return inicio;
}
function siguientePeriodo(regla, base) {
  const k = regla.intervalo;
  if (regla.freq === 'DAILY') return sumarDias(base, k);
  if (regla.freq === 'WEEKLY') return sumarDias(base, 7 * k);
  if (regla.freq === 'MONTHLY') { const t = base.m - 1 + k; return { y: base.y + Math.floor(t / 12), m: (t % 12) + 1, d: 1 }; }
  return { y: base.y + k, m: 1, d: 1 };
}

// Inicios (como momentos con la hora y zona del evento) de un evento que se repite, hasta «limite» (número de día)
function repeticiones(ev, limiteDia) {
  const r = ev.regla, ini = ev.inicio, out = [];
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.freq)) return [ini];
  const inicioClave = ini.hora ? instante(ini) : diaNum(ini.fecha);
  const hasta = r.hasta ? (ini.hora ? (r.hasta.hora ? instante(r.hasta) : aInstante(r.hasta.fecha, { h: 23, mi: 59, s: 59 }, ini.zona || ZONA)) : diaNum(r.hasta.fecha)) : null;
  let cuenta = 0;
  let base = primerPeriodo(r, ini.fecha);
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++, base = siguientePeriodo(r, base)) {
    if (diaNum(base) > limiteDia) break;
    for (const f of candidatas(r, base, ini.fecha)) {
      const mo = { fecha: f, hora: ini.hora, zona: ini.zona };
      const clave = ini.hora ? instante(mo) : diaNum(f);
      if (clave < inicioClave) continue;
      if (hasta !== null && clave > hasta) return out;
      if (r.cuenta !== null && cuenta >= r.cuenta) return out;
      cuenta++;
      if (diaNum(f) > limiteDia) return out;
      out.push(mo);
    }
  }
  return out;
}

// ---------- Eventos por día ----------
const hhmm = (w) => n2(w.h) + ':' + n2(w.mi);

// Una repetición → entradas por día (en la zona de Chile) dentro de [desde, hasta]
function porDia(ev, mo, desdeDia, hastaDia) {
  const base = { titulo: ev.titulo || 'Sin título', lugar: ev.lugar || '' };
  const out = [];
  if (!mo.hora) {
    // Día completo: la fecha no cambia con la zona; DTEND es el día siguiente al último
    let dias = 1;
    if (ev.fin && !ev.fin.hora) dias = Math.max(1, diaNum(ev.fin.fecha) - diaNum(ev.inicio.fecha));
    else if (ev.duracion) dias = Math.max(1, Math.round(ev.duracion / DIA_MS));
    const d0 = diaNum(mo.fecha);
    for (let i = 0; i < Math.min(dias, MAX_DIAS_EVENTO); i++) {
      const d = d0 + i;
      if (d >= desdeDia && d <= hastaDia) out.push({ ...base, fecha: claveFecha(deDiaNum(d)), todoElDia: true, hora: null, fin: null });
    }
    return out;
  }
  const t0 = instante(mo);
  let dur = 0;
  if (ev.fin && ev.fin.hora) dur = instante(ev.fin) - instante(ev.inicio);
  else if (ev.fin) dur = aInstante(ev.fin.fecha, { h: 0, mi: 0, s: 0 }, mo.zona || ZONA) - instante(ev.inicio);
  else if (ev.duracion) dur = ev.duracion;
  dur = Math.max(0, dur);
  const a = enZona(t0, ZONA), b = enZona(t0 + dur, ZONA);
  const da = diaNum(a);
  // Un evento que termina justo a medianoche no ocupa el día siguiente
  let db = diaNum(b);
  if (dur > 0 && b.h === 0 && b.mi === 0 && db > da) db--;
  if (db === da) {
    if (da >= desdeDia && da <= hastaDia) out.push({ ...base, fecha: claveFecha(a), todoElDia: false, hora: hhmm(a), fin: dur > 0 ? hhmm(b) : null });
    return out;
  }
  const finUltimo = b.h === 0 && b.mi === 0 ? '24:00' : hhmm(b);
  for (let d = da; d <= Math.min(db, da + MAX_DIAS_EVENTO - 1); d++) {
    if (d < desdeDia || d > hastaDia) continue;
    const fecha = claveFecha(deDiaNum(d));
    if (d === da) out.push({ ...base, fecha, todoElDia: false, hora: hhmm(a), fin: null });
    else if (d === db) out.push({ ...base, fecha, todoElDia: false, hora: null, fin: finUltimo });
    else out.push({ ...base, fecha, todoElDia: true, hora: null, fin: null });
  }
  return out;
}

// Eventos entre dos fechas (texto AAAA-MM-DD, ambas incluidas), ordenados por día: los de día completo primero y
// después por hora. Cada uno: { fecha, hora, fin, todoElDia, titulo, lugar }.
export function eventosEntre(calendario, desdeTexto, hastaTexto) {
  const desde = leerFecha(desdeTexto), hasta = leerFecha(hastaTexto);
  if (!desde || !hasta) throw new Error('Fechas no válidas');
  const desdeDia = diaNum(desde), hastaDia = diaNum(hasta);
  const cal = typeof calendario === 'string' ? leerCalendario(calendario) : calendario;
  // Cambios de una sola repetición (RECURRENCE-ID): reemplazan a la repetición original
  const cambios = new Map();
  for (const e of cal.eventos) if (e.recurrencia && e.uid) {
    if (!cambios.has(e.uid)) cambios.set(e.uid, new Set());
    cambios.get(e.uid).add(claveRepeticion(e.recurrencia));
  }
  const out = [];
  for (const ev of cal.eventos) {
    if (ev.estado === 'CANCELLED') continue;
    // Los eventos de varios días empiezan antes del rango: se revisa desde un poco antes
    const inicios = ev.regla && !ev.recurrencia ? repeticiones(ev, hastaDia) : [ev.inicio];
    const fuera = new Set(ev.exdates.map(claveRepeticion));
    const cambiados = (!ev.recurrencia && ev.uid && cambios.get(ev.uid)) || null;
    for (const mo of inicios) {
      if (diaNum(mo.fecha) < desdeDia - MAX_DIAS_EVENTO) continue;
      const k = claveRepeticion(mo);
      if (fuera.has(k) || (cambiados && cambiados.has(k))) continue;
      out.push(...porDia(ev, mo, desdeDia, hastaDia));
    }
  }
  const orden = (e) => (e.todoElDia ? '0' : e.hora === null ? '1' : '2' + e.hora);
  out.sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : orden(x) < orden(y) ? -1 : orden(x) > orden(y) ? 1 : x.titulo.localeCompare(y.titulo, 'es')));
  return out;
}
