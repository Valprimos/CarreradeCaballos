/* Carrera de caballos — interfaz.
   Las reglas viven en motor.js; aquí solo se pinta y se anima lo que decide. */
(function () {
  'use strict';

  const M = Motor;
  const { PALOS, IDS, LIMITES, Carrera, Campeonato, paloDe, nombreCarta } = M;

  /* ---------- utilidades ---------- */
  const { $, sleep, esc, nuevaSemilla, LS } = Util;
  const minus = id => paloDe(id).nombre.toLowerCase();
  const mini = id => `<img class="mini" src="${id}/card_${paloDe(id).archivo}_01.webp" alt="">`;
  const src = c => `${c.palo}/card_${paloDe(c.palo).archivo}_${String(c.valor).padStart(2, '0')}.webp`;
  let BACK = 'dorso/card_back.webp';
  const RM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion:reduce)').matches;
  const PASOS_FIJOS = LIMITES.pasos.defecto;
  const DUR_GALOPE = 1.05, DUR_RETROCESO = 700;      // s y ms: lo que dura un galope (si aún no ha cargado el sonido) y un retroceso

  /* ---------- ajustes guardados ---------- */
  const { TEX, PANOS, DORSOS, MODOS } = Datos;
  const guardados = LS.get('carrera_ajustes', {});
  const ajustes = Object.assign(
    { pano: 'verde', dorso: 'indigo', vibracion: true, pantalla: true, velocidad: 'normal', auto: false, musica: true, efectos: true, volumen: .6, soloQuedan: true, intro: true, pasosRapida: LIMITES.pasos.defecto },
    guardados
  );
  if (!PANOS[ajustes.pano]) ajustes.pano = 'verde';
  if (!DORSOS[ajustes.dorso]) ajustes.dorso = 'indigo';
  if (guardados.pasosRapida === undefined && guardados.pasosPers !== undefined) ajustes.pasosRapida = guardados.pasosPers;      // la pista que se eligió antes pasa a la partida rápida
  delete ajustes.pasosPers;
  if (guardados.pasosPers !== undefined) LS.set('carrera_ajustes', ajustes);        // ya migrada: se borra la clave antigua
  ajustes.pasosRapida = Math.min(LIMITES.pasos.max, Math.max(LIMITES.pasos.min, Math.round(+ajustes.pasosRapida) || LIMITES.pasos.defecto));
  const guardarAjustes = () => LS.set('carrera_ajustes', ajustes);

  function aplicarTema() {
    const r = document.documentElement.style, p = PANOS[ajustes.pano];
    r.setProperty('--c', p.c); r.setProperty('--m', p.m); r.setProperty('--o', p.o); r.setProperty('--l', p.l);
    r.setProperty('--tex', TEX[p.t]); r.setProperty('--dorso', DORSOS[ajustes.dorso].f);
    BACK = DORSOS[ajustes.dorso].src;
    document.querySelectorAll('img.dorso').forEach(i => { i.src = BACK; });
    const meta = $('themeColor'); if (meta) meta.setAttribute('content', p.m);
  }

  /* fichas guardadas en el navegador (misma clave que la versión anterior), ahora por id de jugador */
  const PAGO = 3;
  const Fch = Fichas.crear(LS);
  const Sem = Semillas.crear(LS, { pasos: { min: M.LIMITES.pasos.min, max: M.LIMITES.pasos.max } });

  /* ---------- estado ---------- */
  const SPEEDS = { lenta: 2.2, normal: 1.4, rapida: .8 };
  const S = {
    modo: 'rapida',
    jugadores: [{ nombre: 'Jugador 1', palo: 'oros', apuesta: 10 }, { nombre: 'Jugador 2', palo: 'copas', apuesta: 10 }],
    pasos: LIMITES.pasos.defecto,
    rondas: LIMITES.rondas.defecto,
    sala: null,                 // sala en la que se juega, si la hay
    borrador: { modalidad: 'rapida', pasos: LIMITES.pasos.defecto, rondas: LIMITES.rondas.defecto, palos: ['oros', 'copas'], hora: '2' },
    salaCreada: null,
    // partida en curso
    partida: [], par: ['oros', 'copas'], semillaBase: nuevaSemilla(), semillaElegida: null, pasosRapida: ajustes.pasosRapida, ronda: 0, camp: null
  };
  const limpiarJug = arr => (Array.isArray(arr) ? arr : []).slice(0, LIMITES.jugadores.max)
    .filter(j => j && IDS.includes(j.palo))
    .map((j, i) => ({ id: typeof j.id === 'string' ? j.id : undefined, nombre: String(j.nombre || '').slice(0, 14) || 'Jugador ' + (i + 1), palo: j.palo, apuesta: [5, 10, 20].includes(j.apuesta) ? j.apuesta : 10 }));
  { const o = limpiarJug(LS.get('carrera_jugadores', null)); if (o.length) S.jugadores = o; }
  const listas = { otros: S.jugadores, pers: limpiarJug(LS.get('carrera_jugadores_pers', null)), online: limpiarJug(LS.get('carrera_jugador_online', null)).slice(0, 1) };
  const claveLista = () => (esOnline() ? 'online' : S.modo === 'personalizada' ? 'pers' : 'otros');
  const guardarJugadores = () => { LS.set('carrera_jugadores', listas.otros); LS.set('carrera_jugadores_pers', listas.pers); LS.set('carrera_jugador_online', listas.online); };
  if (Fch.prepararJugadores(Object.values(listas))) guardarJugadores();   // da id a los jugadores guardados y conserva sus fichas

  let carrera = null, fase = 'corriendo', busy = false, auto = false, seguir = false, retirar = true, sinFichas = false, pintaPasos = () => {}, token = 0, ganadorLiquidado = false, espera = false;
  let horseEls = {}, chkEls = [], log = [], hist = [], turnoN = 0;
  let vista = 'menu';

  /* ---------- reloj compartido (salas en vivo) ---------- */
  let offsetReloj = 0;
  const ahora = () => Date.now() + offsetReloj;
  const esOnline = () => !!(S.sala && Online.disponible());
  const enVivo = () => !!(S.sala && (S.sala.slot != null || Online.disponible()));
  const fmtHora = ms => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  /* ---------- avisos, diálogos, portapapeles ---------- */
  let tAviso = 0;
  function avisar(texto, ms = 2600) {
    const a = $('aviso'); a.textContent = texto; a.hidden = false;
    clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, ms);
  }
  function confirmar(msg, ok = 'Aceptar') {
    return new Promise(res => {
      const d = $('dConf');
      $('confMsg').textContent = msg; $('confOk').textContent = ok; d.returnValue = '';
      const h = () => { d.removeEventListener('close', h); res(d.returnValue === 'si'); };
      d.addEventListener('close', h);
      d.showModal();
    });
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; }
    catch (e) {
      const t = document.createElement('textarea');
      t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* nada */ }
      t.remove(); return ok;
    }
  }
  const baseUrl = () => (/^https?:$/.test(location.protocol)
    ? location.origin + location.pathname
    : 'https://valprimos.github.io/CarreradeCaballos/');
  const enlaceSala = s => `${baseUrl()}?sala=${M.codigoSala(s)}`;
  const codigoLegible = s => { const c = M.codigoSala(s); return c.replace(/(.{4})(?=.)/g, '$1 '); };

  async function copiarSala(que) {
    if (!S.sala) return;
    if (que === 'enlace' && navigator.share) {
      try {
        await navigator.share({ title: 'Carrera de caballos', text: `Sala ${M.codigoSala(S.sala)}: la misma carrera en tu móvil.`, url: enlaceSala(S.sala) });
      } catch (e) { /* cancelado */ }
      return;
    }
    const ok = await copiar(que === 'codigo' ? M.codigoSala(S.sala) : enlaceSala(S.sala));
    avisar(ok ? (que === 'codigo' ? 'Código copiado' : 'Enlace copiado') : 'No se ha podido copiar');
  }

  /* ---------- vibración ---------- */
  const hapLabel = document.createElement('label');
  hapLabel.setAttribute('aria-hidden', 'true'); hapLabel.style.display = 'none';
  const hapInput = document.createElement('input');
  hapInput.type = 'checkbox'; hapInput.setAttribute('switch', '');
  hapLabel.appendChild(hapInput); document.body.appendChild(hapLabel);
  function haptico() {
    try { if (navigator.vibrate) navigator.vibrate(25); else hapLabel.click(); } catch (e) { /* sin vibración */ }
  }

  /* ---------- pantalla encendida y vibración ---------- */
  let lock = null;
  async function pedirPantalla() {
    if (!ajustes.pantalla || !('wakeLock' in navigator) || lock) return;
    try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) { lock = null; }
  }
  function soltarPantalla() { try { if (lock) lock.release(); } catch (e) { /* nada */ } lock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && vista === 'juego') pedirPantalla(); });

  /* ---------- vistas ---------- */
  let avisoGiroT = 0;                       // cuándo se mostró por última vez (0 = aún no en esta sesión)
  const CADA_AVISO_GIRO = 5 * 60 * 1000;
  const mqVertical = typeof matchMedia === 'function' ? matchMedia('(max-width:700px) and (orientation:portrait)') : null;
  let tGiro = 0;
  function mostrarGiro() { $('giro').hidden = false; clearTimeout(tGiro); tGiro = setTimeout(ocultarGiro, 6000); }
  function ocultarGiro() { $('giro').hidden = true; }
  const VISTAS = { menu: 'vMenu', amigos: 'vAmigos', config: 'vConfig', juego: 'vJuego' };
  function ir(v) {
    vista = v;
    for (const [k, id] of Object.entries(VISTAS)) $(id).hidden = k !== v;
    $('btnMenu').hidden = v === 'menu';
    $('credBtn').hidden = v !== 'menu';                   // los créditos están a un toque desde la pantalla de inicio
    document.body.classList.toggle('en-menu', v === 'menu');
    $('marca').hidden = false;
    document.body.classList.toggle('playing', v === 'juego');
    if (v === 'juego') pedirPantalla(); else soltarPantalla();
    actualizarBarras();
    // Sugerencia puntual (no permanente) para pantallas verticales.
    if (v !== 'juego') Musica.parar(false);
    $('btnSonido').hidden = v !== 'juego';
    if (v === 'menu' || v === 'amigos') Online.salir();
    if (v !== 'juego') ocultarGiro();
    else if (mqVertical && mqVertical.matches && Date.now() - avisoGiroT >= CADA_AVISO_GIRO) { avisoGiroT = Date.now(); mostrarGiro(); }
    window.scrollTo(0, 0);
  }
  const enMarcha = () => vista === 'juego' && !!carrera && (fase !== 'fin' || (S.camp && !S.camp.terminado));
  async function salirSiSeguro(msg) {
    if (enMarcha() && !(await confirmar(msg, 'Salir'))) return false;
    token++; busy = false; auto = false; fase = 'fin';
    return true;
  }
  function actualizarBarras() {
    const hay = !!S.sala;
    for (const id of ['barraSalaCfg', 'barraSalaJuego']) $(id).hidden = !hay;
    if (hay) document.querySelectorAll('[data-codigo]').forEach(e => { e.textContent = codigoLegible(S.sala); });
  }

  /* ---------- cartas ---------- */
  function fc(c, { w, up = false, cls = '' } = {}) {
    const d = document.createElement('div');
    d.className = `fc ${cls} ${up ? 'up' : ''}`;
    if (w) d.style.setProperty('--w', w + 'px');
    d.setAttribute('role', 'img'); d.setAttribute('aria-label', nombreCarta(c));
    d.innerHTML = `<div class="in"><div class="f"><img class="dorso" src="${BACK}" alt="" decoding="async"></div><div class="f fr"><img src="${src(c)}" alt="${esc(nombreCarta(c))}" decoding="async"></div></div>`;
    return d;
  }
  const cargadas = new Set();
  const preload = u => cargadas.has(u) ? Promise.resolve() : new Promise(r => {
    const i = new Image();
    const hecho = () => { cargadas.add(u); r(); };
    i.src = u;
    (i.decode ? i.decode() : Promise.reject()).then(hecho, hecho);
    setTimeout(r, 4000);
  });
  const calentar = cartas => cartas.forEach(c => { const i = new Image(); i.src = src(c); });

  /* ---------- controles segmentados ---------- */
  function seg(id, opciones, get, set) {
    const el = $(id);
    const pinta = () => {
      el.innerHTML = opciones.map(([v, l]) =>
        `<button type="button" role="radio" aria-checked="${get() === v}" class="${get() === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('');
    };
    el.onclick = e => { const v = e.target.dataset.v; if (v === undefined) return; set(v); pinta(); };
    pinta(); return pinta;
  }
  function rango(idInput, idValor, get, set, deshabilitado) {
    const i = $(idInput), v = $(idValor);
    const pinta = () => { i.value = get(); v.textContent = get(); i.disabled = deshabilitado ? deshabilitado() : false; };
    i.oninput = () => { set(+i.value); v.textContent = i.value; };
    pinta(); return pinta;
  }

  /* ---------- menú ---------- */
  function abanico() {
    const f = $('fan'); f.innerHTML = '';
    PALOS.forEach((p, i) => {
      const el = fc({ palo: p.id, valor: 11 });
      f.appendChild(el); setTimeout(() => el.classList.add('up'), 250 + i * 180);
    });
  }

  /* ---------- personalizar ---------- */
  function pintarPersonalizar() {
    $('opPanos').innerHTML = Object.entries(PANOS).map(([k, p]) =>
      `<button type="button" role="radio" aria-checked="${ajustes.pano === k}" class="tile ${ajustes.pano === k ? 'on' : ''}" data-pano="${k}"><span class="pano" style="--c:${p.c};--m:${p.m};--o:${p.o};--tex:${TEX[p.t]}"></span>${p.n}</button>`).join('');
    $('opDorsos').innerHTML = Object.entries(DORSOS).map(([k, d]) =>
      `<button type="button" role="radio" aria-checked="${ajustes.dorso === k}" class="tile ${ajustes.dorso === k ? 'on' : ''}" data-dorso="${k}"><img class="dorso-mini" src="${d.src}" style="filter:${d.f}" alt="">${d.n}</button>`).join('');
    const vp = $('vistaPrevia'); vp.innerHTML = '';
    const pila = document.createElement('div'); pila.className = 'pila';
    for (let i = 0; i < 3; i++) pila.appendChild(fc({ palo: 'oros', valor: 11 }));
    vp.appendChild(pila);
    vp.appendChild(fc({ palo: 'copas', valor: 11 }, { up: true }));
    vp.appendChild(fc({ palo: 'espadas', valor: 11 }, { up: true }));
  }

  /* ---------- crear / unirse a sala ---------- */
  const nombrePalos = ([a, b]) => `${paloDe(a).nombre} contra ${paloDe(b).nombre}`;
  function describirSala(s) {
    const partes = [M.MODALIDADES.find(m => m.id === s.modalidad).nombre];
    if (s.modalidad === 'uno') partes.push(nombrePalos(s.palos));
    if (s.modalidad === 'personalizada' || s.modalidad === 'campeonato') partes.push(`pista de ${s.pasos} pasos`);
    if (s.modalidad === 'campeonato') partes.push(`${s.rondas} rondas`);
    return partes.join(', ') + '.';
  }
  function pintarAmigos() {
    const b = S.borrador;
    const opts = PALOS.map(p => `<option value="${p.id}">${p.nombre}</option>`).join('');
    $('salaPalo1').innerHTML = opts; $('salaPalo2').innerHTML = opts;
    const refrescaFilas = () => {
      $('filaSalaPar').hidden = b.modalidad !== 'uno';
      $('filaSalaPasos').hidden = !(b.modalidad === 'personalizada' || b.modalidad === 'campeonato');
      $('filaSalaRondas').hidden = b.modalidad !== 'campeonato';
      $('salaPalo1').value = b.palos[0]; $('salaPalo2').value = b.palos[1];
    };
    [
      seg('segSalaModo', M.MODALIDADES.map(m => [m.id, m.nombre]), () => b.modalidad, v => { b.modalidad = v; refrescaFilas(); }),
      seg('segSalaHora', [['1', 'En 1 min'], ['2', 'En 2 min'], ['5', 'En 5 min'], ['10', 'En 10 min']], () => b.hora, v => { b.hora = v; }),
      rango('salaPasos', 'salaPasosV', () => b.pasos, v => { b.pasos = v; }),
      rango('salaRondas', 'salaRondasV', () => b.rondas, v => { b.rondas = v; })
    ];
    const cambiaPar = cual => () => {
      const nuevo = $(cual === 1 ? 'salaPalo1' : 'salaPalo2').value;
      const otro = cual === 1 ? 1 : 0, propio = cual === 1 ? 0 : 1;
      if (b.palos[otro] === nuevo) b.palos[otro] = b.palos[propio];   // intercambia para no repetir
      b.palos[propio] = nuevo; refrescaFilas();
    };
    $('salaPalo1').onchange = cambiaPar(1); $('salaPalo2').onchange = cambiaPar(2);
    refrescaFilas();
    $('salaCreada').hidden = !S.salaCreada;
    if (S.salaCreada) mostrarSalaCreada();
    $('segSalaHora').parentElement.hidden = Online.disponible();
    $('errCodigo').hidden = true;
  }
  function mostrarSalaCreada() {
    $('salaCreada').hidden = false;
    $('salaCodigo').textContent = codigoLegible(S.salaCreada);
    $('salaDescr').textContent = describirSala(S.salaCreada) + (S.salaCreada.slot != null ? ' Sale a las ' + fmtHora(M.inicioDeSlot(S.salaCreada.slot, ahora())) + ': todos los móviles de la sala corren a la vez.' : ' Entrad a la mesa con este código: tú eres el anfitrión y empiezas la carrera cuando estéis todos.');
  }
  function crearSala() {
    const b = S.borrador, fija = !(b.modalidad === 'personalizada' || b.modalidad === 'campeonato');
    S.salaCreada = M.nuevaSala({
      modalidad: b.modalidad, pasos: fija ? PASOS_FIJOS : b.pasos, rondas: b.rondas, palos: [...b.palos],
      ...(Online.disponible() ? {} : { slot: M.slotDe(Math.ceil((ahora() + (+b.hora) * 60000) / 120000) * 120000) })
    });
    mostrarSalaCreada();
  }
  function entrarSala(sala, creador = false) {
    S.creador = creador; S.sala = sala; S.modo = sala.modalidad; S.pasos = sala.pasos; S.rondas = sala.rondas;
    abrirConfig(null);
  }
  function unirse(texto) {
    const sala = M.leerCodigo(texto);
    const err = $('errCodigo');
    if (!sala) {
      err.textContent = 'Ese código no es válido: revisa que tenga 8 o 10 caracteres (letras sin I, L, O ni U, y números).';
      err.hidden = false; return false;
    }
    err.hidden = true;
    entrarSala(sala); avisar('Entras en la sala ' + codigoLegible(sala));
    return true;
  }

  /* ---------- preparar la mesa ---------- */
  const palosPermitidos = () => (S.modo === 'uno' && S.sala ? S.sala.palos : IDS);
  const limitesJug = () => (esOnline() ? [1, 1] : S.modo === 'uno' ? [S.sala ? 1 : 2, 2] : S.modo === 'personalizada' ? [0, LIMITES.jugadores.max] : [LIMITES.jugadores.min, LIMITES.jugadores.max]);

  function ajustarJugadores() {
    S.jugadores = listas[claveLista()];
    const [min, max] = limitesJug();
    const permitidos = palosPermitidos();
    S.jugadores = S.jugadores.slice(0, max);
    while (S.jugadores.length < min) {
      const n = S.jugadores.length;
      S.jugadores.push({ id: Fichas.nuevoId(), nombre: 'Jugador ' + (n + 1), palo: IDS[n % 4], apuesta: 10 });
    }
    S.jugadores.forEach(j => { if (!permitidos.includes(j.palo)) j.palo = permitidos[0]; });
    if (S.modo === 'uno' && S.jugadores.length === 2) {
      const [a, b] = S.jugadores;
      if (a.palo === b.palo) b.palo = permitidos.find(p => p !== a.palo);
    }
    listas[claveLista()] = S.jugadores;
  }

  /** modo = null conserva el actual (al entrar en una sala). */
  function abrirConfig(modo) {
    Online.salir(); S.onl = null;
    if (modo) { S.modo = modo; S.sala = null; S.pasos = LIMITES.pasos.defecto; S.semillaElegida = null; }
    ajustarJugadores();
    $('cfgTitulo').textContent = MODOS[S.modo].nombre;
    $('cfgReglas').textContent = S.modo === 'rapida' && !S.sala
      ? MODOS.rapida.reglas.replace('de 6 pasos', `de ${ajustes.pasosRapida} pasos`) + ' El largo de la pista se cambia en Ajustes → Mi partida rápida.'
      : MODOS[S.modo].reglas;
    $('cfgJugTitulo').textContent = esOnline() ? 'Tu jugador' : S.modo === 'campeonato' ? 'Jugadores' : S.modo === 'personalizada' ? 'Jugadores y apuestas (opcional)' : 'Jugadores y apuestas';
    $('filaPasos').hidden = esOnline() || !(S.modo === 'personalizada' || S.modo === 'campeonato');
    $('filaRondas').hidden = esOnline() || S.modo !== 'campeonato';
    $('add').hidden = esOnline() || S.modo === 'rapida' || (S.modo === 'uno' && !S.sala);
    // Partida rápida: sin jugadores ni ajustes, solo elegir manual o automático.
    const rap = S.modo === 'rapida' && !esOnline();
    ['cfgJugTitulo', 'rows'].forEach(id => { $(id).hidden = rap; });
    $('rapidaBox').hidden = true;
    [
      seg('segMode', [['m', 'Manual'], ['a', 'Automático']], () => (ajustes.auto ? 'a' : 'm'),
        v => { ajustes.auto = v === 'a'; $('rowSpeed').hidden = !ajustes.auto; guardarAjustes(); }),
      seg('segSpeed', [['lenta', 'Lenta'], ['normal', 'Normal'], ['rapida', 'Rápida']], () => ajustes.velocidad,
        v => { ajustes.velocidad = v; guardarAjustes(); }),
      (pintaPasos = rango('inPasos', 'inPasosV', () => S.pasos, v => { S.pasos = v; }, () => !!S.sala || !!entradaElegida())),
      rango('inRondas', 'inRondasV', () => S.rondas, v => { S.rondas = v; }, () => !!S.sala)
    ];
    $('rowSpeed').hidden = !ajustes.auto;
    const vivo = enVivo();
    $('segMode').parentElement.hidden = vivo; if (vivo) $('rowSpeed').hidden = true;
    $('start').textContent = vivo ? 'Entrar a la salida' : 'Empezar carrera';
    if (vivo) $('cfgReglas').textContent += ' Sala en vivo: la carrera es simultánea en todos los móviles.';
    pintarSemillas();
    renderFilas();
    ir('config');
  }

  /* ---------- semillas guardadas (solo Partida personalizada) ---------- */
  const entradaElegida = () => (S.modo === 'personalizada' && S.semillaElegida ? Sem.buscar(S.semillaElegida) : null);
  const fechaCorta = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('es', { day: 'numeric', month: 'short' }); };
  const etiquetaSemilla = e => [Semillas.codigo(e.semilla), e.ganador && IDS.includes(e.ganador) ? 'ganó ' + paloDe(e.ganador).nombre : 'sin ganador', `pista ${e.pasos}`, fechaCorta(e.fecha)].filter(Boolean).join(' · ');
  function pintarSemillas() {
    const visible = S.modo === 'personalizada' && !S.sala;               // en una sala la semilla viene en el código
    const lista = Sem.lista();
    if (S.semillaElegida && !lista.some(e => e.id === S.semillaElegida)) S.semillaElegida = null;
    $('filaSemilla').hidden = !visible;
    $('selSemilla').innerHTML = '<option value="">Aleatoria (nueva cada vez)</option>'
      + lista.map(e => `<option value="${e.id}"${e.id === S.semillaElegida ? ' selected' : ''}>${esc(etiquetaSemilla(e))}</option>`).join('');
    const el = entradaElegida();
    $('btnBorrarSemilla').hidden = !el;
    const nota = el ? 'Es la misma carrera que guardaste. Con ella las fichas no cambian.' : lista.length ? '' : 'Aún no tienes ninguna: al acabar una carrera pulsa «Guardar semilla».';
    $('notaSemilla').textContent = nota; $('notaSemilla').hidden = !visible || !nota;
    if (el) S.pasos = el.pasos;                                           // la carrera depende también del largo de la pista
    pintaPasos();
  }

  function renderFilas() {
    const permitidos = palosPermitidos(), conApuesta = S.modo !== 'campeonato' && S.modo !== 'rapida', [min, max] = limitesJug();
    $('rows').innerHTML = S.jugadores.map((p, i) => `
      <div class="prow">
        <input data-i="${i}" data-k="nombre" value="${esc(p.nombre)}" maxlength="14" aria-label="Nombre del jugador ${i + 1}">
        <select data-i="${i}" data-k="palo" aria-label="Palo de ${esc(p.nombre)}">${permitidos.map(id => `<option value="${id}" ${id === p.palo ? 'selected' : ''}>${paloDe(id).nombre}</option>`).join('')}</select>
        ${conApuesta ? `<select data-i="${i}" data-k="apuesta" aria-label="Apuesta de ${esc(p.nombre)}">${[5, 10, 20].map(b => `<option value="${b}" ${b === p.apuesta ? 'selected' : ''}>${b} fichas</option>`).join('')}</select>` : ''}
        <button class="x" data-del="${i}" ${S.jugadores.length <= min ? 'disabled' : ''}>Quitar</button>
      </div>`).join('');
    $('add').disabled = S.jugadores.length >= max;
  }

  /* ---------- empezar ---------- */
  function empezar() {
    ajustarJugadores();
    S.partida = S.jugadores.map((p, i) => ({ id: p.id, nombre: (p.nombre || '').trim() || 'Jugador ' + (i + 1), palo: p.palo, apuesta: p.apuesta, delta: undefined }));
    S.par = S.modo === 'uno' ? (S.sala ? [...S.sala.palos] : [S.partida[0].palo, S.partida[1].palo]) : IDS;
    // En la sala el reparto de palos lo fija el código; los jugadores solo eligen entre ellos.
    S.pasosRapida = ajustes.pasosRapida;         // se fija al empezar: repetir o hacer revancha no cambia la pista aunque se toquen los Ajustes
    const guardada = entradaElegida();
    S.semillaBase = guardada ? guardada.semilla : nuevaSemilla();
    if (guardada) S.pasos = guardada.pasos;
    sinFichas = !!guardada;                      // repetir una carrera ya conocida no debe regalar ni quitar fichas
    S.ronda = 0;
    S.camp = S.modo === 'campeonato' ? new Campeonato({ rondas: S.rondas, jugadores: S.partida }) : null;
    ir('juego');
    if (esOnline()) { entrarOnline(); return; }
    if (enVivo()) { correrSala(); return; }
    nuevaCarrera();
  }

  const pasosEfectivos = () => (S.modo === 'personalizada' || S.modo === 'campeonato' ? (esOnline() && S.onl ? S.onl.pasos : S.sala ? S.sala.pasos : S.pasos) : S.modo === 'rapida' && !S.sala ? S.pasosRapida : PASOS_FIJOS);
  const semillaActual = () => ((S.sala ? S.sala.semilla : S.semillaBase) + S.ronda * 7919) >>> 0;

  function nuevaCarrera() {
    token++; busy = false; auto = false; fase = 'corriendo';
    seguir = S.modo === 'campeonato' || enVivo(); retirar = ajustes.soloQuedan; ganadorLiquidado = sinFichas;
    hist = []; turnoN = 0;
    espera = ajustes.auto && !enVivo();
    if (!enVivo()) { Musica.iniciar(); Sonido.relincho(); }   // en automático, la carrera no arranca hasta pulsar Empezar
    carrera = new Carrera({
      pasos: pasosEfectivos(),
      palos: M.palosEnCarrera(S.modo, S.par),
      rng: M.crearRng(semillaActual())
    });
    S.partida.forEach(p => { p.delta = undefined; });
    log = [S.camp ? `Ronda ${S.ronda + 1} de ${S.camp.rondas}: los caballos están en la salida.` : 'Los caballos están en la salida.'];
    $('cartel').hidden = true;
    $('last').innerHTML = '<div class="slot">Aún no ha salido ninguna carta</div>';
    $('tituloLista').textContent = S.camp ? `Marcador, ronda ${S.ronda + 1} de ${S.camp.rondas}` : sinFichas ? 'Apuestas (misma carrera: las fichas no cambian)' : 'Apuestas';
    $('tituloLista').hidden = $('bets').hidden = S.modo === 'rapida' || !S.partida.length;
    construirPista(); pintarLista(); pintarLog(); sync();
    preload(src(carrera.mazo[carrera.mazo.length - 1])); calentar(carrera.mazo);
  }

  /* ---------- pista ---------- */
  function construirPista() {
    const T = $('track'), meta = carrera.meta, palos = carrera.palos;
    T.style.gridTemplateColumns = `40px repeat(${meta + 1},minmax(0,1fr))`;
    T.style.setProperty('--n', meta + 1); T.style.setProperty('--lanes', palos.length);
    let h = '<div></div>';
    for (let c = 0; c <= meta; c++) h += `<div class="th">${c === 0 ? 'Salida' : c === meta ? 'Meta' : ''}</div>`;
    palos.forEach((id, i) => {
      const p = paloDe(id), b = i % 2 ? '' : ' l1';
      h += `<div class="lane-label${b}" title="${p.nombre}">${mini(p.id)}</div>`;
      for (let c = 0; c <= meta; c++) h += `<div class="cell${b}${c === 0 ? ' start' : ''}${c === meta ? ' meta' : ''}" data-l="${id}" data-c="${c}"></div>`;
    });
    h += '<div class="lane-label small"></div>';
    for (let c = 0; c <= meta; c++) h += `<div class="cell chk" data-k="${c}"></div>`;
    T.innerHTML = h;
    horseEls = {};
    palos.forEach((id, i) => {
      const el = fc({ palo: id, valor: 11 }, { cls: 'horse' }); el.dataset.p = 0; horseEls[id] = el;
      T.querySelector(`.cell[data-l="${id}"][data-c="0"]`).appendChild(el);
      setTimeout(() => el.classList.add('up'), 200 + i * 170);
    });
    chkEls = carrera.cartasPista.map((c, i) => {
      const el = fc(c); T.querySelector(`.cell[data-k="${i + 1}"]`).appendChild(el); return el;
    });
  }
  /** Mueve los caballos a sus casillas. Con `dur` (ms) cada uno galopa de verdad desde donde estaba, levantando polvo. */
  function moverCaballos(pos, dur = 0) {
    for (const id of carrera.palos) {
      const h = horseEls[id], antes = +h.dataset.p, ahora = pos[id];
      if (antes === ahora) continue;
      const desde = !RM && dur >= 260 ? h.getBoundingClientRect() : null;     // dónde se ve ahora, aunque esté a medio galope
      if (h._galope) h._galope.cancel();
      $('track').querySelector(`.cell[data-l="${id}"][data-c="${ahora}"]`).appendChild(h);
      h.dataset.p = ahora; h.classList.remove('hop', 'retreat'); void h.offsetWidth;
      if (desde && galopar(h, desde, ahora > antes, dur)) continue;
      h.classList.add(ahora > antes ? 'hop' : 'retreat');
    }
  }
  /** Animación de galope entre dos casillas: avanza con zancadas (saltitos y balanceo) y suelta nubes de polvo. */
  function galopar(h, desde, avanza, dur) {
    const T = $('track'), hasta = h.getBoundingClientRect();
    const dx = desde.left - hasta.left, dy = desde.top - hasta.top, largo = Math.hypot(dx, dy);
    if (largo < 3) return false;
    const zancadas = Math.max(2, Math.round(dur / 180)), n = zancadas * 2, alto = Math.min(avanza ? 14 : 7, hasta.height * .1), giro = avanza ? 3.5 : 6;
    const kf = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, resta = 1 - (1 - Math.cos(Math.PI * t)) / 2, aire = i % 2 === 1 && i < n;      // sale y llega suave; los pasos impares van en el aire
      kf.push({ offset: t, transform: `translate(${dx * resta}px, ${dy * resta - (aire ? alto : 0)}px) rotate(${aire ? (i % 4 === 1 ? -giro : giro) : 0}deg)` });
    }
    const pos = h.style.position, z = h.style.zIndex;
    h.style.position = 'relative'; h.style.zIndex = 6;                         // el caballo va por encima de su polvo
    const fin = () => { h.style.position = pos; h.style.zIndex = z; };
    h._galope = h.animate(kf, { duration: dur, easing: 'linear' });
    h._galope.onfinish = h._galope.oncancel = fin;
    polvo(T, desde, hasta, dx, dy, largo, dur, avanza);
    return true;
  }
  function polvo(T, desde, hasta, dx, dy, largo, dur, avanza) {
    const caja = T.getBoundingClientRect(), ux = dx / largo, uy = dy / largo;     // (ux, uy) apunta hacia atrás: ahí queda el polvo
    const nube = (cx, cy, tam, vida, deriva) => {
      const d = document.createElement('div');
      d.className = 'polvo';
      d.style.cssText = `left:${cx - caja.left + T.scrollLeft}px;top:${cy - caja.top + T.scrollTop}px;width:${tam}px;height:${tam}px`;
      T.appendChild(d);
      const a = d.animate([
        { opacity: .9, transform: 'translate(-50%,-50%) scale(.5)' },
        { opacity: 0, transform: `translate(calc(-50% + ${ux * deriva + (Math.random() - .5) * 12}px), calc(-50% + ${uy * deriva - 10}px)) scale(1.7)` }
      ], { duration: vida, easing: 'ease-out' });
      a.onfinish = a.oncancel = () => d.remove();
    };
    const ancho = hasta.width, pies = hasta.height * .38, nubes = Math.min(8, Math.max(4, Math.round(dur / 80)));
    for (let j = 0; j < nubes; j++) {
      const t = j / nubes, resta = 1 - (1 - Math.cos(Math.PI * t)) / 2;
      setTimeout(() => nube(
        hasta.left + ancho / 2 + dx * resta + ux * ancho * .3 + (Math.random() - .5) * 8,
        hasta.top + hasta.height / 2 + dy * resta + pies + (Math.random() - .5) * 6,
        ancho * (.5 + Math.random() * .32), 650 + Math.random() * 300, ancho * .55), t * dur);
    }
    if (avanza) setTimeout(() => { for (let k = 0; k < 2; k++) nube(hasta.left + ancho * (.3 + k * .4), hasta.top + hasta.height / 2 + pies, ancho * .75, 800 + k * 150, ancho * .45 * (k ? 1 : -1)); }, dur);   // polvo al frenar
  }
  function ponerPuesto(id, texto, extra = '') {
    const celda = horseEls[id].parentElement;
    celda.querySelectorAll('.puesto').forEach(e => e.remove());
    const b = document.createElement('span');
    b.className = 'puesto ' + extra; b.textContent = texto; celda.appendChild(b);
  }

  /* ---------- lista de apuestas / marcador y crónica ---------- */
  function pintarLista() {
    $('bets').innerHTML = S.partida.map(p => {
      const pal = paloDe(p.palo);
      if (S.camp) {
        const total = S.camp.puntosDe(p), ult = S.camp.ultimaRonda[p.palo];
        const extra = fase === 'fin' && ult !== undefined ? `<span class="delta pos">+${ult}</span>` : '';
        return `<li>${mini(pal.id)}<span>${esc(p.nombre)} con ${pal.nombre.toLowerCase()}</span><span class="chips">${total} puntos${extra}</span></li>`;
      }
      const d = p.delta !== undefined ? `<span class="delta ${p.delta > 0 ? 'pos' : 'neg'}">${p.delta > 0 ? '+' : ''}${p.delta}</span>` : '';
      return `<li>${mini(pal.id)}<span>${esc(p.nombre)} apuesta ${p.apuesta} a ${pal.nombre.toLowerCase()}</span><span class="chips">${Fch.de(p)} fichas${d}</span></li>`;
    }).join('');
  }
  const decir = t => { log.unshift(t); if (log.length > 6) log.pop(); };
  const pintarLog = () => { $('log').innerHTML = log.map(t => `<li>${esc(t)}</li>`).join(''); };

  function sync() {
    const n = carrera ? carrera.mazo.length : 0, corriendo = fase === 'corriendo';
    $('deck').disabled = !carrera || !corriendo || busy || auto || (esOnline() && (!onlListo || (S.onl && !S.onl.auto && !Online.soyAnfitrion())));
    $('deckCount').textContent = fase === 'fin' ? 'Fin de carrera'
      : fase === 'ganador' ? 'Hay ganador'
      : espera ? 'Toca para jugar a mano' : auto ? `${n} cartas` : `Toca el mazo (${n})`;
    $('auto').setAttribute('aria-pressed', auto);
    $('auto').textContent = espera ? 'Empezar' : auto ? 'Pausar' : 'Automático';
    $('auto').classList.toggle('rojo', espera);
    $('auto').classList.toggle('ghost', !espera);
    $('auto').disabled = !corriendo;
    const hostOn = esOnline() && Online.soyAnfitrion();
    $('spd').hidden = !auto || (enVivo() && !hostOn); $('auto').hidden = enVivo() && !hostOn;
    $('spd').value = esOnline() && S.onl ? S.onl.vel : ajustes.velocidad;
  }
  function setAuto(v) { auto = v; sync(); if (v && !busy && fase === 'corriendo') sacar(); }

  /* ---------- un turno ---------- */
  async function sacar() {
    if (busy || fase !== 'corriendo' || !carrera || carrera.agotada) return;
    busy = true; const mi = token;
    const f0 = enVivo() ? (esOnline() && S.onl ? S.onl.F : 1.4) : auto ? SPEEDS[ajustes.velocidad] : .9, f = f0 * (catchup ? .25 : 1), w = ms => sleep(ms * f);
    if (!RM) document.documentElement.style.setProperty('--flip', (.75 * f) + 's');

    if (seguir && retirar && !enVivo()) carrera.retirarLlegados();   // al seguir, solo salen cartas de quienes aún corren
    const r = carrera.jugarTurno();
    registrarTurno(r);
    if (r.mazoReciclado) decir('Se acaba el mazo: se baraja el descarte.');
    sync();
    const el = fc(r.carta, { cls: 'deal' });
    $('last').replaceChildren(el);
    await preload(src(r.carta)); if (mi !== token) return;
    el.classList.add('up'); Sonido.carta();
    await w(1000); if (mi !== token) return;

    const nom = nombreCarta(r.carta);
    let abreCartel = false, durGalope = 0;
    if (r.avanza) {
      // El galope dura lo que dura el sonido del caballo. En una sala en vivo se mantiene el ritmo de siempre: todos los móviles comparten horario.
      const seg = Sonido.casco(carrera.palos.indexOf(r.avanza), carrera.palos.length);
      durGalope = f < .5 ? 0 : enVivo() ? Math.round(520 * f) : Math.round((seg || DUR_GALOPE) * 1000);
      moverCaballos(r.posTrasAvance, durGalope);
      decir(`Sale el ${nom}: avanza el caballo de ${minus(r.carta.palo)}.`);
    } else {
      decir(`Sale el ${nom}: su caballo ya ha llegado y no pasa nada.`);
    }
    if (r.llegada) {
      const puesto = carrera.clasificacion.indexOf(r.llegada) + 1;
      ponerPuesto(r.llegada, puesto + 'º', puesto === 1 ? 'p1' : ''); Sonido.llegada();
      decir(`El caballo de ${minus(r.llegada)} cruza la meta en ${puesto}.º lugar.`);
      if (r.ganador) {
        horseEls[r.llegada].classList.add('win'); Sonido.ganador(); Sonido.relincho(.7);
        if (window.Confeti) Confeti.lanzar([paloDe(r.ganador).color]);
        liquidarFichas(r.ganador);
        if (ajustes.vibracion && navigator.vibrate) navigator.vibrate([60, 40, 120]);
        abreCartel = !seguir;
      }
    }
    pintarLista(); pintarLog();
    await sleep(enVivo() ? 550 * f : Math.max(550 * f, durGalope + 150)); if (mi !== token) return;     // la carta siguiente espera a que acabe el galope

    for (const rev of r.revelaciones) {
      let durRetro = 0;
      chkEls[rev.paso - 1].classList.add('up'); Sonido.carta();
      await w(1050); if (mi !== token) return;
      if (rev.retrocede) {
        Sonido.retroceso();
        durRetro = f < .5 ? 0 : enVivo() ? Math.round(520 * f) : DUR_RETROCESO;
        moverCaballos(rev.posDespues, durRetro);
        decir(`Control ${rev.paso}: se voltea el ${nombreCarta(rev.carta)} y el caballo de ${minus(rev.carta.palo)} retrocede.`);
      } else {
        decir(`Control ${rev.paso}: se voltea el ${nombreCarta(rev.carta)}; su caballo ya llegó y no retrocede.`);
      }
      pintarLog();
      await sleep(enVivo() ? 550 * f : Math.max(550 * f, durRetro + 150)); if (mi !== token) return;
    }

    busy = false;
    if (r.agotada) { terminar(); return; }
    if (abreCartel) { cartelGanador(); return; }
    sync();
    if (carrera.mazo.length) preload(src(carrera.mazo[carrera.mazo.length - 1]));
    if (auto && !enVivo()) setTimeout(() => { if (mi === token) sacar(); }, 800 * f);
  }

  /* historial resumido: una línea por carta, lo más reciente arriba */
  function registrarTurno(r) {
    turnoN++;
    const subs = [];
    if (r.mazoReciclado) subs.push('Se baraja el descarte.');
    if (r.llegada) subs.push(`El caballo de ${minus(r.llegada)} llega en ${carrera.clasificacion.indexOf(r.llegada) + 1}.º lugar.`);
    r.revelaciones.forEach(rev => subs.push(`Control ${rev.paso} (${nombreCarta(rev.carta)}): ${rev.retrocede ? minus(rev.retrocede) + ' retrocede' : 'sin efecto'}.`));
    hist.push({ n: turnoN, carta: r.carta, main: `${nombreCarta(r.carta)}: ${r.avanza ? minus(r.avanza) + ' avanza' : 'sin efecto'}`, subs, llega: !!r.llegada });
  }
  function abrirHistorial() {
    $('histSala').hidden = !S.sala;
    if (S.sala) $('histSala').textContent = 'Sala ' + codigoLegible(S.sala);
    $('histLista').innerHTML = hist.length
      ? hist.slice().reverse().map(e => `<li class="${e.llega ? 'llega' : ''}"><span class="n">${e.n}</span><img class="mini" src="${src(e.carta)}" alt="${esc(nombreCarta(e.carta))}"><div>${esc(e.main)}${e.subs.map(t => `<span class="sub">${esc(t)}</span>`).join('')}</div></li>`).join('')
      : '<li>Aún no ha salido ninguna carta.</li>';
    $('dHist').showModal();
  }

  function liquidarFichas(ganador) {
    if (S.camp || S.modo === 'rapida' || ganadorLiquidado) return;
    ganadorLiquidado = true;
    S.partida.forEach(p => {
      p.delta = p.palo === ganador ? p.apuesta * PAGO : -p.apuesta;
      Fch.cambiar(p, p.delta);
    });
    Fch.guardar();
  }

  /* ---------- carteles ---------- */
  const quienes = palo => (S.modo === 'rapida' ? [] : S.partida.filter(p => p.palo === palo).map(p => p.nombre));
  function cartelGanador() {
    fase = 'ganador'; auto = false; sync();
    const g = carrera.ganador, cobran = quienes(g);
    $('cartel').innerHTML = `
      <h2>Gana el caballo de ${minus(g)}</h2>
      <p>${S.modo === 'rapida' || !S.partida.length ? '' : cobran.length ? (S.modo === 'campeonato' ? 'Va con ' : 'Cobra: ') + esc(cobran.join(', ')) + '.' : 'Nadie había apostado por él.'}</p>
      <div class="acciones-fila">
        <button id="cSeguir">Continuar con los que quedan</button>
        <button id="cSeguirTodas" class="ghost">Continuar con todas las cartas</button>
        <button id="cRevancha" class="ghost">Revancha</button>
        ${botonesSemilla()}
        <button id="cFin" class="ghost">Finalizar</button>
      </div>`;
    $('cartel').hidden = false;
    pintarLista(); $('cartel').scrollIntoView({ block: 'nearest', behavior: RM ? 'auto' : 'smooth' });
  }

  function listaClasificacion() {
    const filas = carrera.clasificacion.map((p, i) => {
      const pts = S.camp ? `<span class="pts">+${S.camp.ultimaRonda[p]} pts</span>` : '';
      const q = quienes(p);
      return `<li${i < 3 ? ` class="m${i + 1}"` : ''}><span class="n">${i + 1}.º</span>${mini(paloDe(p).id)}${paloDe(p).nombre}${q.length ? `<span class="quien">${esc(q.join(', '))}</span>` : ''}${pts}</li>`;
    });
    carrera.descolgados.forEach(p => {
      const q = quienes(p);
      filas.push(`<li><span class="n">—</span>${mini(paloDe(p).id)}${paloDe(p).nombre}${q.length ? `<span class="quien">${esc(q.join(', '))}</span>` : ''}<span class="pts">No llegó</span></li>`);
    });
    return `<ol class="clasif">${filas.join('')}</ol>`;
  }

  function terminar() {
    fase = 'fin'; auto = false; busy = false; sync(); Musica.parar(true);
    carrera.descolgados.forEach(id => { horseEls[id].classList.add('colgado'); ponerPuesto(id, 'Parado'); });
    const sinGanador = !carrera.ganador;
    if (S.camp) S.camp.anotar(carrera);
    let html;
    if (S.camp) {
      const c = S.camp, ultima = c.terminado;
      const marcador = `<ol class="clasif">${c.clasificacion.map((j, i) => `<li${i < 3 ? ` class="m${i + 1}"` : ''}><span class="n">${i + 1}.º</span>${mini(paloDe(j.palo).id)}${esc(j.nombre)}<span class="quien">${paloDe(j.palo).nombre}</span><span class="pts">${c.puntosDe(j)} pts</span></li>`).join('')}</ol>`;
      html = `<h2>${ultima ? 'Campeonato terminado' : `Fin de la ronda ${c.rondasCorridas.length} de ${c.rondas}`}</h2>`
        + (ultima ? `<p><b>${c.campeones.length > 1 ? 'Campeones' : 'Campeón'}: ${esc(c.campeones.map(j => j.nombre).join(', '))}</b></p>` : '')
        + `<h3>Llegada de esta ronda</h3>${sinGanador ? '<p>Ningún caballo pudo llegar a la meta.</p>' : ''}${listaClasificacion()}<h3 style="margin-top:12px">Marcador</h3>${marcador}`
        + `<div class="acciones-fila">${ultima
            ? '<button id="cNuevoCamp">Nuevo campeonato</button>'
            : `<button id="cSiguiente">Siguiente ronda (${c.rondasCorridas.length + 1} de ${c.rondas})</button>`}
           ${botonesSemilla()}<button id="cFin" class="ghost">Finalizar</button></div>`;
    } else {
      html = `<h2>${sinGanador ? 'Carrera sin ganador' : 'Clasificación'}</h2>${sinGanador ? '<p>Ningún caballo pudo llegar a la meta.</p>' : ''}${listaClasificacion()}
        <div class="acciones-fila"><button id="cRevancha">Revancha</button>${botonesSemilla()}<button id="cFin" class="ghost">Finalizar</button></div>`;
    }
    $('cartel').innerHTML = html; $('cartel').hidden = false;
    if (S.camp && S.camp.terminado && window.Confeti) Confeti.lanzar(S.camp.campeones.map(j => paloDe(j.palo).color), { cantidad: 240, vida: 4.2 });
    if (enVivo()) { $('cartel').querySelectorAll('button:not(#cFin)').forEach(b => b.remove()); $('cartel').insertAdjacentHTML('beforeend', '<p id="cuenta"></p>'); if (esOnline()) finOnline(); }
    pintarLista(); $('cartel').scrollIntoView({ block: 'nearest', behavior: RM ? 'auto' : 'smooth' });
  }

  function seguirCarrera(soloQuedan) {       // true: sin las cartas de quienes ya llegaron · false: con todas
    retirar = soloQuedan !== false;
    $('cartel').hidden = true; seguir = true; fase = 'corriendo'; sync();
    if (ajustes.auto) setAuto(true);
  }
  function revancha() {
    if (S.camp) { S.camp = new Campeonato({ rondas: S.rondas, jugadores: S.partida }); S.ronda = 0; }
    if (S.sala) {
      S.sala = Object.assign({}, S.sala, { semilla: nuevaSemilla() });
      actualizarBarras();
      avisar('Sala nueva: ' + codigoLegible(S.sala) + '. Hay que volver a pasar el código.');
    } else {
      S.semillaBase = nuevaSemilla();
    }
    sinFichas = false;
    nuevaCarrera();
  }
  /** Vuelve a correr exactamente la misma carrera (misma semilla, misma pista, mismas cartas). Las fichas no cambian. */
  function repetir() { sinFichas = true; nuevaCarrera(); }
  const puedeRepetir = () => !enVivo() && !S.camp;
  const puedeGuardar = () => !enVivo() && !S.sala && !!carrera && carrera.palos.length === 4;
  const botonesSemilla = () => (puedeRepetir() ? '<button id="cRepetir" class="ghost" title="Vuelve a correr exactamente esta carrera: las mismas cartas en el mismo orden">Repetir la misma carrera</button>' : '') + (puedeGuardar() ? '<button id="cGuardar" class="ghost">Guardar semilla</button>' : '');
  function guardarSemilla(boton) {
    const r = Sem.guardar({ semilla: semillaActual(), pasos: pasosEfectivos(), ganador: carrera.ganador || null });
    if (!r.ok) { avisar('No se pudo guardar la semilla.'); return; }
    const cod = Semillas.codigo(r.entrada.semilla);
    avisar(r.repetida ? `La semilla ${cod} ya estaba guardada.` : `Semilla ${cod} guardada. Puedes elegirla en Partida personalizada.`, 3800);
    boton.textContent = 'Semilla guardada'; boton.disabled = true;
  }
  function siguienteRonda() { S.ronda++; nuevaCarrera(); }

  /* Sala en vivo: cada carta sale a una hora fija calculada con la semilla de la sala,
     así que todos los móviles ven la misma carrera a la vez. Las carreras se encadenan solas. */
  /* Indicador de conexión: un punto junto al logo (verde, ámbar parpadeando o rojo) y avisos al cambiar. */
  let conPrev = 'fuera';
  function estadoCon(e) {
    const m = $('marca');
    if (e === 'fuera') m.removeAttribute('data-con'); else m.dataset.con = e;
    m.title = { ok: 'Conectado a la sala', reconectando: 'Reconectando con la sala…', error: 'Sin conexión con la sala' }[e] || '';
    if (e === 'ok' && conPrev !== 'ok' && conPrev !== 'fuera') avisar('Conectado a la sala');
    conPrev = e;
  }
  window.addEventListener('offline', () => { if (esOnline() && conPrev !== 'fuera') estadoCon('error'); });

  /* ---------- Sala online (Supabase): lobby y salida simultánea ----------
     El anfitrión (el primero en conectarse) manda «sale la carrera n a esta hora»; cada móvil calcula la
     carrera con la semilla de la sala y la ve a la vez. Se envían muy pocos mensajes. */
  let lobbyActivo = false, ultimoInicio = null, ultimaLista = [], onlListo = false, turnosObjetivo = 0, turnosJugados = 0, workerOn = false, catchup = false, ultimoIni = 0, turnoPendiente = false, conduciendo = false, eraHost = false, vistoOtro = false;
  const MAX_MOVILES = 8;
  const VEL_F = { lenta: 2, normal: 1.4, rapida: .9 };
  const payloadInicio = (n, retraso) => ({ n, inicio: ahora() + retraso, retraso, pasos: S.onl.pasos, rondas: S.onl.rondas, auto: S.onl.auto, vel: S.onl.vel, F: VEL_F[S.onl.vel] });
  function pintarLobby(l) {
    if (l) ultimaLista = l; else l = ultimaLista;
    if (!lobbyActivo || !S.onl) return;
    const host = Online.soyAnfitrion() && (S.creador || vistoOtro), o = S.onl, jug = l.flatMap(x => x.jugadores || []);
    const btn = (at, v, t, on) => `<button type="button" data-${at}="${v}" class="${on ? 'on' : ''}">${t}</button>`;
    const aj = host ? `<div class="cfg">
      <div class="cfgrow"><span>Carrera</span><div class="seg">${btn('om', 'a', 'Automático', o.auto)}${btn('om', 'm', 'Manual', !o.auto)}</div></div>
      ${o.auto ? `<div class="cfgrow"><span>Ritmo</span><div class="seg">${btn('ov', 'lenta', 'Lenta', o.vel === 'lenta')}${btn('ov', 'normal', 'Normal', o.vel === 'normal')}${btn('ov', 'rapida', 'Rápida', o.vel === 'rapida')}</div></div>` : ''}
      ${S.modo === 'personalizada' || S.modo === 'campeonato' ? `<div class="cfgrow"><span>Pista</span><input type="range" id="oPasos" min="2" max="12" value="${o.pasos}"><span class="valor" id="oPasosV">${o.pasos}</span></div>` : ''}
      ${S.modo === 'campeonato' ? `<div class="cfgrow"><span>Rondas</span><input type="range" id="oRondas" min="2" max="10" value="${o.rondas}"><span class="valor" id="oRondasV">${o.rondas}</span></div>` : ''}
    </div>` : (l.length <= 1 && !S.creador ? '<p>Todavía no hay nadie más en la sala. Revisa que el código sea el correcto o espera a que entre el anfitrión.</p>' : '<p>El anfitrión elige los ajustes y empieza la carrera.</p>');
    $('cartel').innerHTML = `<h2>Sala ${codigoLegible(S.sala)}</h2><p>${l.length} móvil${l.length === 1 ? '' : 'es'} conectado${l.length === 1 ? '' : 's'}${host ? ' (eres el anfitrión)' : ''}.</p>`
      + (jug.length ? `<ul class="clasif">${jug.map(j => `<li>${mini(j.palo)}${esc(j.nombre)}<span class="quien">${paloDe(j.palo).nombre}</span></li>`).join('')}</ul>` : '')
      + aj + (host ? '<div class="acciones-fila"><button id="cEmpezarOnline">Empezar carrera</button></div>' : '');
    $('cartel').hidden = false;
  }
  function finOnline() {
    const c = $('cuenta'); if (!c) return;
    const fin = S.camp && S.camp.terminado;
    if (Online.soyAnfitrion() && !fin) c.outerHTML = `<div class="acciones-fila"><button id="cOtraOnline">${S.camp ? 'Siguiente ronda' : 'Otra carrera'}</button></div>`;
    else c.textContent = fin ? 'Campeonato terminado.' : 'Esperando al anfitrión…';
  }
  async function disputar(n, ini, p) {
    S.onl = { pasos: p.pasos, rondas: p.rondas, auto: p.auto, vel: p.vel, F: p.F };
    if (S.camp) S.camp.rondas = p.rondas;
    S.ronda = n; onlListo = false; turnosObjetivo = 0; turnosJugados = 0; turnoPendiente = false;
    nuevaCarrera(); auto = p.auto; sync();
    const mi = token;
    $('cartel').innerHTML = `<h2 id="cuentaT"></h2><p>${p.auto ? 'Todos los móviles de la sala salen a la vez.' : 'Modo manual: el anfitrión destapa las cartas y todos las veis a la vez.'}</p>`; $('cartel').hidden = false;
    while (ahora() < ini) {
      $('cuentaT').textContent = `La carrera sale en ${Math.max(0, Math.ceil((ini - ahora()) / 1000))} s`;
      await sleep(250); if (mi !== token) return;
    }
    $('cartel').hidden = true; onlListo = true; sync(); Sonido.ya(); Sonido.relincho(.35); Musica.iniciar();
    bombear(mi); conducir(mi);
  }
  // Modo manual: el anfitrión avisa «ya van N cartas» y cada móvil las va destapando hasta ponerse al día
  // (si un aviso se pierde o llegas tarde, se recuperan solas y más deprisa).
  async function bombear(mi) {
    if (workerOn) return; workerOn = true;
    try {
      while (mi === token && onlListo && fase === 'corriendo' && carrera && !carrera.agotada && turnosJugados < turnosObjetivo) {
        while (busy) { await sleep(20); if (mi !== token) return; }
        catchup = turnosObjetivo - turnosJugados > 1; turnosJugados++;
        await sacar();
      }
    } finally {
      workerOn = false; catchup = false; turnoPendiente = false; sync();
      if (mi === token && onlListo && turnosJugados < turnosObjetivo) bombear(mi);
    }
  }
  // Modo automático online: el anfitrión manda una carta cada cierto tiempo. Si se va, otro toma el relevo.
  async function conducir(mi) {
    if (conduciendo) return; conduciendo = true;
    const sigue = () => mi === token && onlListo && fase === 'corriendo' && carrera && !carrera.agotada && S.onl && S.onl.auto && Online.soyAnfitrion();
    try {
      while (sigue()) {
        if (turnosJugados >= turnosObjetivo && !busy) {
          await sleep(800 * S.onl.F); if (!sigue()) break;
          if (turnosJugados >= turnosObjetivo && !busy) Online.enviarTurno({ n: S.ronda, k: turnosObjetivo });
          await sleep(400);
        } else await sleep(100);
      }
    } finally { conduciendo = false; }
  }
  const modoOnline = () => ({ auto: S.onl.auto, vel: S.onl.vel, F: S.onl.F });

  function entrarOnline() {
    eraHost = false; vistoOtro = false;
    S.onl = { pasos: S.sala.pasos, rondas: S.sala.rondas, auto: true, vel: 'normal', F: VEL_F.normal };
    S.ronda = 0; nuevaCarrera(); auto = true; onlListo = false; sync();
    Musica.iniciar();                     // la música arranca al entrar a la mesa
    lobbyActivo = true; ultimoInicio = null;
    Online.entrar(M.codigoSala(S.sala).slice(0, 8), S.partida.map(q => ({ nombre: q.nombre, palo: q.palo })), {
      alCambiar: l => {                      // cambios de quién está conectado (y relevo de anfitrión)
        if (l.length > 1) vistoOtro = true;
        if (l.length > MAX_MOVILES && l.slice(MAX_MOVILES).some(x => x.id === Online.miId)) {
          Online.salir(); avisar(`La sala está llena (máximo ${MAX_MOVILES} móviles).`, 6000); ir('amigos'); return;
        }
        pintarLobby(l);
        const host = Online.soyAnfitrion();
        if (host && !eraHost && l.length > 1) avisar('Ahora eres el anfitrión de la sala');
        eraHost = host; sync();
        if (host) { if (onlListo) conducir(token); if (fase === 'fin') finOnline(); }
      },
      alModo: p => {
        if (!S.onl) return;
        S.onl.auto = p.auto; S.onl.vel = p.vel; S.onl.F = p.F; auto = p.auto; sync();
        if (onlListo && Online.soyAnfitrion()) conducir(token);
      },
      alInicio: p => {
        if (ultimoInicio && ultimoInicio.n === p.n && ultimoInicio.inicio === p.inicio) return;
        const tarde = !ultimoInicio && p.retraso < -3000;
        lobbyActivo = false; ultimoInicio = p; if (tarde) avisar('Carrera en curso: te pones al día…', 4000); ultimoIni = ahora() + p.retraso; disputar(p.n, ultimoIni, p);
      },
      alTurno: p => {
        if (p.n !== S.ronda) return;
        turnosObjetivo = Math.max(turnosObjetivo, p.k + 1); bombear(token);
      },
      alUnirse: () => {                      // quien entra tarde recibe el estado y se pone al día
        if (!Online.soyAnfitrion() || !ultimoInicio) return;
        Online.enviarInicio({ ...ultimoInicio, retraso: ultimoIni - ahora() });
        if (S.onl) Online.enviarModo(modoOnline());
        if (turnosObjetivo > 0) Online.enviarTurno({ n: ultimoInicio.n, k: turnosObjetivo - 1 });
      },
      alError: m => (m === 'timeout'
        ? avisar('No se pudo conectar con el servidor de salas. Revisa tu conexión o que el proyecto de Supabase esté activo.', 7000)
        : avisar('Sin conexión con la sala. Reintentando…')),
      alEstado: estadoCon
    }, S.creador);
    pintarLobby([]);
  }

  // Ajustes del anfitrión dentro del lobby.
  $('cartel').addEventListener('click', e => {
    const d = e.target.dataset; if (!S.onl || !lobbyActivo) return;
    if (d.om !== undefined) { S.onl.auto = d.om === 'a'; pintarLobby(); }
    else if (d.ov !== undefined) { S.onl.vel = d.ov; S.onl.F = VEL_F[d.ov]; pintarLobby(); }
  });
  $('cartel').addEventListener('input', e => {
    if (!S.onl) return;
    if (e.target.id === 'oPasos') { S.onl.pasos = +e.target.value; $('oPasosV').textContent = e.target.value; }
    else if (e.target.id === 'oRondas') { S.onl.rondas = +e.target.value; $('oRondasV').textContent = e.target.value; }
  });

  async function correrSala() {
    const sala = S.sala;
    let n = 0, ini = M.inicioDeSlot(sala.slot, ahora());
    for (;;) {                                   // si llegas tarde, esperas a la siguiente carrera
      const fin = ini + M.planCarrera(sala, n).total;
      if (ahora() < ini + 3000) break;
      n++; ini = M.siguienteInicio(fin);
    }
    for (;;) {
      if (S.camp && n >= S.camp.rondas) { avisar('Este campeonato de sala ya ha terminado.'); return; }
      S.ronda = n; nuevaCarrera();
      const mi = token, plan = M.planCarrera(sala, n);
      $('cartel').innerHTML = '<h2 id="cuentaT"></h2><p>Todos los móviles de la sala salen a la vez.</p>'; $('cartel').hidden = false;
      while (ahora() < ini) {
        $('cuentaT').textContent = `La carrera sale en ${Math.max(0, Math.ceil((ini - ahora()) / 1000))} s`;
        await sleep(250); if (mi !== token) return;
      }
      $('cartel').hidden = true; auto = true; sync();
      for (const t of plan.inicios) {
        while (ahora() < ini + t) { await sleep(40); if (mi !== token) return; }
        while (busy) { await sleep(20); if (mi !== token) return; }
        await sacar(); if (mi !== token) return;
      }
      const sig = M.siguienteInicio(ini + plan.total);
      n++; if (S.camp && n >= S.camp.rondas) return;
      ini = sig;
      while (ahora() < ini) {
        const c = $('cuenta');
        if (c) c.textContent = `Siguiente carrera a las ${fmtHora(ini)} (en ${Math.max(0, Math.ceil((ini - ahora()) / 1000))} s)`;
        await sleep(250); if (mi !== token) return;
      }
    }
  }

  /* ---------- eventos ---------- */
  document.querySelectorAll('.modo[data-modo]').forEach(b => { b.onclick = () => abrirConfig(b.dataset.modo); });
  $('btnAmigos').onclick = () => { pintarAmigos(); ir('amigos'); };
  $('btnMenu').onclick = async () => {
    if (!(await salirSiSeguro('Si sales ahora, se pierde la carrera en marcha.'))) return;
    S.sala = null;
    ir('menu');
  };
  $('btnCrearSala').onclick = crearSala;
  $('btnIrMesa').onclick = () => { if (S.salaCreada) entrarSala(S.salaCreada, true); };
  $('btnWhats').onclick = () => { if (!S.salaCreada) return; const c = S.salaCreada; window.open('https://wa.me/?text=' + encodeURIComponent(`Carrera de caballos, sala ${codigoLegible(c)} ${c.slot != null ? '(sale a las ' + fmtHora(M.inicioDeSlot(c.slot, ahora())) + ')' : ''}: ${enlaceSala(c)}`), '_blank'); };
  $('btnCopiarCodigo').onclick = async () => { if (!S.salaCreada) return; avisar((await copiar(M.codigoSala(S.salaCreada))) ? 'Código copiado' : 'No se ha podido copiar'); };
  $('btnCopiarEnlace').onclick = async () => {
    if (!S.salaCreada) return;
    if (navigator.share) { try { await navigator.share({ title: 'Carrera de caballos', text: 'Sala ' + M.codigoSala(S.salaCreada), url: enlaceSala(S.salaCreada) }); } catch (e) { /* cancelado */ } return; }
    avisar((await copiar(enlaceSala(S.salaCreada))) ? 'Enlace copiado' : 'No se ha podido copiar');
  };
  document.querySelectorAll('[data-copiar]').forEach(b => { b.onclick = () => copiarSala(b.dataset.copiar); });
  if (navigator.share) { $('btnCopiarEnlace').textContent = 'Compartir enlace'; document.querySelectorAll('[data-copiar="enlace"]').forEach(b => { b.textContent = 'Compartir enlace'; }); }
  $('btnUnirme').onclick = () => unirse($('inCodigo').value);
  $('inCodigo').onkeydown = e => { if (e.key === 'Enter') unirse($('inCodigo').value); };

  $('opPanos').onclick = e => { const b = e.target.closest('[data-pano]'); if (!b) return; ajustes.pano = b.dataset.pano; guardarAjustes(); aplicarTema(); pintarPersonalizar(); };
  $('opDorsos').onclick = e => { const b = e.target.closest('[data-dorso]'); if (!b) return; ajustes.dorso = b.dataset.dorso; guardarAjustes(); aplicarTema(); pintarPersonalizar(); };

  $('rows').addEventListener('input', e => {
    const t = e.target; if (t.dataset.k === 'nombre') { S.jugadores[+t.dataset.i].nombre = t.value; guardarJugadores(); }
  });
  $('rows').addEventListener('change', e => {
    const t = e.target, k = t.dataset.k, i = +t.dataset.i;
    if (!k || k === 'nombre') return;
    if (k === 'apuesta') S.jugadores[i].apuesta = +t.value;
    else {
      const antes = S.jugadores[i].palo; S.jugadores[i].palo = t.value;
      if (S.modo === 'uno' && S.jugadores.length === 2) { const otro = S.jugadores[1 - i]; if (otro.palo === t.value) otro.palo = antes; renderFilas(); }
    }
    guardarJugadores();
  });
  $('rows').addEventListener('click', e => {
    const d = e.target.dataset.del;
    if (d !== undefined && S.jugadores.length > limitesJug()[0]) { S.jugadores.splice(+d, 1); guardarJugadores(); renderFilas(); }
  });
  $('add').onclick = () => {
    if (S.jugadores.length < limitesJug()[1]) {
      S.jugadores.push({ id: Fichas.nuevoId(), nombre: 'Jugador ' + (S.jugadores.length + 1), palo: IDS[S.jugadores.length % 4], apuesta: 10 });
      guardarJugadores(); renderFilas();
    }
  };
  $('start').onclick = empezar;
  $('rapManual').onclick = () => { ajustes.auto = false; guardarAjustes(); empezar(); };
  $('rapAuto').onclick = () => { ajustes.auto = true; guardarAjustes(); empezar(); };

  $('deck').onclick = () => {
    if (esOnline() && S.onl && !S.onl.auto) {   // online manual: solo el anfitrión destapa, y lo ven todos
      if (Online.soyAnfitrion() && onlListo && !busy && !turnoPendiente && fase === 'corriendo') {
        turnoPendiente = true; if (ajustes.vibracion) haptico();
        Online.enviarTurno({ n: S.ronda, k: turnosObjetivo });
        setTimeout(() => { turnoPendiente = false; }, 4000);
      }
      return;
    }
    if (espera) espera = false; else if (auto) return;
    if (ajustes.vibracion) haptico();
    sacar();
  };
  $('btnHist').onclick = abrirHistorial;
  $('auto').onclick = () => {
    if (esOnline() && S.onl) {                   // online: solo el anfitrión cambia entre manual y automático
      if (Online.soyAnfitrion()) { S.onl.auto = !S.onl.auto; Online.enviarModo(modoOnline()); }
      return;
    }
    if (espera) { espera = false; setAuto(true); } else setAuto(!auto); };
  $('spd').onchange = e => {
    if (esOnline() && S.onl) {
      if (Online.soyAnfitrion()) { S.onl.vel = e.target.value; S.onl.F = VEL_F[e.target.value]; Online.enviarModo(modoOnline()); }
      return;
    }
    ajustes.velocidad = e.target.value; guardarAjustes();
  };
  $('salir').onclick = async () => {
    if (!(await salirSiSeguro('Si sales ahora, se pierde la carrera en marcha.'))) return;
    abrirConfig(null);
  };
  $('cartel').addEventListener('click', e => {
    const id = e.target.id;
    if (id === 'cSeguir') seguirCarrera(true);
    else if (id === 'cSeguirTodas') seguirCarrera(false);
    else if (id === 'cRevancha' || id === 'cNuevoCamp') revancha();
    else if (id === 'cRepetir') repetir();
    else if (id === 'cGuardar') guardarSemilla(e.target);
    else if (id === 'cSiguiente') siguienteRonda();
    else if (id === 'cEmpezarOnline') Online.enviarInicio(payloadInicio(0, 6000));
    else if (id === 'cOtraOnline') Online.enviarInicio(payloadInicio(S.ronda + 1, 8000));
    else if (id === 'cFin') { token++; S.sala = null; ir('menu'); }
  });

  /* ajustes y créditos */
  $('btnAjustes').onclick = () => {
    pintarPersonalizar();
    $('ajVibra').checked = ajustes.vibracion;
    $('ajMusica').checked = ajustes.musica; $('ajEfectos').checked = ajustes.efectos; $('ajVol').value = Math.round(ajustes.volumen * 100); $('ajPantalla').checked = ajustes.pantalla; $('ajQuedan').checked = ajustes.soloQuedan; $('ajIntro').checked = ajustes.intro !== false;
    $('ajPasosRapida').value = ajustes.pasosRapida; $('ajPasosRapidaV').textContent = ajustes.pasosRapida;
    $('ajVol').closest('label').hidden = !Sonido.volumenAjustable;   // en iPhone no funciona con la música
    $('dAjustes').showModal();
  };
  $('ajVibra').onchange = e => { ajustes.vibracion = e.target.checked; guardarAjustes(); if (e.target.checked) haptico(); };
  $('ajMusica').onchange = e => { ajustes.musica = e.target.checked; guardarAjustes(); Sonido.actualizar(); };
  $('ajEfectos').onchange = e => { ajustes.efectos = e.target.checked; guardarAjustes(); if (e.target.checked) Sonido.ya(); };
  $('selSemilla').onchange = e => { S.semillaElegida = e.target.value || null; pintarSemillas(); };
  $('btnBorrarSemilla').onclick = async () => {
    if (!(await confirmar('Se borra esta semilla guardada.', 'Borrar'))) return;
    Sem.borrar(S.semillaElegida); S.semillaElegida = null; pintarSemillas();
  };
  $('ajProbar').onclick = () => {                // un relincho y la fanfarria, con un mensaje claro si algo los impide
    const m = $('ajProbarMsg'); m.hidden = false;
    if (!ajustes.efectos) { m.textContent = 'Los efectos de sonido están desactivados: marca la casilla «Efectos de sonido».'; return; }
    if (Sonido.silencio) { m.textContent = 'El botón «Sonido» de la partida está en «no»: pulsa para activarlo.'; return; }
    Sonido.desbloquear(); Sonido.relincho(); setTimeout(() => Sonido.ganador(), 900);
    m.textContent = 'Si no oyes nada, mira el interruptor lateral de silencio y el volumen del iPhone.';
  };
  $('ajVol').oninput = e => { ajustes.volumen = e.target.value / 100; guardarAjustes(); Sonido.actualizar(); };
  $('ajVol').onchange = () => Sonido.clic();
  $('btnSonido').onclick = () => { $('btnSonido').textContent = 'Sonido: ' + (Sonido.alternarSilencio() ? 'no' : 'sí'); };
  // El primer toque desbloquea el audio (hace falta en iPhone) y todos los botones suenan.
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(ev => document.addEventListener(ev, () => { Sonido.desbloquear(); Musica.reintentar(); }, true));
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('button') && !e.target.closest('#deck')) Sonido.clic(); }, true);
  $('ajPantalla').onchange = e => {
    ajustes.pantalla = e.target.checked; guardarAjustes();
    if (!ajustes.pantalla) soltarPantalla(); else if (vista === 'juego') pedirPantalla();
  };
  $('ajPasosRapida').oninput = e => { ajustes.pasosRapida = +e.target.value; $('ajPasosRapidaV').textContent = e.target.value; guardarAjustes(); };
  $('ajIntro').onchange = e => { ajustes.intro = e.target.checked; guardarAjustes(); };
  $('ajVerIntro').onclick = () => { $('dAjustes').close(); setTimeout(() => window.Intro && window.Intro.mostrar(), 150); };
  $('ajQuedan').onchange = e => { ajustes.soloQuedan = e.target.checked; guardarAjustes(); };
  $('ajFichas').onclick = async () => {
    if (await confirmar('Todos los jugadores vuelven a 100 fichas.', 'Reiniciar')) {
      Fch.reiniciar(); pintarLista(); avisar('Fichas reiniciadas');
    }
  };
  $('credBtn').onclick = () => $('cred').showModal();
  /* Pulsar fuera de un menú (cualquier diálogo) lo cierra, igual que la cruz. Solo cuenta si el toque empieza Y acaba fuera del cuadro:
     arrastrar un deslizador y soltar fuera no lo cierra. En una confirmación equivale a cancelar. */
  document.querySelectorAll('dialog').forEach(d => {
    const fuera = e => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    let empezoFuera = false;
    d.addEventListener('pointerdown', e => { empezoFuera = e.target === d && fuera(e); });
    d.addEventListener('click', e => { if (empezoFuera && e.target === d && fuera(e)) d.close(); empezoFuera = false; });
  });
  // El logo de las dos herraduras también lleva al menú principal (con la misma confirmación si hay carrera).
  $('marca').setAttribute('role', 'button'); $('marca').tabIndex = 0; $('marca').setAttribute('aria-label', 'Ir al menú principal');
  $('marca').onclick = () => $('btnMenu').click();
  $('marca').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('btnMenu').click(); } };
  $('giroOk').onclick = ocultarGiro;
  if (mqVertical) { const hG = e => { if (!e.matches) ocultarGiro(); }; if (mqVertical.addEventListener) mqVertical.addEventListener('change', hG); else if (mqVertical.addListener) mqVertical.addListener(hG); }

  /* ---------- arranque ---------- */
  if (/^https?:$/.test(location.protocol)) {      // ajusta el reloj con la hora del servidor
    (async () => {
      try {
        const t0 = Date.now(), r = await fetch(location.href, { method: 'HEAD', cache: 'no-store' }), t1 = Date.now();
        const d = r.headers.get('Date'); if (d) offsetReloj = new Date(d).getTime() + 500 - (t0 + t1) / 2;
      } catch (e) { /* sin red: reloj del móvil */ }
    })();
  }
  Sonido.usar(ajustes);
  aplicarTema();
  abanico();
  ir('menu');
  const enlace = new URLSearchParams(location.search).get('sala');
  if (enlace) {
    // El código del enlace se usa una sola vez: se quita de la dirección para que al refrescar no vuelva a la sala.
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* nada */ }
    const sala = M.leerCodigo(enlace);
    if (sala) { entrarSala(sala); avisar('Entras en la sala ' + codigoLegible(sala)); }
    else avisar('El código del enlace no es válido.');
  }
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
  }

  // Solo para las pruebas automáticas.
  if (typeof window !== 'undefined') window.__carrera = { S, ajustes, estado: () => ({ fase, busy, auto, vista, carrera }) };
})();
