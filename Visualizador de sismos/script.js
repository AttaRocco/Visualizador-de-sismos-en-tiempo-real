// Trae los sismos del USGS y los muestra en el panel y en el globo.
// dibujarSismos, enfocarSismo y nivelDeProfundidad están en globo.js

const BASE = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/";
const CADA_CINCO_MINUTOS = 5 * 60 * 1000;

const estado = document.querySelector("#estado");
const filtros = document.querySelector("#filtros");
const lista = document.querySelector("#lista");
const plantilla = document.querySelector("#plantilla-sismo");

let ultimoPedido = 0;

// ---------- Datos ----------
async function cargarSismos() {
  // Si se cambia de filtro rápido, solo vale la respuesta del último pedido
  const pedido = ++ultimoPedido;
  mostrarEstado("Cargando datos…");

  try {
    // Los filtros forman el nombre del archivo: 2.5 + day = 2.5_day.geojson
    const { magnitud, periodo } = Object.fromEntries(new FormData(filtros));
    const respuesta = await fetch(`${BASE}${magnitud}_${periodo}.geojson`);
    if (!respuesta.ok) throw new Error(`El USGS respondió con el error ${respuesta.status}`);

    const datos = await respuesta.json();
    if (pedido !== ultimoPedido) return;

    const sismos = datos.features.filter((sismo) => sismo.properties.mag !== null);
    for (const sismo of sismos) {
      sismo.properties.place = traducirLugar(sismo.properties.place);
    }
    sismos.sort((a, b) => b.properties.time - a.properties.time); // del más nuevo al más viejo

    dibujarSismos(sismos);
    mostrarResumen(sismos);
    mostrarLista(sismos);
    mostrarEstado(`Actualizado a las ${new Date().toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", hour12: false })}`);
  } catch (error) {
    if (pedido !== ultimoPedido) return;
    console.error(error);
    mostrarEstado("No se pudieron cargar los datos. Se vuelve a intentar en unos minutos.", true);
  }
}

// ---------- Textos ----------
// "10 km SSW of Tacna, Peru" -> "A 10 km al SSO de Tacna, Peru"
function traducirLugar(lugar) {
  if (!lugar) return "Lugar sin nombre";
  const partes = lugar.match(/^(\d+) km ([NSEW]+) of (.+)$/);
  if (!partes) return lugar;
  const [, km, direccion, sitio] = partes;
  return `A ${km} km al ${direccion.replaceAll("W", "O")} de ${sitio}`;
}

const relativo = new Intl.RelativeTimeFormat("es", { style: "short" });

function haceCuanto(hora) {
  const minutos = Math.round((Date.now() - hora) / 60000);
  if (minutos < 1) return "recién";
  if (minutos < 60) return relativo.format(-minutos, "minute");
  if (minutos < 60 * 24) return relativo.format(-Math.round(minutos / 60), "hour");
  return relativo.format(-Math.round(minutos / 60 / 24), "day");
}

function describir(sismo) {
  const km = Math.round(sismo.geometry.coordinates[2]);
  return `${haceCuanto(sismo.properties.time)} · ${km} km de profundidad`;
}

// ---------- Panel ----------
function mostrarEstado(texto, esError = false) {
  estado.textContent = texto;
  estado.classList.toggle("error", esError);
}

function escribir(selector, texto) {
  document.querySelector(selector).textContent = texto;
}

function mostrarResumen(sismos) {
  escribir("#total", sismos.length.toLocaleString("es-PY"));

  if (sismos.length === 0) {
    escribir("#reciente", "–");
    escribir("#fuerte-magnitud", "–");
    escribir("#fuerte-lugar", "Sin sismos en este período");
    escribir("#fuerte-detalle", "");
    return;
  }

  // Recorre el array y se queda siempre con el de mayor magnitud
  const fuerte = sismos.reduce((mayor, sismo) =>
    sismo.properties.mag > mayor.properties.mag ? sismo : mayor
  );

  escribir("#reciente", haceCuanto(sismos[0].properties.time));
  escribir("#fuerte-magnitud", fuerte.properties.mag.toFixed(1));
  escribir("#fuerte-lugar", fuerte.properties.place);
  escribir("#fuerte-detalle", describir(fuerte));
}

function mostrarLista(sismos) {
  const elementos = sismos.map((sismo) => {
    const copia = plantilla.content.cloneNode(true);
    const boton = copia.querySelector(".sismo");

    boton.classList.add(nivelDeProfundidad(sismo.geometry.coordinates[2]));
    boton.dataset.id = sismo.id;
    copia.querySelector(".magnitud").textContent = sismo.properties.mag.toFixed(1);
    copia.querySelector(".lugar").textContent = sismo.properties.place;
    copia.querySelector(".detalle").textContent = describir(sismo);
    return copia;
  });
  lista.replaceChildren(...elementos);
}

// ---------- Eventos ----------
filtros.addEventListener("change", () => {
  lista.scrollTop = 0;
  cargarSismos();
});

// Un solo evento para toda la lista, en lugar de uno por sismo
lista.addEventListener("click", (evento) => {
  const boton = evento.target.closest(".sismo");
  if (!boton) return;
  enfocarSismo(boton.dataset.id);
  // En el celular el globo está arriba: sube para que se vea
  document.querySelector(".espacio").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

// ---------- Arranque ----------
cargarSismos();
setInterval(cargarSismos, CADA_CINCO_MINUTOS);