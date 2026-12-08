//#region Constants
const IS_SAFARI =
  navigator.userAgent.includes('Safari/') && !/Chrom(e|ium)\//.test(navigator.userAgent)
const IS_PRO = Number(chrome.runtime.getManifest().version.split('.')[0]) >= 5
/**
 * Config keys which should be passed to the page script.
 * @type {import("./types").StoredConfigKey[]}
 */
const PAGE_SCRIPT_CONFIG_KEYS = [
  'debug',
  'debugLogGetElementStats',
  'debugLogTimelineStats',
  'enabled',
  'settings',
]
if (IS_PRO) PAGE_SCRIPT_CONFIG_KEYS.push('subscription')
/** @type {Set<string>} */
const PAGE_SCRIPT_CONFIG_KEYSET = new Set(PAGE_SCRIPT_CONFIG_KEYS)
const TWITTER_BLUE = 'rgb(29, 155, 240)'
const TWITTER_LOGO_PATH =
  'M23.643 4.937c-.835.37-1.732.62-2.675.733.962-.576 1.7-1.49 2.048-2.578-.9.534-1.897.922-2.958 1.13-.85-.904-2.06-1.47-3.4-1.47-2.572 0-4.658 2.086-4.658 4.66 0 .364.042.718.12 1.06-3.873-.195-7.304-2.05-9.602-4.868-.4.69-.63 1.49-.63 2.342 0 1.616.823 3.043 2.072 3.878-.764-.025-1.482-.234-2.11-.583v.06c0 2.257 1.605 4.14 3.737 4.568-.392.106-.803.162-1.227.162-.3 0-.593-.028-.877-.082.593 1.85 2.313 3.198 4.352 3.234-1.595 1.25-3.604 1.995-5.786 1.995-.376 0-.747-.022-1.112-.065 2.062 1.323 4.51 2.093 7.14 2.093 8.57 0 13.255-7.098 13.255-13.254 0-.2-.005-.402-.014-.602.91-.658 1.7-1.477 2.323-2.41z'
const X_LOGO_PATH =
  'M21.742 21.75l-7.563-11.179 7.056-8.321h-2.456l-5.691 6.714-4.54-6.714H2.359l7.29 10.776L2.25 21.75h2.456l6.035-7.118 4.818 7.118h6.191-.008zM7.739 3.818L18.81 20.182h-2.447L5.29 3.818h2.447z'
//#endregion

//#region Variables
/** @type {BroadcastChannel} */
let channel
let initialConfigSent = false
/** @type {Partial<import("./types").StoredConfig>} */
let pendingConfig = {}
//#endregion

//#region Functions
/**
 * Pass relevant storage changes to the page script.
 * @param {{[key: string]: chrome.storage.StorageChange}} changes
 */
function onStorageChanged(changes) {
  /** @type {Partial<import("./types").StoredConfig>} */
  const config = Object.fromEntries(
    Object.entries(changes)
      .filter(([key]) => PAGE_SCRIPT_CONFIG_KEYSET.has(key))
      .map(([key, { newValue }]) => [key, newValue]),
  )
  syncLoadingLogoSettings(config)

  // Ignore storage changes which aren't relevant to the page script
  if (Object.keys(config).length == 0) return

  if (!initialConfigSent) {
    Object.assign(pendingConfig, config)
    return
  }

  channel.postMessage({ type: 'change', config })
}

/** @param {MessageEvent<Partial<import("./types").StoredConfig>>} message */
async function storeConfigChangesFromPageScript({ data: changes }) {
  const { settings, ...internalConfig } = changes
  try {
    const { set, setSettings } = await import(chrome.runtime.getURL('shared/settings.js'))
    if (settings && Object.keys(settings).length > 0) {
      await setSettings(settings)
    }
    if (Object.keys(internalConfig).length > 0) {
      await set(internalConfig)
    }
  } catch (e) {
    console.error('[content] error storing settings change from page script', e)
  }
}

/**
 * Syncs settings needed at document_start to localStorage.
 * @param {Partial<import("./types").StoredConfig>} config
 */
function syncLoadingLogoSettings(config) {
  if (Object.hasOwn(config, 'enabled')) {
    const enabled = config.enabled ?? true
    if (localStorage.cpftEnabled != String(enabled)) localStorage.cpftEnabled = enabled
  }
  if (Object.hasOwn(config, 'settings')) {
    const revertXBranding = config.settings?.revertXBranding ?? true
    if (localStorage.cpftRevertXBranding != String(revertXBranding)) {
      localStorage.cpftRevertXBranding = revertXBranding
    }
    // Clean up old pre-v4.99 value
    if (localStorage.cpftReplaceLogo != null) localStorage.removeItem('cpftReplaceLogo')
  }
}
//#endregion

//#region Main
// Replace the X logo on initial rweb load before the page script runs
if (
  localStorage.cpftEnabled != 'false' &&
  (localStorage.cpftRevertXBranding ?? localStorage.cpftReplaceLogo) != 'false'
) {
  if (!IS_SAFARI) {
    const $style = document.createElement('style')
    $style.id = 'cpftLoading'
    $style.textContent = `
      svg path[d="${X_LOGO_PATH}"] {
        fill: ${TWITTER_BLUE};
        d: path("${TWITTER_LOGO_PATH}");
      }
    `
    document.documentElement.append($style)
  } else {
    // XXX This is causing the Safari page script to wait for the full 5 seconds
    const startTime = Date.now()
    new MutationObserver((_, observer) => {
      const $logoPath = document.querySelector(`svg path[d="${X_LOGO_PATH}"]`)
      if ($logoPath) {
        $logoPath.setAttribute('d', TWITTER_LOGO_PATH)
        $logoPath.setAttribute('fill', TWITTER_BLUE)
        observer.disconnect()
      } else if (Date.now() - startTime > 1000) {
        observer.disconnect()
      }
    }).observe(document.documentElement, { childList: true, subtree: true })
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window) return
  if (event.data.type != 'init' || !event.data.channelName) return
  if (channel) return
  channel = new BroadcastChannel(event.data.channelName)
  channel.addEventListener('message', storeConfigChangesFromPageScript)
  chrome.storage.local.onChanged.addListener(onStorageChanged)
  chrome.storage.local.get((storedConfig) => {
    const config = {
      ...Object.fromEntries(
        Object.entries(storedConfig).filter(([key]) => PAGE_SCRIPT_CONFIG_KEYSET.has(key)),
      ),
      // Include storage changes received during the initial read
      ...pendingConfig,
    }
    syncLoadingLogoSettings({ enabled: true, settings: {}, ...config })
    pendingConfig = {}
    initialConfigSent = true
    channel.postMessage({ type: 'initial', config })
  })
})

// Forward media download requests from page context to background service worker
document.addEventListener('cpftDownloadMedia', (event) => {
  const data = /** @type {any} */ (event).detail
  if (!data || typeof data !== 'object') return
  const { url, filename, subfolder, requestId } = data
  if (typeof url !== 'string' || !url.startsWith('https://')) return

  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      host !== 'twimg.com' &&
      !host.endsWith('.twimg.com') &&
      host !== 'twitter.com' &&
      !host.endsWith('.twitter.com') &&
      host !== 'x.com' &&
      !host.endsWith('.x.com')
    ) {
      console.warn('[CPFT] Download rejected: unauthorized domain', host)
      return
    }
  } catch {
    return
  }

  chrome.runtime.sendMessage(
    {
      type: 'DOWNLOAD_MEDIA',
      requestId,
      url,
      filename,
      subfolder,
    },
    (response) => {
      if (chrome.runtime.lastError) {
        console.error('[CPFT] Download error:', chrome.runtime.lastError.message)
        document.dispatchEvent(
          new CustomEvent('cpftDownloadResult', {
            detail: { requestId, url, success: false, error: chrome.runtime.lastError.message },
          }),
        )
        return
      }
      // The background rejects unauthorized hosts, expired requests and refused downloads
      if (response && response.success === false) {
        console.error('[CPFT] Download rejected:', response.error || 'unknown error')
        document.dispatchEvent(
          new CustomEvent('cpftDownloadResult', {
            detail: {
              requestId,
              url,
              success: false,
              error: response.error || 'Download rejected',
            },
          }),
        )
        return
      }
      document.dispatchEvent(
        new CustomEvent('cpftDownloadResult', {
          detail: { requestId, url, success: true, downloadId: response?.downloadId },
        }),
      )
    },
  )
})

// Forward open in new tab requests from page context to background service worker
document.addEventListener('cpftOpenTab', (event) => {
  const data = /** @type {any} */ (event).detail
  if (!data || typeof data !== 'object') return
  const { url, active } = data
  if (typeof url !== 'string' || (!url.startsWith('https://') && !url.startsWith('http://'))) return

  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      host !== 'twitter.com' &&
      !host.endsWith('.twitter.com') &&
      host !== 'x.com' &&
      !host.endsWith('.x.com')
    ) {
      console.warn('[CPFT] Open tab rejected: unauthorized domain', host)
      return
    }
  } catch {
    return
  }

  chrome.runtime.sendMessage({
    type: 'OPEN_TAB',
    url,
    active: Boolean(active),
  })
})

// Forward reverse search requests from page context to background service worker
document.addEventListener('cpftReverseSearch', (event) => {
  const data = /** @type {any} */ (event).detail
  if (!data || typeof data !== 'object') return
  chrome.runtime.sendMessage(
    {
      type: 'REVERSE_SEARCH',
      provider: data.provider,
      targetType: data.targetType,
      imageUrl: data.imageUrl || null,
      frameResult: data.frameResult || null,
      rect: data.rect || null,
      dpr: data.dpr || 1,
    },
    () => {
      if (chrome.runtime.lastError) {
        console.error('[CPFT] Reverse search error:', chrome.runtime.lastError.message)
      }
    },
  )
})

// Respond to background requests for download status, context media, or tab-crop
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'DOWNLOAD_STATUS') {
    document.dispatchEvent(
      new CustomEvent('cpftDownloadStatus', {
        detail: {
          downloadId: message.downloadId,
          requestId: message.requestId,
          url: message.url,
          status: message.status,
          error: message.error,
        },
      }),
    )
    return false
  }
  if (message?.type === 'GET_LAST_CONTEXT_MEDIA') {
    let resolved = false
    const onResponse = (event) => {
      resolved = true
      sendResponse(/** @type {any} */ (event).detail || null)
    }
    document.addEventListener('cpftResponseContextMedia', onResponse, { once: true })
    document.dispatchEvent(new CustomEvent('cpftRequestContextMedia'))
    if (!resolved) {
      document.removeEventListener('cpftResponseContextMedia', onResponse)
      sendResponse(null)
    }
    return false
  }
  if (message?.type === 'CROP_VISIBLE_TAB_FRAME') {
    const { dataUrl, rect, dpr = 1 } = message
    if (!dataUrl || !rect) {
      sendResponse({ ok: false, reason: 'missing-crop-params' })
      return false
    }
    const img = new Image()
    img.onload = () => {
      try {
        const sx = Math.max(0, Math.round(rect.left * dpr))
        const sy = Math.max(0, Math.round(rect.top * dpr))
        const sw = Math.min(img.naturalWidth - sx, Math.round(rect.width * dpr))
        const sh = Math.min(img.naturalHeight - sy, Math.round(rect.height * dpr))
        if (sw <= 0 || sh <= 0) {
          sendResponse({ ok: false, reason: 'invalid-crop-dimensions' })
          return
        }
        const canvas = document.createElement('canvas')
        canvas.width = sw
        canvas.height = sh
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          sendResponse({ ok: false, reason: 'no-2d-context' })
          return
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
        sendResponse({ ok: true, dataUrl: canvas.toDataURL('image/png') })
      } catch (e) {
        sendResponse({ ok: false, reason: String(e) })
      }
    }
    img.onerror = () => sendResponse({ ok: false, reason: 'image-load-failed' })
    img.src = dataUrl
    return true
  }
})

// Store video diagnostic incidents from page context to extension storage
document.addEventListener('cpftVideoDiagnosticIncident', (event) => {
  const incident = /** @type {any} */ (event).detail
  if (!incident || typeof incident !== 'object') return
  chrome.storage.local.get(['cpft_video_diagnostic_incidents', 'settings'], (res) => {
    const stored =
      /** @type {{cpft_video_diagnostic_incidents?: any[], settings?: Partial<import('./types').UserSettings>}} */ (
        res
      )
    if (stored.settings?.videoLayoutDiagnostics === false) return
    let incidents = Array.isArray(stored.cpft_video_diagnostic_incidents)
      ? stored.cpft_video_diagnostic_incidents
      : []
    // Deduplicate by incidentId if already recorded
    if (incidents.some((i) => i.incidentId === incident.incidentId)) return
    incidents.push(incident)
    if (incidents.length > 10) incidents = incidents.slice(-10)
    chrome.storage.local.set({ cpft_video_diagnostic_incidents: incidents })
  })
})
//#endregion
