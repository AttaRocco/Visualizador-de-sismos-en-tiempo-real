// Globo terráqueo interactivo, dibujado en un canvas con D3.
// Desde script.js se usan tres funciones:
//   dibujarSismos(sismos)   -> recibe el array "features" del USGS
//   enfocarSismo(id)        -> gira el globo hasta un sismo y muestra su información
//   nivelDeProfundidad(km)  -> devuelve "superficial", "intermedio" o "profundo"

(() => {
  const canvas = document.querySelector("#globo");
  const ctx = canvas.getContext("2d");
  const panel = document.querySelector(".panel");
  const etiqueta = document.querySelector("#etiqueta");
  const informacion = document.querySelector("#informacion");
  const botonGiro = document.querySelector("#girar");
  const estilos = getComputedStyle(document.documentElement);

  const RADIANES = Math.PI / 180;
  const INICIO = { centro: [-58, -12], zoom: 1 };
  const ZOOM_MAXIMO = 7;
  const pocoMovimiento = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const proyeccion = d3.geoOrthographic().clipAngle(90).precision(0.5);
  const trazo = d3.geoPath(proyeccion, ctx);
  const cuadricula = d3.geoGraticule10();

  // ---------- Estado ----------
  let ancho, alto, centroX, centroY, radioBase;
  let centro = [...INICIO.centro]; // longitud y latitud que quedan al frente
  let zoom = INICIO.zoom;
  let velocidad = [0, 0];
  let girando = !pocoMovimiento;
  let viaje = null;
  let paises = [];
  let paisActivo = null;
  let sismos = [];
  let elegido = null;
  let cursor = null;
  let hayCambios = true;

  const radio = () => radioBase * zoom;
  const limitar = (valor, min, max) => Math.min(max, Math.max(min, valor));

  // ---------- Tamaño ----------
  function medir() {
    const densidad = Math.min(devicePixelRatio || 1, 2);
    ancho = canvas.clientWidth;
    alto = canvas.clientHeight;
    canvas.width = ancho * densidad;
    canvas.height = alto * densidad;
    ctx.setTransform(densidad, 0, 0, densidad, 0, 0);

    // En pantallas grandes el globo se centra en el espacio que deja el panel
    const tapado = matchMedia("(min-width: 821px)").matches ? panel.offsetWidth : 0;
    centroX = tapado + (ancho - tapado) / 2;
    centroY = alto / 2;
    radioBase = Math.min(ancho - tapado, alto) * 0.42;
    hayCambios = true;
  }

  // ---------- Geometría ----------
  function aVector([longitud, latitud]) {
    const l = longitud * RADIANES;
    const f = latitud * RADIANES;
    return [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
  }

  // Gira un punto según la vista: x a la derecha, y hacia arriba, z hacia quien mira
  function crearRotacion() {
    const l = centro[0] * RADIANES;
    const f = centro[1] * RADIANES;
    const [cl, sl, cf, sf] = [Math.cos(l), Math.sin(l), Math.cos(f), Math.sin(f)];
    return ([x, y, z]) => {
      const frente = x * cl + y * sl;
      return [y * cl - x * sl, z * cf - frente * sf, frente * cf + z * sf];
    };
  }

  // ---------- Estrellas: fijas en el cielo, se mueven al orbitar ----------
  const estrellas = Array.from({ length: 2400 }, (_, i) => {
    const longitud = Math.random() * 360;
    // La mitad se junta en una franja inclinada, como la Vía Láctea
    const enFranja = i % 2 === 0;
    const latitud = enFranja
      ? 35 * Math.sin(longitud * RADIANES) + d3.randomNormal(0, 9)()
      : Math.asin(Math.random() * 2 - 1) / RADIANES;
    return {
      vector: aVector([longitud, latitud]),
      lado: Math.random() < 0.08 ? 2.6 : 0.9 + Math.random() * 0.9,
      color: Math.random() < 0.08 ? "#ffb27a" : "#ffffff",
      brillo: 0.4 + Math.random() * 0.6,
    };
  });

  function dibujarEspacio(rotar) {
    ctx.fillStyle = "#050506";
    ctx.fillRect(0, 0, ancho, alto);
    const escala = Math.hypot(ancho, alto) * 0.72;
    for (const estrella of estrellas) {
      const [x, y, z] = rotar(estrella.vector);
      if (z > 0) continue; // solo se ven las que están detrás de la Tierra
      ctx.globalAlpha = estrella.brillo;
      ctx.fillStyle = estrella.color;
      ctx.fillRect(centroX + x * escala, centroY - y * escala, estrella.lado, estrella.lado);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Tierra ----------
  function circulo(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function dibujarTierra() {
    const r = radio();

    // Atmósfera
    const halo = ctx.createRadialGradient(centroX, centroY, r * 0.97, centroX, centroY, r * 1.16);
    halo.addColorStop(0, "rgb(190 212 255 / .42)");
    halo.addColorStop(0.35, "rgb(150 180 255 / .12)");
    halo.addColorStop(1, "rgb(150 180 255 / 0)");
    ctx.fillStyle = halo;
    circulo(centroX, centroY, r * 1.16);
    ctx.fill();

    // Océano
    ctx.fillStyle = "#11141b";
    circulo(centroX, centroY, r);
    ctx.fill();

    ctx.beginPath();
    trazo(cuadricula);
    ctx.strokeStyle = "rgb(255 255 255 / .06)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Países
    ctx.beginPath();
    for (const pais of paises) trazo(pais);
    ctx.fillStyle = "#4b515f";
    ctx.fill();
    ctx.strokeStyle = "#11141b";
    ctx.lineWidth = 0.8;
    ctx.stroke();

    if (paisActivo) {
      ctx.beginPath();
      trazo(paisActivo);
      ctx.fillStyle = "#8f97a8";
      ctx.fill();
    }

    // Luz desde arriba a la izquierda y sombra del otro lado
    const luz = ctx.createRadialGradient(centroX - r * 0.45, centroY - r * 0.5, r * 0.1, centroX - r * 0.1, centroY - r * 0.1, r * 1.12);
    luz.addColorStop(0, "rgb(190 210 255 / .16)");
    luz.addColorStop(0.45, "rgb(20 30 60 / 0)");
    luz.addColorStop(1, "rgb(0 0 0 / .55)");
    ctx.fillStyle = luz;
    circulo(centroX, centroY, r);
    ctx.fill();
  }

  // ---------- Sismos ----------
  function dibujarCirculos(rotar, ahora) {
    const r = radio();
    for (const sismo of sismos) {
      const [x, y, z] = rotar(sismo.vector);
      sismo.visible = z > 0.02;
      if (!sismo.visible) continue;

      sismo.x = centroX + x * r;
      sismo.y = centroY - y * r;
      sismo.radio = Math.max(3.5, 1.68 ** sismo.magnitud * 0.0042 * radioBase * Math.sqrt(zoom) * 0.55);

      // Cerca del borde el círculo se aplasta, porque está apoyado en la esfera
      const angulo = Math.atan2(-y, x);
      const elipse = (tamano) => {
        ctx.beginPath();
        ctx.ellipse(sismo.x, sismo.y, tamano * Math.max(z, 0.12), tamano, angulo, 0, Math.PI * 2);
      };

      ctx.fillStyle = ctx.strokeStyle = sismo.color;
      elipse(sismo.radio);
      ctx.globalAlpha = sismo === elegido ? 0.9 : 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = sismo === elegido ? 3 : 1.5;
      ctx.stroke();

      // Onda expansiva en los sismos de la última hora
      if (sismo.nuevo && !pocoMovimiento) {
        const avance = (ahora % 1800) / 1800;
        elipse(sismo.radio + avance * 26);
        ctx.globalAlpha = 1 - avance;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  function ubicarInformacion() {
    const visible = Boolean(elegido?.visible);
    informacion.hidden = !visible;
    if (visible) informacion.style.transform = `translate(${elegido.x}px, ${elegido.y - elegido.radio - 12}px) translate(-50%, -100%)`;
  }

  // ---------- Animación ----------
  let anterior = performance.now();

  function cuadro(ahora) {
    const segundos = Math.min((ahora - anterior) / 1000, 0.05);
    anterior = ahora;

    if (viaje) {
      const t = Math.min((ahora - viaje.comienzo) / viaje.duracion, 1);
      const suave = d3.easeCubicInOut(t);
      centro = viaje.camino(suave);
      zoom = viaje.desde + (viaje.hasta - viaje.desde) * suave;
      if (t === 1) viaje = null;
      hayCambios = true;
    } else if (!punteros.size) {
      if (Math.hypot(...velocidad) > 0.5) {
        // Inercia al soltar
        mover(velocidad[0] * segundos, velocidad[1] * segundos);
        velocidad = velocidad.map((v) => v * 0.05 ** segundos);
      } else if (girando && !elegido && !paisActivo) {
        mover(4 * segundos, 0);
      }
    }

    if (sismos.some((sismo) => sismo.nuevo) && !pocoMovimiento) hayCambios = true;

    if (hayCambios) {
      hayCambios = false;
      proyeccion.rotate([-centro[0], -centro[1]]).scale(radio()).translate([centroX, centroY]);
      const rotar = crearRotacion();
      dibujarEspacio(rotar);
      dibujarTierra();
      dibujarCirculos(rotar, ahora);
      ubicarInformacion();
    }
    if (cursor?.pendiente) senalar();
    requestAnimationFrame(cuadro);
  }

  function mover(grados, gradosVerticales) {
    centro = [((centro[0] + grados + 540) % 360) - 180, limitar(centro[1] + gradosVerticales, -85, 85)];
    hayCambios = true;
  }

  function viajar(destino, zoomFinal) {
    velocidad = [0, 0];
    viaje = {
      camino: d3.geoInterpolate(centro, destino),
      desde: zoom,
      hasta: zoomFinal,
      comienzo: performance.now(),
      duracion: pocoMovimiento ? 1 : 1100,
    };
  }

  function acercar(factor) {
    viaje = null;
    zoom = limitar(zoom * factor, 0.7, ZOOM_MAXIMO);
    hayCambios = true;
  }

  // ---------- Mouse y pantalla táctil ----------
  const punteros = new Map();
  let recorrido = 0;
  let separacion = 0;
  let ultimoMovimiento = 0;

  const posicion = (evento) => {
    const caja = canvas.getBoundingClientRect();
    return [evento.clientX - caja.left, evento.clientY - caja.top];
  };
  const distanciaEntreDedos = () => {
    const [a, b] = [...punteros.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };

  canvas.addEventListener("pointerdown", (evento) => {
    canvas.setPointerCapture(evento.pointerId);
    punteros.set(evento.pointerId, posicion(evento));
    if (punteros.size === 1) recorrido = 0;
    if (punteros.size === 2) separacion = distanciaEntreDedos();
    velocidad = [0, 0];
    viaje = null;
    canvas.classList.add("arrastrando");
  });

  canvas.addEventListener("pointermove", (evento) => {
    const actual = posicion(evento);
    const previa = punteros.get(evento.pointerId);

    if (!previa) {
      cursor = { x: actual[0], y: actual[1], pendiente: true };
      return;
    }
    punteros.set(evento.pointerId, actual);

    if (punteros.size === 2) {
      const nueva = distanciaEntreDedos();
      acercar(nueva / separacion);
      separacion = nueva;
      recorrido = 99;
      return;
    }

    const dx = actual[0] - previa[0];
    const dy = actual[1] - previa[1];
    recorrido += Math.hypot(dx, dy);
    if (recorrido < 4) return;

    const gradosPorPixel = 1 / RADIANES / radio();
    const ahora = performance.now();
    const pausa = Math.max((ahora - ultimoMovimiento) / 1000, 0.008);
    ultimoMovimiento = ahora;
    velocidad = [limitar((-dx * gradosPorPixel) / pausa, -160, 160), limitar((dy * gradosPorPixel) / pausa, -160, 160)];
    mover(-dx * gradosPorPixel, dy * gradosPorPixel);
    quitarEtiqueta();
  });

  function soltar(evento) {
    if (!punteros.delete(evento.pointerId)) return;
    if (punteros.size) return;
    canvas.classList.remove("arrastrando");
    if (performance.now() - ultimoMovimiento > 80 || pocoMovimiento) velocidad = [0, 0];
    if (recorrido < 4 && evento.type === "pointerup") elegirEn(posicion(evento));
  }
  canvas.addEventListener("pointerup", soltar);
  canvas.addEventListener("pointercancel", soltar);
  canvas.addEventListener("pointerleave", () => {
    cursor = null;
    quitarEtiqueta();
  });

  canvas.addEventListener("wheel", (evento) => {
    evento.preventDefault();
    acercar(Math.exp(-evento.deltaY * 0.0012));
  }, { passive: false });

  canvas.addEventListener("keydown", (evento) => {
    const paso = 12 / zoom;
    const acciones = {
      ArrowLeft: () => mover(-paso, 0),
      ArrowRight: () => mover(paso, 0),
      ArrowUp: () => mover(0, paso),
      ArrowDown: () => mover(0, -paso),
      "+": () => acercar(1.3),
      "-": () => acercar(1 / 1.3),
      Escape: () => cerrarInformacion(),
    };
    if (!acciones[evento.key]) return;
    evento.preventDefault();
    acciones[evento.key]();
  });

  // ---------- Qué hay debajo del cursor ----------
  function sismoEn([x, y]) {
    // El último dibujado queda arriba, por eso se busca desde el final
    return sismos.findLast((s) => s.visible && Math.hypot(s.x - x, s.y - y) < Math.max(s.radio, 9));
  }

  function paisEn([x, y]) {
    if (Math.hypot(x - centroX, y - centroY) > radio()) return null;
    const punto = proyeccion.invert([x, y]);
    if (!punto || punto.some(Number.isNaN)) return null;
    return paises.find(({ limites: [[oeste, sur], [este, norte]], ...pais }) => {
      if (punto[1] < sur || punto[1] > norte) return false;
      const dentro = oeste <= este ? punto[0] >= oeste && punto[0] <= este : punto[0] >= oeste || punto[0] <= este;
      return dentro && d3.geoContains(pais, punto);
    }) ?? null;
  }

  function senalar() {
    cursor.pendiente = false;
    const punto = [cursor.x, cursor.y];
    const sismo = sismoEn(punto);
    const pais = sismo ? null : paisEn(punto);
    const texto = sismo ? `${sismo.magnitud.toFixed(1)} · ${sismo.lugar}` : pais?.properties.nombre;

    if (pais !== paisActivo) {
      paisActivo = pais;
      hayCambios = true;
    }
    canvas.classList.toggle("tocable", Boolean(texto));
    etiqueta.hidden = !texto;
    etiqueta.textContent = texto ?? "";
    etiqueta.style.transform = `translate(${cursor.x + 14}px, ${cursor.y + 16}px)`;
  }

  function quitarEtiqueta() {
    etiqueta.hidden = true;
    if (paisActivo) hayCambios = true;
    paisActivo = null;
  }

  function elegirEn(punto) {
    const sismo = sismoEn(punto);
    if (sismo) return mostrarInformacion(sismo);

    const pais = paisEn(punto);
    cerrarInformacion();
    if (!pais) return;
    const [[oeste, sur], [este, norte]] = pais.limites;
    const tamano = Math.max((este - oeste + 360) % 360, norte - sur, 4);
    viajar(d3.geoCentroid(pais), limitar(75 / tamano, 1, 5));
  }

  // ---------- Información de un sismo ----------
  function mostrarInformacion(sismo) {
    elegido = sismo;
    const [titulo, lugar, detalle] = informacion.children;
    titulo.textContent = sismo.magnitud.toFixed(1);
    lugar.textContent = sismo.lugar;
    detalle.textContent = `${new Date(sismo.hora).toLocaleString("es-PY", { dateStyle: "short", timeStyle: "short" })} · ${Math.round(sismo.km)} km de profundidad`;
    hayCambios = true;
  }

  function cerrarInformacion() {
    elegido = null;
    hayCambios = true;
  }

  // ---------- Botones ----------
  function actualizarBotonGiro() {
    botonGiro.textContent = girando ? "Pausar giro" : "Girar solo";
  }
  botonGiro.addEventListener("click", () => {
    girando = !girando;
    actualizarBotonGiro();
  });
  document.querySelector("#acercar").addEventListener("click", () => acercar(1.4));
  document.querySelector("#alejar").addEventListener("click", () => acercar(1 / 1.4));
  document.querySelector("#reiniciar").addEventListener("click", () => {
    cerrarInformacion();
    viajar(INICIO.centro, INICIO.zoom);
  });

  // ---------- Funciones para script.js ----------
  window.nivelDeProfundidad = (km) => {
    if (km < 70) return "superficial";
    if (km <= 300) return "intermedio";
    return "profundo";
  };

  window.dibujarSismos = (datos) => {
    const idElegido = elegido?.id;
    sismos = datos
      .filter((dato) => dato.properties.mag !== null)
      .map((dato) => {
        const { mag, place, time } = dato.properties;
        // El USGS da [longitud, latitud, profundidad]
        const [longitud, latitud, km] = dato.geometry.coordinates;
        return {
          id: dato.id,
          magnitud: mag,
          lugar: place ?? "Lugar sin nombre",
          hora: time,
          km,
          punto: [longitud, latitud],
          vector: aVector([longitud, latitud]),
          color: estilos.getPropertyValue(`--${nivelDeProfundidad(km)}`).trim(),
          nuevo: Date.now() - time < 60 * 60 * 1000,
        };
      })
      // Primero los más fuertes, para que los chicos queden encima
      .sort((a, b) => b.magnitud - a.magnitud);
    elegido = sismos.find((sismo) => sismo.id === idElegido) ?? null;
    hayCambios = true;
  };

  window.enfocarSismo = (id) => {
    const sismo = sismos.find((candidato) => candidato.id === id);
    if (!sismo) return;
    mostrarInformacion(sismo);
    viajar(sismo.punto, Math.max(zoom, 2.2));
  };

  // ---------- Arranque ----------
  async function cargarPaises() {
    try {
      const respuesta = await fetch("paises.json");
      if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
      const datos = await respuesta.json();
      paises = datos.features.map((pais) => ({ ...pais, limites: d3.geoBounds(pais) }));
      hayCambios = true;
    } catch (error) {
      console.error("No se pudieron cargar los países:", error);
    }
  }

  new ResizeObserver(medir).observe(canvas);
  medir();
  actualizarBotonGiro();
  cargarPaises();
  requestAnimationFrame(cuadro);
})();
