import { useEffect, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { LogIn, AlertTriangle, CheckCircle2, ArrowLeft, ShieldCheck, Wallet, ClipboardList } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import Boton from '../components/common/Boton'
import MarcaEdificia from '../components/common/MarcaEdificia'

const CLASE_CAMPO =
  'mb-4 min-h-[46px] w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900 transition-shadow placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25'

const PUNTOS = [
  { icono: ClipboardList, texto: 'Reportes de los residentes con folio y responsable' },
  { icono: Wallet, texto: 'Gastos comunes y comprobantes por revisar' },
  { icono: ShieldCheck, texto: 'Calendario de cumplimiento de la Ley 21.442' },
]

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [aviso, setAviso] = useState(null)
  const { perfil, iniciarSesion, recuperarContrasena } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  // Navega recién cuando "perfil" está listo en el contexto, no apenas
  // signInWithEmailAndPassword resuelve. AuthContext carga el perfil (rol,
  // area) en un segundo paso asíncrono (onAuthStateChanged -> getDoc)
  // que casi siempre termina DESPUÉS de que el login ya dio "éxito" — navegar
  // ahí mismo era una carrera: RutaProtegida todavía veía perfil=null y
  // rebotaba de vuelta a /login, obligando a un segundo intento para que
  // esta vez sí encontrara el perfil ya cargado.
  useEffect(() => {
    if (perfil) {
      const destino = location.state?.desde || '/panel'
      navigate(destino, { replace: true })
    }
  }, [perfil, navigate, location.state])

  async function manejarRecuperar() {
    setError(null)
    setAviso(null)
    if (!email.trim()) {
      setError('Escribe tu correo arriba y vuelve a tocar "Olvidé mi contraseña".')
      return
    }
    try {
      await recuperarContrasena(email.trim())
      setAviso('Si ese correo tiene cuenta, te enviamos un enlace para elegir una contraseña nueva. Revisa también la carpeta de spam.')
    } catch (err) {
      setError(err.message)
    }
  }

  async function manejarSubmit(e) {
    e.preventDefault()
    setError(null)
    setCargando(true)
    try {
      await iniciarSesion(email, password)
      // La navegación ocurre en el useEffect de arriba, cuando "perfil" cargue.
    } catch (err) {
      setError(err.message)
      setCargando(false)
    }
  }

  return (
    <div className="grid min-h-screen bg-gray-50 lg:grid-cols-[1fr_1.1fr]">
      {/* Panel de marca: solo en escritorio. En el celular estorba entre la persona y el formulario. */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-primary to-primary-dark p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <MarcaEdificia clara />
        <div>
          <h2 className="max-w-md text-3xl font-bold leading-tight">Tu edificio al día, sin perseguir a nadie.</h2>
          <ul className="mt-8 space-y-4">
            {PUNTOS.map(({ icono: Icono, texto }) => (
              <li key={texto} className="flex items-center gap-3 text-white/90">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15"><Icono size={18} /></span>
                {texto}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-white/60">Edificia · LOG-IN Soluciones Integrales SpA</p>
      </aside>

      <div className="flex flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex min-h-[40px] items-center gap-1.5 text-sm text-gray-500 hover:text-primary">
            <ArrowLeft size={16} /> Volver al inicio
          </Link>
          <span className="lg:hidden"><MarcaEdificia enlace={null} /></span>
        </div>

        <div className="flex flex-1 items-center justify-center py-8">
          <form onSubmit={manejarSubmit} className="w-full max-w-sm">
            <h1 className="text-2xl font-bold text-gray-900">Ingresa a tu panel</h1>
            <p className="mb-7 mt-1 text-sm text-gray-500">Para administración, comité y conserjería.</p>

            <label htmlFor="correo" className="mb-1.5 block text-sm font-medium text-gray-700">Correo</label>
            <input
              id="correo"
              type="email"
              required
              autoComplete="username"
              placeholder="tu@correo.cl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={CLASE_CAMPO}
            />

            <label htmlFor="clave" className="mb-1.5 block text-sm font-medium text-gray-700">Contraseña</label>
            <input
              id="clave"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={CLASE_CAMPO}
            />

            {error && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {aviso && (
              <div role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-800">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
                <span>{aviso}</span>
              </div>
            )}

            <Boton type="submit" className="w-full" cargando={cargando}>
              <LogIn size={18} />
              Ingresar
            </Boton>

            <button
              type="button"
              onClick={manejarRecuperar}
              className="mt-4 min-h-[40px] w-full text-center text-sm font-medium text-primary hover:underline"
            >
              Olvidé mi contraseña
            </button>

            <p className="mt-8 text-center text-xs text-gray-400">
              ¿Eres residente? No necesitas cuenta: usa el enlace que te entregó tu administración.
            </p>
          </form>
        </div>
      </div>
    </div>
  )
}
