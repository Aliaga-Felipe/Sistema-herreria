import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useMotionValue, useTransform } from 'framer-motion'
import { precioPublico } from '../api.js'

// ---------------------------------------------------------------------
// CARRUSEL DE PRODUCTOS DESTACADOS
//
// Se ven tres productos a la vez: el anterior a la izquierda, el actual
// al centro y el siguiente a la derecha. Todos los paneles tienen la
// misma proporción que las fotos de producto (4:5, ver #81) y la foto se
// muestra entera, sin recortar. El del centro es el que se nombra debajo,
// en ".csq-info". Antes el principal era apaisado y la foto se recortaba
// con "object-fit: cover" (ver #78, #80 y #81).
//
// - En computadora el actual se ve más grande y los de los costados un
//   poco más chicos y atenuados, para que quede claro cuál es el
//   seleccionado.
// - En celular el actual va al centro y los otros dos asoman a los
//   costados (tres fotos enteras en fila quedarían muy chicas).
// - Se pasa de producto haciendo clic (o tocando) el de un costado, con
//   las flechas de arriba, con las flechas del teclado o con los puntos
//   indicadores de abajo. Con el dedo también se desliza; con el mouse
//   no se arrastra.
//
// Cada producto se dibuja una sola vez, posicionado según su distancia
// al actual (-1 anterior, 0 actual, 1 siguiente; los demás quedan
// ocultos fuera de la vista). Al avanzar solo cambia esa distancia y la
// posición se anima con una transición CSS.
//
// No usa Tailwind/shadcn/TypeScript (este proyecto no los usa). Los
// estilos viven en public.css (clases "csq-*") y usan la misma paleta y
// variables que el resto de la web pública.
//
// Recibe los productos ya cargados por quien lo use (misma fuente que el
// resto de "Productos destacados": no arma ni duplica ninguna lista
// propia), y reutiliza los mismos datos, enlaces y formato de precio que
// ya usan ProductCard/Catalogo en el resto del sitio.
// ---------------------------------------------------------------------

const numero = valor => (typeof valor === 'number' ? `${valor}px` : valor)
const clases = (...partes) => partes.filter(Boolean).join(' ')

// Ancho del contenedor (no de la ventana) por debajo del cual el carrusel
// usa el formato de celular.
const ANCHO_MOVIL = 640
// Parte del ancho del carrusel que ocupa el producto actual en celular
// (lo que sobra es lo que asoma de los costados).
const FRACCION_MOVIL = 0.68
// Tamaño de los productos de los costados respecto del actual.
const ESCALA_COSTADO_MOVIL = 0.9
const ESCALA_COSTADO_ESCRITORIO = 0.8
// Separación entre paneles en celular (más chica que la de computadora
// para que los costados asomen lo suficiente).
const SEPARACION_MOVIL = 12
// Distancia mínima (px) de un deslizamiento para pasar de producto.
const UMBRAL_DESLIZAR = 50
// Movimiento a partir del cual un toque deja de contar como "tocar" y
// pasa a ser un arrastre (evita cambiar de producto con un toque torcido).
const HOLGURA_ARRASTRE = 8

// Mide el ancho del propio carrusel con ResizeObserver: el formato
// depende del espacio que le deja la página, no del ancho de la ventana.
function useAnchoContenedor(ref, activo) {
  const [ancho, setAncho] = useState(null)
  useLayoutEffect(() => {
    if (!activo) return
    const nodo = ref.current
    if (!nodo) return
    setAncho(nodo.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observador = new ResizeObserver(entradas => {
      const entrada = entradas[entradas.length - 1]
      if (entrada) setAncho(entrada.contentRect.width)
    })
    observador.observe(nodo)
    return () => observador.disconnect()
  }, [ref, activo])
  return ancho
}

// Respeta "reducir movimiento" del sistema operativo, igual que el resto
// de las animaciones de la web pública.
function usePrefiereMenosMovimiento() {
  const [prefiere, setPrefiere] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const consulta = window.matchMedia('(prefers-reduced-motion: reduce)')
    setPrefiere(consulta.matches)
    const cambiar = event => setPrefiere(event.matches)
    consulta.addEventListener('change', cambiar)
    return () => consulta.removeEventListener('change', cambiar)
  }, [])
  return prefiere
}

// Distancia de "indice" a "actual" en una lista circular de "total"
// productos, en el rango (-total/2, total/2]: con 3 o más productos, el
// anterior queda en -1 y el siguiente en 1.
function distanciaCircular(indice, actual, total) {
  let d = (((indice - actual) % total) + total) % total
  if (d > total / 2) d -= total
  return d
}

export default function CarruselSqueeze({
  productos,
  moneda = 'ARS',
  indiceInicial = 0,
  // Progreso 0→1 de scroll para la entrada de los paneles (la misma idea
  // que arma el título letra por letra en DestacadosAnimados.jsx: cada
  // panel entra desde el costado que le toca y converge al centro). Si no
  // se pasa, los paneles aparecen directamente en su lugar.
  progresoEntrada,
  // Alto máximo del producto actual en computadora (para no llenar toda
  // la pantalla en un monitor ancho).
  alturaMaxima = 'min(560px, 70vh)',
  // Proporción (ancho / alto) de los paneles: la de las fotos de producto.
  relacionImagen = 4 / 5,
  separacion = 24,
  radio = 4,
  duracion = 700,
  autoplay = false,
  intervalo = 6000,
  controles = true,
  etiqueta = 'Productos destacados',
  className,
  style,
}) {
  const total = productos.length
  const envolver = i => ((i % total) + total) % total

  const raiz = useRef(null)
  const anchoContenedor = useAnchoContenedor(raiz, total > 0)
  const movil = anchoContenedor !== null && anchoContenedor < ANCHO_MOVIL
  // Hasta medir el contenedor no se sabe si es celular o computadora: las
  // posiciones se aplican sin animación hasta entonces, para que no se
  // vean moverse al cargar la página.
  const [medido, setMedido] = useState(false)
  useEffect(() => {
    if (anchoContenedor === null || medido) return
    const id = requestAnimationFrame(() => setMedido(true))
    return () => cancelAnimationFrame(id)
  }, [anchoContenedor, medido])
  const reducido = usePrefiereMenosMovimiento()
  const ms = reducido ? 0 : duracion

  // Controles, puntos e info: aparecen con un simple fade sobre la
  // segunda mitad del mismo progreso de entrada que usan los paneles.
  const entradaInterna = useMotionValue(1)
  const fuenteEntrada = progresoEntrada ?? entradaInterna
  const opacidadAuxiliar = useTransform(fuenteEntrada, [0.5, 1], [0, 1])

  const ids = useId()

  // "anterior" es el producto que estaba al centro antes del último
  // cambio: sirve para saber qué paneles se mueven un solo lugar (esos se
  // animan) y cuáles saltan de un costado al otro por fuera de la vista
  // (esos se reubican sin animación).
  const inicial = total ? envolver(indiceInicial) : 0
  const [estado, setEstado] = useState({ actual: inicial, anterior: inicial })
  const actual = total ? Math.min(estado.actual, total - 1) : 0
  const anterior = total ? Math.min(estado.anterior, total - 1) : 0

  const [pausado, setPausado] = useState(false)
  // Desplazamiento (px) que sigue al dedo mientras se desliza.
  const [arrastre, setArrastre] = useState(0)
  const [arrastrando, setArrastrando] = useState(false)
  const gesto = useRef(null)
  const evitarClick = useRef(false)

  const avanzar = useCallback(
    by => {
      if (total < 2 || by === 0) return
      setEstado(e => ({ actual: (((e.actual + by) % total) + total) % total, anterior: e.actual }))
      setArrastre(0)
    },
    [total]
  )

  // Autoplay opcional (apagado por defecto: esta sección ya tiene su
  // propia animación de entrada, no hace falta que además gire sola).
  useEffect(() => {
    if (!autoplay || pausado || reducido || total < 2) return
    const id = window.setTimeout(() => avanzar(1), intervalo)
    return () => clearTimeout(id)
  }, [autoplay, pausado, reducido, total, actual, intervalo, avanzar])

  const alPresionarTecla = event => {
    const movimientos = { ArrowRight: 1, ArrowLeft: -1 }
    const by = movimientos[event.key]
    if (by === undefined) return
    event.preventDefault()
    avanzar(by)
    // El foco pasa al nuevo producto del centro para poder seguir con las
    // flechas del teclado.
    window.setTimeout(() => {
      raiz.current?.querySelector('.csq-panel[aria-selected="true"]')?.focus({ preventScroll: true })
    }, 0)
  }

  // Deslizar con el dedo: eventos de puntero sobre ".csq-tira". Solo con
  // toque (o lápiz): con el mouse el carrusel no se arrastra, se avanza
  // haciendo clic en un producto de los costados. La tira sigue al dedo
  // y, al soltar, un recorrido horizontal de más de UMBRAL_DESLIZAR px
  // pasa al producto siguiente o al anterior; si no, vuelve a su lugar.
  // "touch-action: pan-y" (en public.css) deja que el navegador siga
  // manejando el scroll vertical de la página.
  const alBajarPuntero = event => {
    if (event.pointerType === 'mouse' || total < 2) return
    gesto.current = { id: event.pointerId, x: event.clientX, y: event.clientY, arrastrando: false }
  }

  const alMoverPuntero = event => {
    const g = gesto.current
    if (!g || g.id !== event.pointerId) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    if (!g.arrastrando) {
      if (Math.abs(dx) < HOLGURA_ARRASTRE || Math.abs(dx) < Math.abs(dy)) return
      g.arrastrando = true
      setArrastrando(true)
      // Recién acá se captura el puntero: un toque simple sigue llegando
      // como click al panel tocado.
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    setArrastre(reducido ? 0 : dx)
  }

  const alSoltarPuntero = event => {
    const g = gesto.current
    if (!g || g.id !== event.pointerId) return
    gesto.current = null
    if (!g.arrastrando) return
    setArrastrando(false)
    evitarClick.current = true
    window.setTimeout(() => { evitarClick.current = false }, 0)
    const dx = event.clientX - g.x
    if (event.type !== 'pointercancel' && Math.abs(dx) > UMBRAL_DESLIZAR) avanzar(dx < 0 ? 1 : -1)
    else setArrastre(0)
  }

  // Ir directo a un producto (puntos indicadores).
  const irA = indice => avanzar(indice - actual)

  if (!total) return null

  // Medidas (en unidades del contenedor, "cqi"):
  // - --csq-panel: ancho del producto actual. En celular, una fracción
  //   fija del ancho. En computadora, lo que entra para que se vean los
  //   tres (actual + dos costados escalados + separaciones), sin pasar del
  //   alto máximo.
  // - --csq-alto: alto del actual (y de la ventana), según la proporción.
  // - --csq-paso: distancia entre el centro del actual y el de cada
  //   costado.
  const escala = movil ? ESCALA_COSTADO_MOVIL : ESCALA_COSTADO_ESCRITORIO
  const gap = movil ? Math.min(separacion, SEPARACION_MOVIL) : separacion
  const anchoPanel = total === 1
    ? (movil ? `${FRACCION_MOVIL * 100}cqi` : `min(60cqi, calc(${numero(alturaMaxima)} * var(--csq-relacion)))`)
    : movil
      ? `${FRACCION_MOVIL * 100}cqi`
      : `min(calc((100cqi - 2 * var(--csq-gap)) / ${1 + 2 * escala}), calc(${numero(alturaMaxima)} * var(--csq-relacion)))`
  const variables = {
    '--csq-relacion': relacionImagen,
    '--csq-gap': numero(gap),
    '--csq-panel': anchoPanel,
    '--csq-alto': 'calc(var(--csq-panel) / var(--csq-relacion))',
    '--csq-paso': `calc(var(--csq-panel) * ${(1 + escala) / 2} + var(--csq-gap))`,
    '--csq-escala': escala,
    '--csq-radio': numero(radio),
    '--csq-ms': `${ms}ms`,
    '--csq-ease': 'cubic-bezier(0.16, 1, 0.3, 1)',
  }

  const transicionTira = arrastrando ? 'none' : 'transform var(--csq-ms) var(--csq-ease)'

  // "raiz" ocupa todo el ancho disponible y es lo que se mide; el carrusel
  // (".csq") va adentro.
  return (
    <div ref={raiz} className="csq-raiz">
      <div
        className={clases('csq', movil && 'csq-movil', className)}
        style={{ containerType: 'inline-size', ...variables, ...style }}
        onMouseEnter={() => setPausado(true)}
        onMouseLeave={() => setPausado(false)}
        onFocusCapture={() => setPausado(true)}
        onBlurCapture={() => setPausado(false)}
      >
        {controles && total > 1 && (
          <motion.div className="csq-controles" style={{ opacity: reducido ? 1 : opacidadAuxiliar }}>
            <FlechaCarrusel atras etiqueta="Producto anterior" onClick={() => avanzar(-1)} />
            <FlechaCarrusel etiqueta="Producto siguiente" onClick={() => avanzar(1)} />
          </motion.div>
        )}

        <div className="csq-ventana" style={{ height: 'var(--csq-alto)' }}>
          <div
            role="tablist"
            aria-label={etiqueta}
            aria-orientation="horizontal"
            onKeyDown={alPresionarTecla}
            onPointerDown={alBajarPuntero}
            onPointerMove={alMoverPuntero}
            onPointerUp={alSoltarPuntero}
            onPointerCancel={alSoltarPuntero}
            onClickCapture={event => {
              // Un deslizamiento no debe contar además como toque en un panel.
              if (!evitarClick.current) return
              event.preventDefault()
              event.stopPropagation()
            }}
            className="csq-tira"
            style={{ transform: `translateX(${arrastre}px)`, transition: transicionTira }}
          >
            {productos.map((producto, indice) => {
              const d = distanciaCircular(indice, actual, total)
              const dAntes = distanciaCircular(indice, anterior, total)
              // Se anima solo si se movió un lugar y estaba o queda a la
              // vista; el que da la vuelta por fuera se reubica sin animar.
              const anima = medido && Math.abs(d - dAntes) <= 1
              return (
                <PanelCarrusel
                  key={producto.id ?? indice}
                  ids={ids}
                  producto={producto}
                  distancia={d}
                  progresoEntrada={fuenteEntrada}
                  reducido={reducido}
                  onClick={() => Math.abs(d) === 1 && avanzar(d)}
                  anima={anima}
                />
              )
            })}
          </div>
        </div>

        {total > 1 && (
          <motion.div className="csq-puntos" style={{ opacity: reducido ? 1 : opacidadAuxiliar }}>
            {productos.map((producto, i) => (
              <button
                key={producto.id ?? i}
                type="button"
                className="csq-punto"
                aria-label={`Ir al producto ${i + 1}`}
                aria-current={i === actual ? 'true' : undefined}
                onClick={() => irA(i)}
              />
            ))}
          </motion.div>
        )}

        <motion.div id={`${ids}-panel`} role="tabpanel" aria-live="polite" className="csq-info" style={{ opacity: reducido ? 1 : opacidadAuxiliar }}>
          {productos.map((producto, i) => {
            const mostrado = i === actual
            return (
              <div
                key={producto.id ?? i}
                aria-hidden={!mostrado}
                className="csq-info-item"
                style={{
                  opacity: mostrado ? 1 : 0,
                  visibility: mostrado ? 'visible' : 'hidden',
                  pointerEvents: mostrado ? 'auto' : 'none',
                  transition: 'opacity var(--csq-ms) var(--csq-ease), visibility var(--csq-ms)',
                }}
              >
                <p className="csq-info-texto">
                  <span className="csq-info-nombre">{producto.nombre}</span>{' '}
                  <span className="csq-info-precio">{precioPublico(producto.precio_venta, moneda)}</span>
                </p>
                <Link to={`/productos/${producto.slug}`} tabIndex={mostrado ? 0 : -1} className="csq-accion btn-public btn-madera">
                  Ver producto
                </Link>
              </div>
            )
          })}
        </motion.div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------- */
/*                                 piezas                                */
/* -------------------------------------------------------------------- */

// Un producto de la tira, ubicado según "distancia" (0 = actual, -1 =
// anterior, 1 = siguiente; más lejos queda oculto fuera de la vista). La
// ubicación va en un contenedor con transición CSS; adentro, el botón
// suma la entrada por scroll: mientras "progresoEntrada" va de 0 a 1, el
// panel se desplaza desde el costado que le toca hasta su lugar, con la
// misma curva de opacidad que usa cada letra del título.
function PanelCarrusel({ ids, producto, distancia, progresoEntrada, reducido, onClick, anima }) {
  const esActual = distancia === 0
  const lejos = Math.abs(distancia) > 1
  // Los que están más lejos que los costados esperan fuera de la vista,
  // un paso más allá, del lado que les toca.
  const lugar = Math.max(-2, Math.min(2, distancia))
  const escala = esActual ? 1 : 'var(--csq-escala)'

  const xInicial = lugar * 50
  const x = useTransform(progresoEntrada, [0, 1], [reducido ? 0 : xInicial, 0])
  const opacidad = useTransform(progresoEntrada, [0, 0.85, 1], [reducido ? 1 : 0, reducido ? 1 : 0.4, 1])

  return (
    <div
      className="csq-lugar"
      data-lugar={esActual ? 'actual' : lejos ? 'oculto' : 'costado'}
      aria-hidden={lejos || undefined}
      style={{
        transform: `translateX(calc(-50% + ${lugar} * var(--csq-paso))) scale(${escala})`,
        opacity: lejos ? 0 : 1,
        visibility: lejos ? 'hidden' : 'visible',
        zIndex: esActual ? 2 : 1,
        transition: anima
          ? 'transform var(--csq-ms) var(--csq-ease), opacity var(--csq-ms) var(--csq-ease), visibility var(--csq-ms)'
          : 'opacity var(--csq-ms) var(--csq-ease), visibility var(--csq-ms)',
      }}
    >
      <motion.button
        type="button"
        role="tab"
        id={`${ids}-tab-${producto.id}`}
        aria-selected={esActual}
        aria-controls={`${ids}-panel`}
        aria-label={esActual ? producto.nombre : `Ver ${distancia < 0 ? 'anterior' : 'siguiente'}: ${producto.nombre}`}
        tabIndex={esActual ? 0 : -1}
        onClick={onClick}
        className="csq-panel"
        style={{ x, opacity: opacidad, borderRadius: 'var(--csq-radio)' }}
      >
        <FotoPanel producto={producto} cerca={Math.abs(distancia) <= 2} />

        {producto.categoria_nombre && (
          <span
            aria-hidden="true"
            className="csq-chip"
            style={{ opacity: esActual ? 1 : 0, transition: 'opacity var(--csq-ms) var(--csq-ease)' }}
          >
            {producto.categoria_nombre}
          </span>
        )}
      </motion.button>
    </div>
  )
}

// La foto se muestra entera dentro del panel (que ya tiene su misma
// proporción, 4:5): "object-fit: contain" en public.css. Las fotos que
// están a la vista o a un paso se cargan enseguida (para que no aparezca
// un panel vacío al avanzar); las demás, recién cuando se acercan.
function FotoPanel({ producto, cerca }) {
  if (producto.imagen_principal) {
    return (
      <img
        src={producto.imagen_principal}
        alt={producto.nombre}
        draggable={false}
        loading={cerca ? 'eager' : 'lazy'}
        className="csq-imagen"
      />
    )
  }
  return (
    <span aria-hidden="true" className="csq-imagen csq-sin-imagen">▱</span>
  )
}

function FlechaCarrusel({ atras = false, etiqueta, onClick }) {
  return (
    <button type="button" aria-label={etiqueta} onClick={onClick} className="csq-flecha">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path
          d={
            atras
              ? 'M9.6 2.6 5.1 7.1h9.1v1.8H5.1l4.5 4.5-1.2 1.2-6-6L1.8 8l.6-.6 6-6 1.2 1.2Z'
              : 'M6.4 2.6l4.5 4.5H1.8v1.8h9.1l-4.5 4.5 1.2 1.2 6-6 .6-.6-.6-.6-6-6-1.2 1.2Z'
          }
        />
      </svg>
    </button>
  )
}
