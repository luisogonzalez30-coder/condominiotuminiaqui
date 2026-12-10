import { armarCsv } from './gastosComunes'

// Dispara la descarga de un CSV en el navegador. La construcción del contenido
// vive en gastosComunes.js (armarCsv) porque es lo que tiene pruebas; esto solo
// hace lo que no se puede probar sin un navegador.
export function descargarCsv(nombreArchivo, encabezados, filas) {
  const blob = new Blob([armarCsv(encabezados, filas)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombreArchivo
  enlace.click()
  URL.revokeObjectURL(url)
}
