import { useEffect, useRef, useState } from 'react'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let installPrompt: InstallPrompt | null = null
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installPrompt = event as InstallPrompt
})

const standalone = window.matchMedia('(display-mode: standalone)')
function inStandalone() {
  return standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function useInstall() {
  const [installed, setInstalled] = useState(inStandalone)
  const [showHelp, setShowHelp] = useState(false)

  useEffect(() => {
    const displayChanged = () => setInstalled(inStandalone())
    const appInstalled = () => {
      installPrompt = null
      setShowHelp(false)
      setInstalled(true)
    }
    standalone.addEventListener('change', displayChanged)
    window.addEventListener('appinstalled', appInstalled)
    return () => {
      standalone.removeEventListener('change', displayChanged)
      window.removeEventListener('appinstalled', appInstalled)
    }
  }, [])

  async function install() {
    const prompt = installPrompt
    if (!prompt) {
      setShowHelp((visible) => !visible)
      return
    }

    installPrompt = null
    setShowHelp(false)
    try {
      await prompt.prompt()
      if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true)
    } catch {
      setShowHelp(true)
    }
  }

  return { installed, showHelp, install }
}

const scope = new URL(import.meta.env.BASE_URL, window.location.origin)
const workerUrl = new URL('sw.js', scope).href
const supported = import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator

type OfflineStatus = 'preparing' | 'ready' | 'unavailable' | 'unsupported'

function appController() {
  const controller = navigator.serviceWorker.controller
  return controller?.scriptURL === workerUrl ? controller : null
}

function checkCache(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    function finish(ready: boolean) {
      window.clearTimeout(timeout)
      channel.port1.close()
      resolve(ready)
    }

    const timeout = window.setTimeout(() => finish(false), 12_000)
    channel.port1.onmessage = ({ data }) => finish(data?.ready === true)
    try {
      worker.postMessage('TIMER_OFFLINE_STATUS', [channel.port2])
    } catch {
      channel.port2.close()
      finish(false)
    }
  })
}

const storageError = '설정과 진행 상태를 저장할 수 없어 업데이트를 적용하지 못했어요.'

export function useAppUpdates(save: () => boolean) {
  const [offlineStatus, setOfflineStatus] = useState<OfflineStatus>(supported ? 'preparing' : 'unsupported')
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateError, setUpdateError] = useState('')
  const registration = useRef<ServiceWorkerRegistration | null>(null)
  const pageWorker = useRef(supported ? appController() : null)
  const applying = useRef<ServiceWorker | null>(null)
  const updateTimeout = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!supported) return
    let disposed = false
    let checkId = 0
    let installing: ServiceWorker | null = null
    let lastUpdateCheck = Date.now()

    function readStatus() {
      const worker = appController()
      if (worker && !pageWorker.current) pageWorker.current = worker

      setUpdateAvailable(!!registration.current?.waiting || (!!worker && worker !== pageWorker.current))
      if (!worker) return
      const id = ++checkId
      void checkCache(worker).then((ready) => {
        if (!disposed && id === checkId) setOfflineStatus(ready ? 'ready' : 'unavailable')
      })
    }

    function onInstallState() {
      if (installing?.state === 'redundant' && !appController()) setOfflineStatus('unavailable')
      readStatus()
    }

    function onUpdateFound() {
      installing?.removeEventListener('statechange', onInstallState)
      installing = registration.current?.installing ?? null
      installing?.addEventListener('statechange', onInstallState)
      readStatus()
    }

    function onControllerChange() {
      const worker = appController()
      if (worker && worker === applying.current) {
        window.clearTimeout(updateTimeout.current)
        applying.current = null
        if (save()) {
          window.location.reload()
          return
        }
        setUpdateBusy(false)
        setUpdateError(storageError)
      }
      readStatus()
    }

    function onVisible() {
      if (document.visibilityState !== 'visible') return
      readStatus()
      if (Date.now() - lastUpdateCheck >= 60_000) {
        lastUpdateCheck = Date.now()
        void registration.current?.update().catch(() => {})
      }
    }

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    readStatus()
    void navigator.serviceWorker.register(workerUrl, { scope: scope.href, updateViaCache: 'none' })
      .then((registered) => {
        if (disposed) return
        registration.current = registered
        registered.addEventListener('updatefound', onUpdateFound)
        onUpdateFound()
      })
      .catch(() => {
        if (!disposed && !appController()) setOfflineStatus('unavailable')
      })

    return () => {
      disposed = true
      registration.current?.removeEventListener('updatefound', onUpdateFound)
      installing?.removeEventListener('statechange', onInstallState)
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      window.clearTimeout(updateTimeout.current)
    }
  }, [save])

  function applyUpdate() {
    if (applying.current || !updateAvailable) return
    if (!save()) {
      setUpdateError(storageError)
      return
    }
    setUpdateError('')

    const waiting = registration.current?.waiting
    if (!waiting) {
      if (appController() !== pageWorker.current) window.location.reload()
      else setUpdateAvailable(false)
      return
    }

    function failed() {
      applying.current = null
      setUpdateBusy(false)
      setUpdateError('업데이트를 적용하지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    }

    applying.current = waiting
    setUpdateBusy(true)
    try {
      waiting.postMessage('APPLY_TIMER_UPDATE')
      updateTimeout.current = window.setTimeout(failed, 12_000)
    } catch {
      failed()
    }
  }

  return { offlineStatus, updateAvailable, updateBusy, updateError, applyUpdate }
}
