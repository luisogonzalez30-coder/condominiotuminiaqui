import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db, COLECCIONES } from '../firebase/firebase'
import { edificiosDe, elegirEdificioActivo } from '../utils/edificios'

// Contexto de autenticación para usuarios del condominio (ADMIN / CONSERJERIA).
// La Vista Residente NO pasa por aquí: es de acceso público sin login.
const AuthContext = createContext(null)

// El edificio que el administrador tenía abierto se recuerda en este navegador. Es solo una
// comodidad: lo que autoriza el acceso son las reglas de Firestore, no esto (y si el edificio
// guardado ya no es suyo, elegirEdificioActivo lo descarta).
const claveEdificio = (uid) => `edificia:edificio-activo:${uid}`
function leerEdificioGuardado(uid) {
  try { return window.localStorage.getItem(claveEdificio(uid)) } catch { return null }
}
function guardarEdificio(uid, id) {
  try { window.localStorage.setItem(claveEdificio(uid), id) } catch { /* sin almacenamiento: se usa el de origen */ }
}

export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(null) // usuario de Firebase Auth
  const [perfilCrudo, setPerfil] = useState(null) // documento en 'usuarios_condominio' (nombre, rol)
  const [activoId, setActivoId] = useState(null) // edificio con el que se está trabajando
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (usuarioActual) => {
      setUsuario(usuarioActual)

      if (usuarioActual) {
        try {
          const snap = await getDoc(doc(db, COLECCIONES.USUARIOS, usuarioActual.uid))
          if (snap.exists()) {
            const datos = { uid: usuarioActual.uid, ...snap.data() }
            setPerfil(datos)
            setActivoId(elegirEdificioActivo(edificiosDe(datos), leerEdificioGuardado(usuarioActual.uid), datos.condominio_id))
          } else {
            // Existe en Firebase Auth pero no tiene perfil del condominio: no le damos acceso a rol alguno.
            setPerfil(null)
            setError('Tu cuenta no tiene un perfil del condominio asociado. Contacta al administrador.')
          }
        } catch (err) {
          console.error('[AuthContext] Error al cargar perfil del condominio:', err)
          setPerfil(null)
        }
      } else {
        setPerfil(null)
        setActivoId(null)
      }

      setCargando(false)
    })

    return unsubscribe
  }, [])

  async function iniciarSesion(email, password) {
    setError(null)
    try {
      await signInWithEmailAndPassword(auth, email, password)
    } catch (err) {
      const mensajes = {
        'auth/invalid-credential': 'Correo o contraseña incorrectos.',
        'auth/invalid-email': 'El formato del correo no es válido.',
        'auth/too-many-requests': 'Demasiados intentos fallidos. Intenta más tarde.',
      }
      const mensaje = mensajes[err.code] || 'No se pudo iniciar sesión. Intenta nuevamente.'
      setError(mensaje)
      throw new Error(mensaje)
    }
  }

  // Respuesta deliberadamente igual exista o no la cuenta: decir "ese correo no
  // está registrado" le permitiría a cualquiera averiguar quién administra un
  // condominio. Solo se informa un error cuando el problema no depende de la
  // cuenta (formato inválido, demasiados intentos, sin red).
  async function recuperarContrasena(email) {
    try {
      await sendPasswordResetEmail(auth, email)
    } catch (err) {
      if (err.code === 'auth/user-not-found') return
      const mensajes = {
        'auth/invalid-email': 'El formato del correo no es válido.',
        'auth/too-many-requests': 'Demasiados intentos. Intenta más tarde.',
        'auth/network-request-failed': 'Sin conexión. Revisa tu internet e intenta de nuevo.',
      }
      throw new Error(mensajes[err.code] || 'No se pudo enviar el correo. Intenta nuevamente.')
    }
  }

  async function cerrarSesion() {
    await signOut(auth)
  }

  const edificios = useMemo(() => edificiosDe(perfilCrudo), [perfilCrudo])

  // Cambia de edificio. Solo uno de los suyos: cualquier otro valor se ignora.
  const seleccionarCondominio = useCallback(
    (id) => {
      if (!perfilCrudo || !edificios.includes(id)) return
      guardarEdificio(perfilCrudo.uid, id)
      setActivoId(id)
    },
    [perfilCrudo, edificios],
  )

  // Vuelve a leer el perfil (por ejemplo, después de dar de alta un edificio, que lo agrega a su
  // lista). Con `activar`, además pasa a trabajar en ese edificio, si ya figura en la lista
  // recién leída. (No se puede usar seleccionarCondominio para eso: validaría contra la lista
  // vieja, la de antes del alta.)
  const recargarPerfil = useCallback(async (activar = null) => {
    if (!auth.currentUser) return null
    const snap = await getDoc(doc(db, COLECCIONES.USUARIOS, auth.currentUser.uid))
    if (!snap.exists()) return null
    const datos = { uid: auth.currentUser.uid, ...snap.data() }
    setPerfil(datos)
    if (activar && edificiosDe(datos).includes(activar)) {
      guardarEdificio(datos.uid, activar)
      setActivoId(activar)
    }
    return datos
  }, [])

  // `perfil.condominio_id` es SIEMPRE el edificio activo: así todas las pantallas que ya lo usan
  // (paneles, gastos, cumplimiento, usuarios) trabajan sobre el edificio elegido sin cambios.
  // El edificio de origen del perfil queda en `condominio_origen`.
  const perfil = useMemo(
    () => (perfilCrudo ? { ...perfilCrudo, condominio_id: activoId || perfilCrudo.condominio_id, condominio_origen: perfilCrudo.condominio_id, condominios_ids: edificios } : null),
    [perfilCrudo, activoId, edificios],
  )

  const value = {
    usuario, perfil, cargando, error, iniciarSesion, recuperarContrasena, cerrarSesion,
    edificios, seleccionarCondominio, recargarPerfil,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de un <AuthProvider>')
  }
  return ctx
}
