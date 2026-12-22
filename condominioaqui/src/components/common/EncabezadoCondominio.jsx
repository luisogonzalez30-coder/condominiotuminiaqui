import SelectorCondominio from './SelectorCondominio'

// Muestra el logo y nombre de la administración activa (tenant), o el título genérico
// de la app si aún no hay condominio cargado (ej. mientras carga, o en la landing).
//
// `conSelector`: en las pantallas del panel del administrador agrega el selector de edificio
// (solo aparece si tiene varios o puede agregar uno).
export default function EncabezadoCondominio({ condominio, tituloDefecto = 'Edificia', conSelector = false }) {
  if (!condominio) {
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-xl font-bold text-gray-900">{tituloDefecto}</h1>
        {conSelector && <SelectorCondominio />}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {condominio.logo_url && (
        <img
          src={condominio.logo_url}
          alt={condominio.nombre}
          className="h-10 w-10 rounded-xl bg-white object-contain p-0.5 shadow-sm ring-1 ring-black/5"
        />
     )}
      <h1 className="text-xl font-bold leading-tight text-gray-900">{condominio.nombre}</h1>
      {conSelector && <SelectorCondominio />}
    </div>
 )
}
